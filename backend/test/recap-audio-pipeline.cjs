// TEST_DATABASE_URL must point to an isolated, fully migrated local database.
const assert = require('node:assert/strict');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
require('ts-node').register({transpileOnly:true,project:path.join(__dirname,'../tsconfig.json')});
const {Client}=require('pg');
const {EgressStatus:ES,TrackSource,TrackType}=require('livekit-server-sdk');
const {RecordingsService,activeMicrophones}=require('../src/recordings/recordings.service');
const {TranscriptionService}=require('../src/transcription/transcription.service');
const {TranscriptionFailure}=require('../src/transcription/transcription-provider');
const {RecapsService}=require('../src/recaps/recaps.service');
const {SummaryFailure}=require('../src/recaps/summary-provider');
const {meaningfulTranscript}=require('../src/transcription/meaningful-transcript');
const url=new URL(process.env.TEST_DATABASE_URL||'about:blank');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
const client=new Client({connectionString:url.toString(),ssl:false});
const db={configured:true,query:async(sql,args)=>(await client.query(sql,args)).rows,transaction:async work=>work(client)};
const owner='recap-audio-regression';
let speechCalls=0,summaryCalls=0,vadCalls=0,startCalls=0,people=[],speechResult=true,transcriptFailure,summaryFailure,storageFailure,duringVad;
let result={text:'Yes.',segments:[{start:0,end:0.3,text:'Yes.',speaker:1,confidence:0.5}]};
const storage={assertPrivate:async()=>{},remove:async()=>{},inspect:async()=>{if(storageFailure)throw Error('Storage unavailable');return {bytes:1000,versionId:'v1'};},transcriptionUrl:async()=>{if(storageFailure)throw Error('Storage unavailable');return {url:'https://example.invalid/private-audio'};}};
const event=(row,status,extra={})=>({egressId:row.egressId,roomName:row.roomName,status,error:'',errorCode:0,fileResults:[],result:{case:undefined},request:{case:'roomComposite',value:{audioOnly:true,layout:'',customBaseUrl:'',fileOutputs:[{filepath:row.objectKey}]}},...extra});
const livekit={configured:true,participants:async()=>people,hostConnected:async()=>true,updateRoomMetadata:async()=>{},startAudio:async(roomName,objectKey)=>{startCalls++;return event({egressId:randomUUID(),roomName,objectKey},ES.EGRESS_ACTIVE);}};
const recordings=new RecordingsService(db,storage,livekit);
const speech={configured:true,transcribe:async()=>{speechCalls++;if(transcriptFailure)throw new TranscriptionFailure(transcriptFailure);return result;}};
const summaries={configured:true,model:'test',summarize:async()=>{summaryCalls++;if(summaryFailure)throw new SummaryFailure(summaryFailure);return {headline:'A short response',overview:[{text:'Yes.',source:0,start:0,quote:'Yes.'}],decisions:[],actions:[]};}};
const vad={detect:async()=>{vadCalls++;await duringVad?.();if(speechResult instanceof Error)throw speechResult;return speechResult;}};
const worker=()=>new TranscriptionService(db,recordings,storage,speech,vad);
const recapWorker=()=>new RecapsService(db,recordings,worker(),speech,summaries);
let tests=0;
const pass=label=>{tests++;console.log('PASS '+label);};
async function fixture(status='READY',ended=true){
 const meetingId=randomUUID(),id=randomUUID(),roomName=`audio-test-${meetingId}`;
 await db.query(`INSERT INTO "Meeting" (id,"ownerId",title,"roomName","startedAt","endedAt","recapAudience") VALUES($1,$2,'Audio fixture',$3,now(),CASE WHEN $4 THEN now() ELSE NULL END,'JOINED')`,[meetingId,owner,roomName,ended]);
 await db.query(`INSERT INTO "MeetingAiRecap" ("meetingId",enabled,automatic,"requestedBy") VALUES($1,true,true,$2)`,[meetingId,owner]);
 await db.query(`INSERT INTO "MeetingParticipant" ("meetingId","userId","joinedAt") VALUES($1,$2,now()),($1,'other-participant',now())`,[meetingId,owner]);
 await db.query(`INSERT INTO "MeetingCollaboration" ("meetingId",state) VALUES($1,'{"notes":"keep this board"}')`,[meetingId]);
 await db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status,"egressId","sizeBytes","durationSeconds") VALUES($1,$2,$3,$4,'AUDIO',$5,$6,1000,3)`,[id,meetingId,owner,`recordings/${meetingId}/${id}.ogg`,status,randomUUID()]);
 return recordings.accessible(id,owner);
}
async function processRecap(row){await recapWorker().tick();await worker().tick();await recapWorker().tick();return recapWorker().get(row.meetingId,owner);}
async function main(){
 await client.connect();await client.query('BEGIN');
 const before=[speechCalls,summaryCalls];
 const muted=await fixture('STARTING');
 await recordings.applyEgress(event(muted,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}),'muted-event');
 await recordings.applyEgress(event(muted,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}),'muted-event');
 assert.equal((await processRecap(muted)).status,'NO_AUDIO');assert.deepEqual([speechCalls,summaryCalls],before);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM "RecordingTranscript" WHERE "recordingId"=$1',[muted.id]))[0].n,0);
 pass('all-muted, confirmed empty capture skips both AI APIs; duplicate webhook is idempotent');

 for(const kind of ['silent','background noise']){
  speechResult=false;const row=await fixture();const calls=[speechCalls,summaryCalls];
  assert.equal((await processRecap(row)).status,'NO_SPEECH');assert.deepEqual([speechCalls,summaryCalls],calls);
  assert.equal((await worker().get(row.id,owner)).canGenerate,false);
  await processRecap(row);assert.deepEqual([speechCalls,summaryCalls],calls);
  pass(`${kind} completes neutrally without transcription, summary or repeat jobs`);
 }
 speechResult=true;
 for(const text of ['Yes.','No.','हाँ','नहीं','好','7'])assert.equal(meaningfulTranscript(text),true);
 for(const text of ['', '...', '[silence]', '(background noise)'])assert.equal(meaningfulTranscript(text),false);
 const short=await fixture();let calls=[speechCalls,summaryCalls];
 assert.equal((await processRecap(short)).status,'READY');assert.deepEqual([speechCalls,summaryCalls],[calls[0]+1,calls[1]+1]);
 pass('short, quiet and multilingual meaningful transcripts are eligible for summarization');

 const participant={identity:'other-participant',kind:0,tracks:[{type:TrackType.AUDIO,source:TrackSource.MICROPHONE,muted:false}]};
 assert.deepEqual(activeMicrophones([{identity:owner,kind:0,tracks:[]},participant]),['other-participant']);
 const active=await fixture('STARTING',false);await recordings.microphoneObserved(active.roomName,['other-participant']);
 assert.ok((await db.query('SELECT "microphoneActiveAt" FROM "MeetingParticipant" WHERE "meetingId"=$1 AND "userId"=$2',[active.meetingId,'other-participant']))[0].microphoneActiveAt);
 await db.query('UPDATE "Meeting" SET "endedAt"=now() WHERE id=$1',[active.meetingId]);
 await recordings.applyEgress(event(active,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}));
 assert.equal((await recordings.accessible(active.id,owner)).status,'FAILED');
 pass('non-host microphone activity is retained; missing audio after an active mic remains a failure');

 const later=await fixture('STARTING',false);await recordings.applyEgress(event(later,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}));
 await recordings.ensureAudio(later.meetingId,owner);assert.equal(startCalls,0);
 people=[participant];await recordings.ensureAudio(later.meetingId,owner);await recordings.ensureAudio(later.meetingId,owner);
 assert.equal(startCalls,1);assert.notEqual((await recordings.accessible(later.id,owner)).objectKey,later.objectKey);
 await recordings.applyEgress(event(later,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}));
 assert.equal((await recordings.accessible(later.id,owner)).status,'RECORDING');people=[];
 pass('later unmute rearms a confirmed empty recorder once; old events cannot overwrite the new capture');

 const finalUnmute=await fixture('STARTING',false);
 await recordings.applyEgress(event(finalUnmute,ES.EGRESS_ABORTED,{errorCode:412,error:'Start signal not received'}));
 await recordings.microphoneObserved(finalUnmute.roomName,['other-participant']);
 await db.query('UPDATE "Meeting" SET "endedAt"=now() WHERE id=$1',[finalUnmute.meetingId]);
 await recordings.finalizeAudioObservations(finalUnmute.meetingId);
 assert.equal((await recordings.accessible(finalUnmute.id,owner)).status,'FAILED');
 assert.equal((await processRecap(muted)).status,'NO_AUDIO');
 const delayed=await fixture('NO_AUDIO');await recordings.microphoneObserved(delayed.roomName,['other-participant']);
 assert.equal((await recordings.accessible(delayed.id,owner)).status,'FAILED');
 pass('last-second and delayed microphone evidence cannot leave a false no-audio result');

 for(const code of ['VAD_UNAVAILABLE','INVALID_AUDIO']){
  const row=await fixture();speechResult=new TranscriptionFailure(code);calls=[speechCalls,summaryCalls];
  assert.equal((await processRecap(row)).status,'FAILED');assert.deepEqual([speechCalls,summaryCalls],calls);
  assert.equal((await db.query('SELECT "errorCode" FROM "RecordingTranscript" WHERE "recordingId"=$1',[row.id]))[0].errorCode,code);
  pass(`${code} remains Failed, never silence`);
 }
 speechResult=true;
 for(const code of ['PROVIDER_AUTH','PROVIDER_TIMEOUT','INTERRUPTED','PROVIDER_UNAVAILABLE','INVALID_RESPONSE']){
  const row=await fixture();transcriptFailure=code;calls=[speechCalls,summaryCalls];
  assert.equal((await processRecap(row)).status,'FAILED');await worker().tick();
  assert.deepEqual([speechCalls,summaryCalls],[calls[0]+1,calls[1]]);pass(`${code} is not automatically resubmitted or classified as silence`);
 }
 transcriptFailure=undefined;
 const empty=await fixture();result={text:'[silence]',segments:[{start:0,end:1,text:'[silence]',speaker:null,confidence:1}]};calls=[speechCalls,summaryCalls];
 assert.equal((await processRecap(empty)).status,'NO_SPEECH');assert.deepEqual([speechCalls,summaryCalls],[calls[0]+1,calls[1]]);
 pass('successful transcription containing only a non-speech annotation never reaches the summary API');
 result={text:'Yes.',segments:[{start:0,end:0.3,text:'Yes.',speaker:1,confidence:0.5}]};

 const rate=await fixture();transcriptFailure='PROVIDER_RATE_LIMIT';let checked=vadCalls;calls=[speechCalls,summaryCalls];
 await processRecap(rate);transcriptFailure=undefined;
 await db.query(`UPDATE "RecordingTranscript" SET "updatedAt"=now()-interval '2 minutes' WHERE "recordingId"=$1`,[rate.id]);
 await worker().tick();await recapWorker().tick();assert.equal(vadCalls,checked+1);assert.equal(speechCalls,calls[0]+2);
 pass('explicit rate-limit rejection gets a bounded retry and reuses the persisted VAD decision');

 const duplicate=await fixture();await recapWorker().tick();checked=vadCalls;calls=[speechCalls,summaryCalls];
 let release;const gate=new Promise(resolve=>release=resolve);let entered;const ready=new Promise(resolve=>entered=resolve);
 duringVad=async()=>{entered();await gate;};const first=worker().tick();await ready;await worker().tick();release();await first;duringVad=undefined;
 await Promise.all([recapWorker().tick(),recapWorker().tick()]);
 assert.equal(vadCalls,checked+1);assert.deepEqual([speechCalls,summaryCalls],[calls[0]+1,calls[1]+1]);
 pass('concurrent worker instances claim a recording only once');

 const deleted=await fixture();calls=[speechCalls,summaryCalls];duringVad=async()=>{await db.query(`UPDATE "Recording" SET status='DELETED' WHERE id=$1`,[deleted.id]);};
 await processRecap(deleted);duringVad=undefined;assert.deepEqual([speechCalls,summaryCalls],calls);
 assert.equal((await db.query('SELECT 1 FROM "RecordingTranscript" WHERE "recordingId"=$1',[deleted.id])).length,0);
 assert.equal((await db.query('SELECT state FROM "MeetingCollaboration" WHERE "meetingId"=$1',[deleted.meetingId]))[0].state.notes,'keep this board');
 pass('deletion during VAD prevents submission, purges derived data and preserves whiteboard notes');

 const partial=await fixture();await db.query('UPDATE "Recording" SET "partialCapture"=true WHERE id=$1',[partial.id]);speechResult=false;
 assert.equal((await processRecap(partial)).status,'FAILED');speechResult=true;
 pass('partial capture cannot become a misleading no-speech meeting');
 const captureFailure=await fixture('STARTING');calls=[speechCalls,summaryCalls];
 await recordings.applyEgress(event(captureFailure,ES.EGRESS_FAILED,{errorCode:500,error:'upload failed'}));
 assert.equal((await processRecap(captureFailure)).status,'RECORDING_UNAVAILABLE');assert.deepEqual([speechCalls,summaryCalls],calls);
 pass('real Egress upload/capture failure is not reclassified as no audio');
 const lost=await fixture('PROCESSING');storageFailure=true;
 const completed=event(lost,ES.EGRESS_COMPLETE,{fileResults:[{filename:lost.objectKey,size:1000n,duration:3000000000n}]});
 await assert.rejects(recordings.applyEgress(completed));
 await db.query(`UPDATE "Recording" SET "updatedAt"=now()-interval '3 minutes' WHERE id=$1`,[lost.id]);
 await assert.rejects(recordings.applyEgress(completed));storageFailure=false;
 assert.equal((await recordings.accessible(lost.id,owner)).status,'FAILED');
 pass('repeated storage verification errors terminate as Failed after a consistency window');
 const unavailable=await fixture();storageFailure=true;calls=[speechCalls,summaryCalls];
 await processRecap(unavailable);
 for(let i=0;i<2;i++){await db.query(`UPDATE "RecordingTranscript" SET "updatedAt"=now()-interval '6 minutes' WHERE "recordingId"=$1`,[unavailable.id]);await worker().tick();}
 await recapWorker().tick();storageFailure=false;
 assert.equal((await recapWorker().get(unavailable.meetingId,owner)).status,'FAILED');assert.deepEqual([speechCalls,summaryCalls],calls);
 pass('storage download failure retries are bounded and make no external AI calls');
 const failedSummary=await fixture();summaryFailure='PROVIDER_UNAVAILABLE';calls=[speechCalls,summaryCalls];
 assert.equal((await processRecap(failedSummary)).status,'FAILED');await recapWorker().tick();summaryFailure=undefined;
 assert.deepEqual([speechCalls,summaryCalls],[calls[0]+1,calls[1]+1]);
 assert.equal((await worker().get(failedSummary.id,owner)).status,'READY');
 pass('summary service errors retain the valid transcript without automatic duplicate submissions');
 const noKey=await fixture();speech.configured=false;speechResult=false;calls=[speechCalls,summaryCalls];
 assert.equal((await processRecap(noKey)).status,'NO_SPEECH');assert.deepEqual([speechCalls,summaryCalls],calls);speech.configured=true;speechResult=true;
 pass('local silence detection still completes when external AI credentials are unavailable');
 const shared=await recapWorker().get(short.meetingId,'other-participant');assert.equal(shared.status,'READY');
 await assert.rejects(recapWorker().get(short.meetingId,'stranger'),e=>e.status===404);
 await assert.rejects(recapWorker().configure(short.meetingId,owner,{enabled:false,language:'multi'}),e=>e.status===400);
 pass('joined-participant access and automatic transcription policy are preserved');
 console.log(`Completed ${tests} pipeline checks. AI and capture providers mocked; SQL/migrations real.`);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await client.query('ROLLBACK').catch(()=>{});await client.end();});

// Run against an isolated, migrated LOCAL database only:
// TEST_DATABASE_URL=postgres://...@127.0.0.1:54329/postgres node test/automatic-recording.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname,'../tsconfig.json') });
const { Client } = require('pg');
const { EgressStatus: ES, EgressClient, EncodedFileType } = require('livekit-server-sdk');
const { RecordingsService, captureFailure } = require('../src/recordings/recordings.service');
const { LiveKitRecordingService } = require('../src/recordings/livekit-recording.service');
const { MeetingsService } = require('../src/meetings/meetings.service');
const { RecapsService } = require('../src/recaps/recaps.service');
const { TranscriptionService } = require('../src/transcription/transcription.service');
const { parseSummary } = require('../src/recaps/summary-provider');
const url = new URL(process.env.TEST_DATABASE_URL || 'about:blank');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Use an isolated local test database');
const client = new Client({connectionString:url.toString(),ssl:false});
let sequence=0, tests=0;
const db = {
  configured:true,
  query:async(sql,args)=>(await client.query(sql,args)).rows,
  transaction:async work=>{
    const save=`test_${++sequence}`; await client.query(`SAVEPOINT ${save}`);
    try {const result=await work(client);await client.query(`RELEASE SAVEPOINT ${save}`);return result;}
    catch(error){await client.query(`ROLLBACK TO SAVEPOINT ${save}`);throw error;}
  },
  findMeetingById:async(id,c=client)=>(await c.query('SELECT * FROM "Meeting" WHERE id=$1',[id])).rows[0],
};
const pass=label=>{tests++;console.log('PASS '+label);};
const owner='automatic-audio-test-host', principal={id:owner,name:'Test host',guest:false};
let present=true, videoCalls=0, audioCalls=0, duringStart;
const jobs=new Map(), stopped=[];
function event(status,key,room,egressId=randomUUID()) {
  return {egressId,roomName:room,status,request:{case:'roomComposite',value:{fileOutputs:[{filepath:key}]}},result:{case:undefined},fileResults:status===ES.EGRESS_COMPLETE?[{filename:key,size:1000n,duration:60000000000n}]:[]};
}
const livekit={
  participants:async()=>[],
  configured:true,hostConnected:async()=>present,updateRoomMetadata:async()=>{},
  start:async(room,key)=>{videoCalls++; const job=event(ES.EGRESS_ACTIVE,key,room);jobs.set(job.egressId,job);await duringStart?.();return job;},
  startAudio:async(room,key)=>{audioCalls++;const job=event(ES.EGRESS_ACTIVE,key,room);jobs.set(job.egressId,job);return job;},
  stop:async id=>{stopped.push(id);const job=jobs.get(id);return {...job,status:ES.EGRESS_ENDING};},
  list:async room=>[...jobs.values()].filter(job=>job.roomName===room),
};
const storage={assertPrivate:async()=>{},inspect:async()=>({bytes:1000,versionId:'v1'}),remove:async()=>{},transcriptionUrl:async()=>({url:'https://example.invalid/audio.ogg'})};
const recordings=new RecordingsService(db,storage,livekit);
const rooms={end:async()=>{},setMetadata:async()=>{}};
const meetings=new MeetingsService(db,{name:async()=>principal.name},rooms,recordings);
let speechCalls=0,summaryCalls=0;
const segments=[{start:0,end:3,text:'We will review the plan tomorrow.',speaker:0,confidence:1}];
const speech={configured:true,transcribe:async()=>{speechCalls++;return{text:segments[0].text,segments};}};
const summaries={configured:true,model:'test',summarize:async()=>{summaryCalls++;return parseSummary({overview:[{text:'The plan will be reviewed tomorrow.',source:0}],decisions:[],actions:[]},segments);}};
const transcription=new TranscriptionService(db,recordings,storage,speech,{detect:async()=>true});
const recaps=new RecapsService(db,recordings,transcription,speech,summaries);
async function fixture(){
  const created=await meetings.create(principal,{creationKey:randomUUID(),title:'Automatic notes fixture'});
  await client.query('UPDATE "Meeting" SET "startedAt"=now() WHERE id=$1',[created.id]);
  return created.id;
}
async function complete(id){
  const row=(await db.query('SELECT * FROM "Recording" WHERE id=$1',[id]))[0];
  const job=jobs.get(row.egressId);
  await recordings.applyEgress(event(ES.EGRESS_COMPLETE,row.objectKey,job.roomName,row.egressId));
}
async function main(){
  await client.connect(); await client.query('BEGIN');
  for(const table of ['Meeting','MeetingParticipant','MeetingRateLimit','Recording','RecordingWebhook','MeetingAiRecap','RecordingSummary','RecordingTranscript']){
    await client.query(`CREATE TEMP TABLE "${table}" (LIKE public."${table}" INCLUDING ALL) ON COMMIT DROP`);
    assert.equal((await client.query('SELECT relpersistence FROM pg_class WHERE oid=to_regclass($1)',[`"${table}"`])).rows[0].relpersistence,'t');
  }
  const id=await fixture();
  const pref=(await db.query('SELECT * FROM "MeetingAiRecap" WHERE "meetingId"=$1',[id]))[0];
  assert.equal(pref.automatic,true); assert.equal(pref.enabled,true);
  assert.equal((await db.findMeetingById(id)).recordingEnabled,false);
  present=false;await assert.rejects(recordings.ensureAudio(id,owner),e=>e.status===409);
  assert.equal(audioCalls,0);present=true;
  const audio=await recordings.ensureAudio(id,owner);
  await recordings.ensureAudio(id,owner);
  assert.equal(audioCalls,1);assert.equal(videoCalls,0);assert.equal(audio.captureKind,'AUDIO');
  pass('new meeting automatically enables notes; verified host connection starts audio only, exactly once');

  await assert.rejects(recordings.ensureAudio(id,'attendee'),e=>e.status===404);
  await assert.rejects(recordings.stop(audio.id,owner),e=>e.status===409);
  await assert.rejects(recaps.configure(id,owner,{enabled:false,language:'multi'}),e=>e.status===400);
  await assert.rejects(recordings.start(id,owner,randomUUID()),e=>e.status===409);
  pass('attendees cannot start capture; video controls cannot stop audio; video remains off until host starts it');

  await meetings.recordNotice(id,principal,true);
  const requestKey=randomUUID();
  const video=await recordings.start(id,owner,requestKey);
  await recordings.start(id,owner,requestKey);
  const current=await meetings.recording(id,principal);
  assert.equal(current.recording.id,video.id);assert.equal(videoCalls,1);
  await recordings.stop(video.id,owner);
  assert.ok(!stopped.includes((await db.query('SELECT "egressId" FROM "Recording" WHERE id=$1',[audio.id]))[0].egressId));
  assert.equal((await recordings.accessible(audio.id,owner)).status,'RECORDING');
  await complete(video.id);
  assert.equal((await recordings.start(id,owner,requestKey)).id,video.id);
  const video2=await recordings.start(id,owner,randomUUID());
  assert.notEqual(video2.id,video.id);assert.equal(videoCalls,2);assert.equal(audioCalls,1);
  pass('video start/stop/restart saves separate clips without interrupting audio; duplicate requests replay safely');

  await recaps.tick();assert.equal(speechCalls,0);assert.equal(summaryCalls,0);
  assert.equal((await recaps.get(id,owner)).status,'WAITING_RECORDING');
  await meetings.end(id,principal);
  assert.ok(stopped.includes((await recordings.accessible(audio.id,owner)).egressId));
  await complete(audio.id);await complete(video2.id);
  await recaps.tick();await transcription.tick();await recaps.tick();await recaps.tick();
  assert.equal(speechCalls,1);assert.equal(summaryCalls,1);
  assert.equal((await recaps.get(id,owner)).status,'READY');
  assert.equal((await transcription.get(audio.id,owner)).status,'READY');
  assert.equal((await db.query('SELECT * FROM "RecordingSummary" WHERE "recordingId"=ANY($1::uuid[])',[[video.id,video2.id]])).length,0);
  await assert.rejects(recordings.link(audio.id,owner,false),e=>e.status===404);
  pass('ending the meeting finalizes audio and produces one transcript/summary; optional videos do not create duplicate AI jobs');

  const notesPage=await recordings.list(owner,'1',undefined,'all','recaps');
  assert.deepEqual(notesPage.items.map(item=>item.id),[audio.id]);assert.equal(notesPage.nextCursor,null);
  const videosPage=await recordings.list(owner,'1',undefined,'all','videos');
  assert.equal(videosPage.items[0].captureKind,'VIDEO');assert.ok(videosPage.nextCursor);
  const olderVideos=await recordings.list(owner,'1',videosPage.nextCursor,'all','videos');
  assert.equal(olderVideos.items[0].captureKind,'VIDEO');assert.notEqual(olderVideos.items[0].id,videosPage.items[0].id);assert.equal(olderVideos.nextCursor,null);
  assert.equal((await recordings.list('uninvited-user','20',undefined,'all','videos')).items.length,0);
  assert.equal((await recordings.list(owner,'20',undefined,'shared','recaps')).items.length,0);
  await assert.rejects(recordings.list(owner,'20',undefined,'all','invalid'),e=>e.status===400);
  pass('AI notes and video libraries filter before pagination and retain ownership checks');

  const audioOnlyId=await fixture();const audioOnly=await recordings.ensureAudio(audioOnlyId,owner);
  await meetings.end(audioOnlyId,principal);await complete(audioOnly.id);
  await recaps.tick();await transcription.tick();await recaps.tick();
  assert.equal((await recaps.get(audioOnlyId,owner)).status,'READY');
  assert.equal((await db.query('SELECT 1 FROM "Recording" WHERE "meetingId"=$1 AND "captureKind"=\'VIDEO\'',[audioOnlyId])).length,0);
  pass('a meeting with video recording OFF throughout still produces its transcript and summary');

  const failedVideoMeeting=await fixture();const independentAudio=await recordings.ensureAudio(failedVideoMeeting,owner);
  await meetings.recordNotice(failedVideoMeeting,principal,true);
  const failedVideo=await recordings.start(failedVideoMeeting,owner,randomUUID());
  const failedVideoRow=await recordings.accessible(failedVideo.id,owner);
  await recordings.applyEgress({...event(ES.EGRESS_FAILED,failedVideoRow.objectKey,failedVideoRow.roomName,failedVideoRow.egressId),error:'Video encoder failed'});
  await meetings.end(failedVideoMeeting,principal);await complete(independentAudio.id);
  await recaps.tick();await transcription.tick();await recaps.tick();
  assert.equal((await recordings.accessible(failedVideo.id,owner)).status,'FAILED');
  assert.equal((await recaps.get(failedVideoMeeting,owner)).status,'READY');
  pass('a failed video capture does not block the independent transcript and summary');

  const silentId=await fixture();const silent=await recordings.ensureAudio(silentId,owner);
  const silentRow=await recordings.accessible(silent.id,owner);
  const noAudio={...event(ES.EGRESS_ABORTED,silentRow.objectKey,silentRow.roomName,silentRow.egressId),errorCode:412,error:'Start signal not received'};
  noAudio.request.value.audioOnly=true;noAudio.request.value.layout='';noAudio.request.value.customBaseUrl='';
  await recordings.applyEgress(noAudio);
  assert.equal((await recordings.accessible(silent.id,owner)).status,'NO_AUDIO');
  await meetings.end(silentId,principal);await recaps.tick();
  assert.equal((await recaps.get(silentId,owner)).status,'NO_AUDIO');
  assert.equal((await recaps.get(silentId,owner)).recordingError,null);
  assert.equal((await db.query('SELECT 1 FROM "RecordingTranscript" WHERE "recordingId"=$1',[silent.id])).length,0);
  assert.equal(captureFailure(noAudio,'VIDEO'),'CAPTURE_FAILED');
  assert.equal(captureFailure({...noAudio,error:'Upload failed'},'AUDIO'),'CAPTURE_FAILED');
  assert.equal(captureFailure({...noAudio,fileResults:[{filename:silentRow.objectKey,size:10n,duration:1n}]},'AUDIO'),'CAPTURE_FAILED');
  assert.equal(captureFailure({...noAudio,request:{case:'roomComposite',value:{...noAudio.request.value,customBaseUrl:'https://example.invalid'}}},'AUDIO'),'CAPTURE_FAILED');
  pass('a capture ended before receiving audio explains the missing transcript; other capture failures are not mislabeled');

  const recovered=await fixture();const before=audioCalls;await recordings.reconcile();
  assert.equal(audioCalls,before+1);
  assert.equal((await db.query('SELECT status FROM "Recording" WHERE "meetingId"=$1',[recovered]))[0].status,'RECORDING');
  pass('durable worker recovers audio start when both browser request and webhook were missed');

  const raced=await fixture();await meetings.recordNotice(raced,principal,true);
  duringStart=async()=>{await client.query('UPDATE "Meeting" SET "endedAt"=now() WHERE id=$1',[raced]);};
  const raceVideo=await recordings.start(raced,owner,randomUUID());duringStart=undefined;
  assert.equal(raceVideo.status,'PROCESSING');
  pass('meeting ending during a start request immediately stops the newly confirmed capture');

  const oldStart=EgressClient.prototype.startRoomCompositeEgress;
  process.env.LIVEKIT_URL='wss://example.invalid';process.env.LIVEKIT_API_KEY='test';process.env.LIVEKIT_API_SECRET='test';
  let sdkOptions;
  EgressClient.prototype.startRoomCompositeEgress=async(room,output,options)=>{sdkOptions={output,options};return {};};
  try{await new LiveKitRecordingService({egressUpload:()=>({})}).startAudio('room','audio.ogg');}
  finally{EgressClient.prototype.startRoomCompositeEgress=oldStart;}
  assert.deepEqual(sdkOptions.options,{audioOnly:true});assert.equal(sdkOptions.output.fileType,EncodedFileType.OGG);
  pass('audio SDK request contains no video layout/template and writes an OGG audio file');
  await client.query('ROLLBACK');
  // Exercise the actual retention trigger, whose function deliberately uses public.
  // This database is local and every fixture write is rolled back.
  await client.query('BEGIN');
  const retentionId=randomUUID(), audioId=randomUUID(), videoId=randomUUID();
  await client.query(`INSERT INTO public."Meeting"(id,"ownerId",title,"roomName") VALUES($1::uuid,$2,'Retention fixture',$1::text)`,[retentionId,owner]);
  await client.query(`INSERT INTO public."MeetingAiRecap"("meetingId",enabled,automatic,"requestedBy") VALUES($1,true,true,$2)`,[retentionId,owner]);
  for(const [rid,kind] of [[audioId,'AUDIO'],[videoId,'VIDEO']])await client.query(`INSERT INTO public."Recording"(id,"meetingId","ownerId","objectKey","captureKind",status) VALUES($1::uuid,$2,$3,$1::text,$4,'READY')`,[rid,retentionId,owner,kind]);
  await client.query(`INSERT INTO public."RecordingSummary"("recordingId") VALUES($1)`,[audioId]);
  await client.query(`UPDATE public."Recording" SET status='DELETED' WHERE id=$1`,[videoId]);
  assert.equal((await client.query(`SELECT enabled FROM public."MeetingAiRecap" WHERE "meetingId"=$1`,[retentionId])).rows[0].enabled,true);
  assert.equal((await client.query(`SELECT 1 FROM public."RecordingSummary" WHERE "recordingId"=$1`,[audioId])).rows.length,1);
  await client.query(`UPDATE public."Recording" SET status='DELETED' WHERE id=$1`,[audioId]);
  assert.equal((await client.query(`SELECT 1 FROM public."RecordingSummary" WHERE "recordingId"=$1`,[audioId])).rows.length,0);
  pass('deleting video preserves audio recap; deleting audio removes the associated summary');
  await client.query('ROLLBACK');
  console.log(`Completed ${tests} automatic audio/video checks. Provider calls are mocked.`);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{await client.query('ROLLBACK').catch(()=>{});await client.end();});

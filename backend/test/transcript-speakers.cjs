// Real services/SQL/migrations, isolated disk database, no AI or account calls.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({transpileOnly:true,project:path.join(__dirname,'../tsconfig.json')});
const { PGlite } = require(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const { RecordingsService } = require('../src/recordings/recordings.service');
const { TranscriptionService } = require('../src/transcription/transcription.service');
const { transcriptSpeakers } = require('../src/transcription/transcript-speakers');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'meetivox-speaker-test-'));
let database;
const db = {
  configured:true,
  query:async(sql,values=[])=>(await database.query(sql,values)).rows,
  transaction:async work=>{await database.exec('BEGIN');try{const value=await work(database);await database.exec('COMMIT');return value;}catch(error){await database.exec('ROLLBACK');throw error;}},
};
const service = () => new TranscriptionService(db,new RecordingsService(db,{},{}),{}, {configured:true,transcribe:()=>{throw Error('Naming must never transcribe again');}},{});
const segment = (speaker,text='Hello.') => ({speaker,text,start:0,end:1,confidence:.99});
let checks=0;
function pass(label){checks++;console.log('PASS '+label);}
async function fixture(people,segments,ended=true){
 const meetingId=randomUUID(),id=randomUUID();
 await db.query(`INSERT INTO "Meeting" (id,"ownerId",title,"roomName","hostName","startedAt","endedAt","recapAudience") VALUES($1,'host','Speaker test',$2,'Host account',now(),CASE WHEN $3 THEN now() ELSE NULL END,'JOINED')`,[meetingId,'speaker-test-'+meetingId,ended]);
 for(const [userId,displayName,joined=true] of people) await db.query(`INSERT INTO "MeetingParticipant" ("meetingId","userId","displayName","joinedAt") VALUES($1,$2,$3,CASE WHEN $4 THEN now() ELSE NULL END)`,[meetingId,userId,displayName,joined]);
 await db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status,"sizeBytes","durationSeconds") VALUES($1,$2,'host',$3,'AUDIO','READY',123,10)`,[id,meetingId,'speaker-tests/'+id]);
 await db.query(`INSERT INTO "RecordingTranscript" ("recordingId","requestedBy",status,text,segments,"completedAt") VALUES($1,'host','READY',$2,$3::jsonb,now())`,[id,segments.map(s=>s.text).join(' '),JSON.stringify(segments)]);
 return {id,meetingId};
}
(async()=>{
 database=await PGlite.create(path.join(root,'data'));
 await database.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
 const migrations=path.join(__dirname,'../prisma/migrations');
 for(const name of fs.readdirSync(migrations).sort()){
  const file=path.join(migrations,name,'migration.sql');if(fs.existsSync(file))await database.exec(fs.readFileSync(file,'utf8'));
 }
 const solo=await fixture([['host','Aasif Mohd']],[segment(0)]);
 let result=await service().get(solo.id,'host');
 assert.equal(result.speakerNames['0'],'Aasif Mohd');assert.equal(result.speakerAssignments['0'],'host');
 assert.deepEqual(result.speakerRoles,{'0':'Host'});
 assert.equal(result.canEditSpeakers,true);pass('single-participant recording uses the saved account name, including existing transcripts');
 const live=await fixture([['host','Aasif Mohd']],[segment(0)],false);
 assert.deepEqual((await service().get(live.id,'host')).speakerNames,{});pass('active meetings are not prematurely attributed to the only current participant');
 const split=await fixture([['host','Aasif Mohd']],[segment(0),segment(1)]);
 assert.deepEqual((await service().get(split.id,'host')).speakerNames,{});pass('multiple detected voices are not automatically assigned to one account');
 const group=await fixture([['host','Aasif Mohd'],['member','Priya Sharma'],['guest:visitor','Guest visitor'],['invited','Unjoined user',false]],[segment(0,'Please share the draft.'),segment(1,'Yes, I will.'),segment(null,'Thank you.')]);
 result=await service().get(group.id,'host');assert.deepEqual(result.speakerNames,{});assert.deepEqual(result.speakerRoles,{});assert.equal(result.participants.length,3);
 pass('group voice order is not confused with participant join order; unjoined invitees are excluded');
 result=await service().nameSpeaker(group.id,'host',{speaker:0,participantId:'member'});
 assert.equal(result.speakerNames['0'],'Priya Sharma');
 result=await service().nameSpeaker(group.id,'host',{speaker:1,participantId:'host'});
 assert.equal(result.speakerNames['1'],'Aasif Mohd');assert.equal(result.speakerNames['0'],'Priya Sharma');
 result=await service().nameSpeaker(group.id,'host',{speaker:null,participantId:'guest:visitor'});
 assert.equal(result.speakerNames.null,'Guest visitor');assert.deepEqual(result.speakerRoles,{'0':'Participant','1':'Host',null:'Guest'});pass('host can match named account/guest participants and roles without changing other voices');
 const shared=await service().get(group.id,'member');assert.equal(shared.speakerNames['0'],'Priya Sharma');assert.equal(shared.canEditSpeakers,false);assert.deepEqual(shared.participants,[]);assert.deepEqual(shared.speakerAssignments,{});
 assert.deepEqual(shared.speakerRoles,{'0':'Participant','1':'Host',null:'Guest'});
 await assert.rejects(service().nameSpeaker(group.id,'member',{speaker:0,participantId:'member'}),e=>e.status===403);
 await assert.rejects(service().get(group.id,'stranger'),e=>e.status===404);
 pass('shared viewers see the same names, but cannot edit or read participant account IDs');
 for(const body of [{speaker:0,participantId:'outsider'},{speaker:0,participantId:'invited'},{speaker:999,participantId:'host'},{speaker:'0',participantId:'host'},{speaker:0,participantId:'host',name:'Forged name'},{speaker:-1,participantId:'host'}])
  await assert.rejects(service().nameSpeaker(group.id,'host',body),e=>e.status===400);
 pass('invalid speakers, unrelated accounts and client-supplied names are rejected');
 result=await service().nameSpeaker(solo.id,'host',{speaker:0,participantId:null});assert.deepEqual(result.speakerNames,{});assert.deepEqual(result.speakerRoles,{});
 assert.deepEqual((await service().get(solo.id,'host')).speakerNames,{});pass('clearing a speaker persists and overrides automatic single-person naming');
 const unnamed=await fixture([['host','Aasif Mohd'],['member',null]],[segment(0)]);
 assert.deepEqual((await service().get(unnamed.id,'host')).speakerNames,{});pass('missing profile names do not turn a group recording into a single-person match');
 const counts=await db.query(`SELECT text,segments,"completedAt" FROM "RecordingTranscript" WHERE "recordingId"=$1`,[group.id]);
 await database.close();database=await PGlite.create(path.join(root,'data'));
 result=await service().get(group.id,'host');assert.equal(result.speakerNames['0'],'Priya Sharma');
 const after=await db.query(`SELECT text,segments,"completedAt" FROM "RecordingTranscript" WHERE "recordingId"=$1`,[group.id]);assert.deepEqual(after,counts);
 pass('names survive a database restart; transcript wording, timestamps and completion time remain unchanged');
 await db.query(`UPDATE "Recording" SET "expiresAt"=now()-interval '1 minute' WHERE id=$1`,[group.id]);
 await assert.rejects(service().nameSpeaker(group.id,'host',{speaker:0,participantId:'host'}),e=>e.status===409);
 await service().tick();assert.equal((await db.query(`SELECT 1 FROM "RecordingTranscript" WHERE "recordingId"=$1`,[group.id])).length,0);
 pass('expiry blocks naming and purges speaker assignments with the transcript');
 assert.deepEqual(transcriptSpeakers([segment(0)], [{userId:'a',displayName:'First'}], {}, true).names,{'0':'First'});
 console.log(`Completed ${checks} speaker identity checks. No external calls made.`);
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
 await database?.close();
 const resolved=fs.realpathSync(root);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('meetivox-speaker-test-'));fs.rmSync(resolved,{recursive:true});
});

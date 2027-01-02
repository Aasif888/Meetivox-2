// Uses a fresh disk-backed PGlite database and real migrations/services.
// Set PGLITE_TEST_MODULE to an installed @electric-sql/pglite package directory.
// No application database, credentials, network provider, or user content is used.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const phase = process.env.MEETIVOX_PERSISTENCE_PHASE;

if (!phase) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meetivox-content-persistence-'));
  fs.writeFileSync(path.join(root, 'isolated-test'), 'meeting-content-persistence');
  for (const next of ['write', 'process', 'read']) {
    const child = spawnSync(process.execPath, [__filename], {
      env: { ...process.env, MEETIVOX_PERSISTENCE_PHASE: next, MEETIVOX_PERSISTENCE_DIR: root },
      stdio: 'inherit', windowsHide: true, timeout: 120000,
    });
    if (child.status !== 0) {
      console.error(`FAIL ${next}; isolated fixture retained at ${root}`);
      process.exit(child.status || 1);
    }
  }
  // Only remove the fresh directory created by this test, after checking its path.
  const resolved = fs.realpathSync(root), temp = fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(resolved), temp);
  assert.ok(path.basename(resolved).startsWith('meetivox-content-persistence-'));
  fs.rmSync(resolved, { recursive: true });
  console.log('PASS database and application process restarts retain all saved meeting content');
} else {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}

async function main() {
  assert.ok(['write', 'process', 'read'].includes(phase));
  const root = process.env.MEETIVOX_PERSISTENCE_DIR;
  assert.equal(fs.readFileSync(path.join(root, 'isolated-test'), 'utf8'), 'meeting-content-persistence');
  const { PGlite } = require(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
  require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
  const { MeetingsService } = require('../src/meetings/meetings.service');
  const { CollaborationService } = require('../src/meetings/collaboration.service');
  const { RecordingsService } = require('../src/recordings/recordings.service');
  const { TranscriptionService } = require('../src/transcription/transcription.service');
  const { RecapsService } = require('../src/recaps/recaps.service');
  const { parseSummary } = require('../src/recaps/summary-provider');
  const database = await PGlite.create(path.join(root, 'data'));
  try {
    if (phase === 'write') {
      await database.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
      const migrations = path.join(__dirname, '../prisma/migrations');
      for (const name of fs.readdirSync(migrations).sort()) {
        const file = path.join(migrations, name, 'migration.sql');
        if (fs.existsSync(file)) await database.exec(fs.readFileSync(file, 'utf8'));
      }
    }
    const db = {
      configured: true,
      query: async (sql, values = []) => (await database.query(sql, values)).rows,
      transaction: async work => {
        await database.exec('BEGIN');
        try { const result = await work(database); await database.exec('COMMIT'); return result; }
        catch (error) { await database.exec('ROLLBACK'); throw error; }
      },
      findMeetingById: async (id, client = database, lock = false) =>
        (await client.query(`SELECT * FROM "Meeting" WHERE id=$1 AND "meetingType"='MEETING'${lock ? ' FOR UPDATE' : ''}`, [id])).rows[0],
    };
    let speechCalls = 0, summaryCalls = 0;
    const text = 'Complete the analog unit. पहले analog unit पूरा करना है।';
    const segments = [{ start: 1.25, end: 5.75, text, speaker: 0, confidence: 0.99 }];
    const summary = parseSummary({ overview: [{text:'Finish the analog unit.',source:0}], decisions: [], actions: [{text:'पहले analog unit पूरा करना है।',source:0}] }, segments);
    const storage = { transcriptionUrl: async () => ({url:'https://fixture.invalid/audio'}), remove: async () => {} };
    const speech = { configured: true, transcribe: async () => { speechCalls++; return {text,segments}; } };
    const provider = { configured: true, model: 'fixture', summarize: async () => { summaryCalls++; return summary; } };
    const recordings = new RecordingsService(db, storage, {});
    const meetings = new MeetingsService(db, {name:async () => 'Persistence test host'}, {}, recordings);
    const collaboration = new CollaborationService(db, meetings, {});
    const transcription = new TranscriptionService(db, recordings, storage, speech, {detect:async()=>true});
    const recaps = new RecapsService(db, recordings, transcription, speech, provider);
    const manifest = path.join(root, 'fixture.json');
    const principal = {id:'persistence-fixture-host',name:'Persistence test host',guest:false};

    if (phase === 'write') {
      const meeting = await meetings.create(principal, {creationKey:randomUUID(),title:'Persistence fixture'});
      const id = meeting.id;
      let board = await collaboration.read(id, principal);
      const pageId = board.state.pages[0].id;
      await collaboration.command(id, principal, {id:randomUUID(),kind:'page-rename',pageId,title:'Study notes'});
      const element = {id:'note-text',type:'text',x:24,y:32,width:380,height:40,angle:0,strokeWidth:1,opacity:100,fontSize:20,text};
      const operation = {id:randomUUID(),kind:'elements',pageId,changes:[{element,expected:0}]};
      await collaboration.command(id, principal, operation);
      await collaboration.command(id, principal, operation); // Retry after a lost acknowledgement.
      await collaboration.command(id, principal, {id:randomUUID(),kind:'page-add',title:'Next steps'});
      await collaboration.command(id, principal, {id:randomUUID(),kind:'chat',text:'Please review these notes tomorrow.'});
      const dataURL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7h8AAAAASUVORK5CYII=';
      const asset = await collaboration.upload(id, principal, {dataURL});
      await collaboration.command(id, principal, {id:randomUUID(),kind:'elements',pageId,changes:[{expected:0,element:{...element,id:'board-image',type:'image',fileId:asset.id}}]});
      board = await collaboration.read(id, principal);
      await db.query('UPDATE "Meeting" SET "startedAt"=now(),"endedAt"=now() WHERE id=$1', [id]);
      const audioId = randomUUID();
      await db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status,"sizeBytes","durationSeconds") VALUES($1,$2,$3,$4,'AUDIO','READY',1024,60)`, [audioId,id,principal.id,`fixture/${audioId}.ogg`]);
      await recaps.tick();
      assert.equal((await db.query('SELECT status FROM "RecordingTranscript" WHERE "recordingId"=$1',[audioId]))[0].status,'QUEUED');
      assert.equal(speechCalls,0);
      fs.writeFileSync(manifest, JSON.stringify({id,audioId,state:board.state,assetId:asset.id,dataURL,operation}));
      console.log('PASS whiteboard pages, text, image, chat, and transcript job committed to the database');
      return;
    }

    const fixture = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const board = await collaboration.read(fixture.id, principal);
    assert.deepEqual(board.state, fixture.state);
    assert.equal(board.readOnly,true);
    assert.equal((await collaboration.asset(fixture.id,principal,fixture.assetId)).dataURL,fixture.dataURL);
    await assert.rejects(collaboration.command(fixture.id,principal,fixture.operation),error=>error.status===403);
    if (phase === 'process') {
      assert.equal((await db.query('SELECT status FROM "RecordingTranscript" WHERE "recordingId"=$1',[fixture.audioId]))[0].status,'QUEUED');
      await transcription.tick(); await recaps.tick();
      assert.equal(speechCalls,1); assert.equal(summaryCalls,1);
      assert.equal((await transcription.get(fixture.audioId,principal.id)).text,text);
      assert.deepEqual((await recaps.get(fixture.id,principal.id)).content,summary);
      console.log('PASS queued transcription resumes after restart and saves full text, timestamps, and summary');
      return;
    }

    const transcript = await transcription.get(fixture.audioId,principal.id);
    assert.equal(transcript.status,'READY'); assert.equal(transcript.text,text); assert.deepEqual(transcript.segments,segments);
    assert.deepEqual((await recaps.get(fixture.id,principal.id)).content,summary);
    await transcription.tick(); await recaps.tick();
    assert.equal(speechCalls,0); assert.equal(summaryCalls,0);
    assert.equal((await recordings.list(principal.id,'20',undefined,'all','recaps')).items[0].id,fixture.audioId);
    const attendee = {id:'persistence-fixture-attendee',name:'Test attendee',guest:false};
    await db.query('INSERT INTO "MeetingParticipant" ("meetingId","userId","joinedAt") VALUES($1,$2,now())',[fixture.id,attendee.id]);
    assert.equal((await recordings.sharing(fixture.id,principal.id)).recapAudience,'JOINED', 'new meetings share saved content with joined participants by default');
    assert.equal((await transcription.get(fixture.audioId,attendee.id)).text,text);
    await recordings.sharing(fixture.id,principal.id,{recapAudience:'HOST',allowDownloads:false});
    await assert.rejects(collaboration.read(fixture.id,attendee),error=>error.status===403);
    await assert.rejects(transcription.get(fixture.audioId,attendee.id),error=>error.status===404);
    await assert.rejects(recaps.get(fixture.id,attendee.id),error=>error.status===404);
    await recordings.sharing(fixture.id,principal.id,{recapAudience:'JOINED',allowDownloads:false});
    assert.deepEqual((await collaboration.read(fixture.id,attendee)).state,fixture.state);
    assert.equal((await transcription.get(fixture.audioId,attendee.id)).text,text);
    assert.deepEqual((await recaps.get(fixture.id,attendee.id)).content,summary);
    await assert.rejects(transcription.get(fixture.audioId,'uninvited-person'),error=>error.status===404);
    const videoId = randomUUID();
    await db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status) VALUES($1,$2,$3,$4,'VIDEO','READY')`,[videoId,fixture.id,principal.id,`fixture/${videoId}.mp4`]);
    await recordings.remove(videoId,principal.id);
    assert.equal((await transcription.get(fixture.audioId,principal.id)).text,text);
    assert.deepEqual((await recaps.get(fixture.id,principal.id)).content,summary);
    console.log('PASS saved content remains readable after a second restart; no regeneration; video deletion keeps notes');

    for (const table of ['MeetingCollaboration','MeetingBoardAsset','MeetingOperation','RecordingTranscript','RecordingSummary','MeetingAiRecap']) {
      const [row] = await db.query('SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass($1)',[`public."${table}"`]);
      assert.equal(row.relrowsecurity,true);
      for (const role of ['anon','authenticated']) {
        const [access] = await db.query("SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') AS allowed",[role,`public."${table}"`]);
        assert.equal(access.allowed,false);
      }
    }
    console.log('PASS host/shared-attendee access and private database table protections');
  } finally { await database.close(); }
}

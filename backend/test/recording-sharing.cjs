// Real SQL/services in an isolated PostgreSQL-compatible database. No user data,
// provider calls or application database. Set PGLITE_TEST_MODULE if needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { PGlite } = require(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const { RecordingsService } = require('../src/recordings/recordings.service');
const { RecapsService } = require('../src/recaps/recaps.service');
const { TranscriptionService } = require('../src/transcription/transcription.service');
const { DashboardController } = require('../src/dashboard/dashboard.controller');
const { CollaborationService } = require('../src/meetings/collaboration.service');
const { MeetingsService } = require('../src/meetings/meetings.service');

async function main() {
  const database = await PGlite.create();
  try {
    await database.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
    const migrations = path.join(__dirname, '../prisma/migrations');
    for (const name of fs.readdirSync(migrations).sort()) {
      const file = path.join(migrations, name, 'migration.sql');
      if (fs.existsSync(file)) await database.exec(fs.readFileSync(file, 'utf8'));
    }
    const db = {
      configured: true,
      query: async (sql, values = []) => (await database.query(sql, values)).rows,
      transaction: async work => {
        await database.exec('BEGIN');
        try { const value = await work(database); await database.exec('COMMIT'); return value; }
        catch (error) { await database.exec('ROLLBACK'); throw error; }
      },
      findMeetingById: async id => (await database.query('SELECT * FROM "Meeting" WHERE id=$1', [id])).rows[0],
    };
    const storage = { signedUrl: async () => ({ url: 'https://fixture.invalid/private-video' }) };
    const recordings = new RecordingsService(db, storage, {});
    const transcription = new TranscriptionService(db, recordings, storage, { configured: true }, {});
    const recaps = new RecapsService(db, recordings, transcription, { configured: true }, { configured: true });
    const dashboard = new DashboardController(recordings, db);
    const boards = new CollaborationService(db, {}, {});
    const meetings = new MeetingsService(db, { name: async () => 'Test host' }, {}, recordings);
    const principal = { id: 'host', name: 'Test host', guest: false };
    const created = await meetings.create(principal, { title: 'Sharing fixture', creationKey: randomUUID() });
    const meeting = created.id, audio = randomUUID(), video = randomUUID();
    assert.deepEqual(await recordings.sharing(meeting, 'host'), { recapAudience: 'JOINED', allowDownloads: false });
    const privateInput = { title: 'Private fixture', creationKey: randomUUID(), recapAudience: 'HOST' };
    const privateMeeting = await meetings.create(principal, privateInput);
    const retried = await meetings.create(principal, { title: privateInput.title, creationKey: privateInput.creationKey });
    assert.equal(retried.id, privateMeeting.id);
    assert.equal((await recordings.sharing(privateMeeting.id, 'host')).recapAudience, 'HOST', 'retry must preserve an existing privacy choice');
    for (const recapAudience of [null, ['JOINED'], 'ALL']) {
      await assert.rejects(meetings.create(principal, { title: 'Invalid fixture', creationKey: randomUUID(), recapAudience }), /Choose who/);
    }
    console.log('PASS new meetings share by default, explicit private choice and idempotent creation are preserved');
    await db.query(`UPDATE "Meeting" SET "startedAt"=now()-interval '30 minutes' WHERE id=$1`, [meeting]);
    for (const user of ['host', 'friend', 'friend-two', 'invited', 'removed', 'guest:anonymous']) {
      await db.query(`INSERT INTO "MeetingParticipant" ("meetingId","userId","displayName","joinedAt","removedAt") VALUES($1,$2,$2,CASE WHEN $2='invited' THEN NULL ELSE now() END,CASE WHEN $2='removed' THEN now() ELSE NULL END)`, [meeting, user]);
    }
    for (const [id, kind] of [[audio, 'AUDIO'], [video, 'VIDEO']]) {
      await db.query(`INSERT INTO "Recording" (id,"meetingId","ownerId","objectKey","captureKind",status,"sizeBytes") VALUES($1::uuid,$2,'host',$1::text,$3,'PROCESSING',2048)`, [id, meeting, kind]);
    }
    await db.query(`INSERT INTO "RecordingSummary" ("recordingId",status) VALUES($1,'WAITING_TRANSCRIPT')`, [audio]);
    const list = (user, view = 'recaps', scope = 'all') => recordings.list(user, '20', undefined, scope, view);
    assert.equal((await list('host')).items.length, 1);
    assert.equal((await list('friend')).items.length, 0);
    for (const user of ['friend', 'stranger', 'removed']) {
      await assert.rejects(recordings.sharing(meeting, user), /not found/);
      await assert.rejects(recordings.sharing(meeting, user, { recapAudience: 'JOINED', allowDownloads: true }), /not found/);
    }
    for (const body of [null, [], {}, { recapAudience: 'ALL', allowDownloads: false }, { recapAudience: 'JOINED', allowDownloads: 'true' }, { recapAudience: 'JOINED', allowDownloads: false, ownerId: 'friend' }]) {
      await assert.rejects(recordings.sharing(meeting, 'host', body), /Choose who/);
    }
    console.log('PASS strict input validation and host-only sharing changes');

    assert.equal((await list('friend')).items.length, 0, 'active meetings remain private until ended');
    await db.query('UPDATE "Meeting" SET "endedAt"=now() WHERE id=$1', [meeting]);
    assert.equal((await list('friend')).items[0].status, 'PROCESSING');
    assert.equal((await list('friend', 'recaps', 'shared')).items.length, 1);
    assert.equal((await list('friend', 'recaps', 'hosted')).items.length, 0);
    assert.equal((await list('friend', 'videos')).items.length, 1);
    assert.equal((await list('friend-two')).items.length, 1);
    assert.equal((await list('friend-two', 'videos')).items.length, 1);
    for (const user of ['stranger', 'invited', 'removed', 'new-account-after-guest-join']) {
      assert.equal((await list(user)).items.length, 0);
      await assert.rejects(recordings.accessible(audio, user), /not found/);
    }
    assert.equal((await recaps.get(meeting, 'friend')).owner, false);
    await assert.rejects(recaps.configure(meeting, 'friend', {}), /Only the host/);
    console.log('PASS ended meeting appears for a joined account, never an invite, removed user or unrelated account');

    const segments = [{ start: 1, end: 2, text: 'We agreed to meet tomorrow.', speaker: 0, participantId: 'host' }];
    await db.query(`UPDATE "Recording" SET status='READY' WHERE "meetingId"=$1`, [meeting]);
    await db.query(`INSERT INTO "RecordingTranscript" ("recordingId","requestedBy",status,text,segments) VALUES($1,'host','READY','We agreed to meet tomorrow.',$2::jsonb)`, [audio, JSON.stringify(segments)]);
    await db.query(`UPDATE "RecordingSummary" SET status='READY',content=$2::jsonb WHERE "recordingId"=$1`, [audio, JSON.stringify({ overview: [{ text: 'Meet tomorrow.', source: 0 }], decisions: [], actions: [] })]);
    assert.equal((await recaps.get(meeting, 'friend')).status, 'READY');
    assert.equal((await transcription.get(audio, 'friend')).text, 'We agreed to meet tomorrow.');
    assert.ok((await boards.read(meeting, { id: 'friend', guest: false })).readOnly);
    assert.equal((await recordings.link(video, 'friend', false)).url, 'https://fixture.invalid/private-video');
    await assert.rejects(recordings.link(video, 'friend', true), /disabled downloads/);
    await assert.rejects(recordings.remove(video, 'friend'), /Only the recording owner/);
    assert.equal((await transcription.get(audio, 'friend')).canDownload, false);
    const metrics = await dashboard.getDashboard({ identity: { userId: 'friend' } });
    assert.equal(metrics.metrics.readySummaries, 1);
    assert.equal(metrics.periods['30'].readySummaries, 1);
    assert.equal(metrics.metrics.recordingBytes, 0, 'shared bytes belong to the host');
    assert.equal(metrics.periods['30'].completedMeetings, 0, 'hosted activity remains hosted');
    console.log('PASS processing → ready, shared transcript/board/video, analytics and download restrictions');

    await recordings.sharing(meeting, 'host', { recapAudience: 'JOINED', allowDownloads: true });
    assert.ok((await recordings.link(video, 'friend', true)).url);
    assert.equal((await transcription.get(audio, 'friend')).canDownload, true);
    await recordings.sharing(meeting, 'host', { recapAudience: 'HOST', allowDownloads: false });
    assert.equal((await list('friend')).items.length, 0);
    await assert.rejects(recaps.get(meeting, 'friend'), /not found/);
    await assert.rejects(transcription.get(audio, 'friend'), /not found/);
    await assert.rejects(recordings.link(video, 'friend', false), /not found/);
    await assert.rejects(boards.read(meeting, { id: 'friend', guest: false }), /not shared/);
    assert.equal((await dashboard.getDashboard({ identity: { userId: 'friend' } })).periods['30'].readySummaries, 0);
    assert.equal((await list('host')).items.length, 1);
    console.log('PASS download opt-in and revocation across recap, transcript, board, recording and analytics');
  } finally { await database.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

// Run with the API/worker stopped, against an isolated migrated local database.
// Uses session-local temporary data; no remote services or public-table writes.
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { databasePoolMax } = require('../src/recordings/database-connection');
const { RecordingDatabase } = require('../src/recordings/recording-database.service');
const { RecordingsService } = require('../src/recordings/recordings.service');
const { MeetingsService } = require('../src/meetings/meetings.service');

const url = new URL(process.env.TEST_DATABASE_URL || 'about:blank');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use an isolated local test database');
Object.assign(process.env, {
  DATABASE_URL: url.toString(), DATABASE_POOL_MAX: '1', NODE_ENV: 'development',
  DATABASE_SSL_CA: '', DATABASE_SSL_CA_FILE: '',
});
const db = new RecordingDatabase();
const recordings = new RecordingsService(db, {}, {});
const id = randomUUID(), owner = 'concurrency-test-host';
let completed = 0;
let fixtureCreated = false;
const deadline = setTimeout(() => { console.error('FAIL concurrent database requests stalled'); process.exit(1); }, 30000);

async function main() {
  assert.equal(databasePoolMax({}), 5);
  assert.equal(databasePoolMax({ DATABASE_POOL_MAX: '1' }), 1);
  for (const value of ['0', '-1', '1.5', '21', 'invalid']) assert.throws(() => databasePoolMax({ DATABASE_POOL_MAX: value }));
  await db.transaction(async client => {
    assert.equal((await client.query('SELECT relpersistence FROM pg_class WHERE oid=to_regclass($1)', ['"Meeting"'])).rows[0].relpersistence, 'p', 'A previous test left a temporary Meeting table; clean up before running');
    await client.query('CREATE TEMP TABLE "Meeting" (LIKE public."Meeting" INCLUDING ALL)');
    await client.query(`INSERT INTO "Meeting"(id,"ownerId",title,"roomName","startedAt","endedAt") VALUES($1::uuid,$2,'Concurrency test',$1::text,now(),now())`, [id, owner]);
  });
  fixtureCreated = true;
  assert.equal((await db.query('SELECT relpersistence FROM pg_class WHERE oid=to_regclass($1)', ['"Meeting"']))[0].relpersistence, 't');

  // The broken multiplexer returned no rows/08P01 when parameterized host
  // lookups overlapped transactions from polling and background capture jobs.
  await Promise.all(Array.from({ length: 5 }, async (_, reader) => {
    for (let iteration = 0; iteration < 20; iteration++) {
      const marker = `${reader}:${iteration}`;
      if (reader < 2) {
        await db.transaction(async client => {
          const meeting = await db.findMeetingById(id, client, true);
          assert.equal(meeting.ownerId, owner);
          await new Promise(resolve => setTimeout(resolve, 5));
          const { rows } = await client.query('SELECT $1::text AS marker', [marker]);
          assert.equal(rows[0].marker, marker);
        });
      } else {
        const [meeting] = await db.query('SELECT * FROM "Meeting" WHERE id=$1 AND "ownerId"=$2 AND "meetingType"=$3', [id, owner, 'MEETING']);
        assert.equal(meeting?.id, id);
        const [result] = await db.query('SELECT $1::text AS marker,$2::integer AS iteration', [marker, iteration]);
        assert.equal(result.marker, marker);
        assert.equal(result.iteration, iteration);
        // A real hosted meeting must reach its active-meeting check, never a
        // spurious 404. Another identity must still be denied.
        await assert.rejects(recordings.ensureAudio(id, owner), error => error.status === 409);
        await assert.rejects(recordings.ensureAudio(id, 'another-host'), error => error.status === 404);
      }
      completed++;
    }
  }));
  assert.equal(completed, 100);
  console.log('PASS 100 concurrent transaction/meeting lookup scenarios; ownership checks preserved, no missing rows or protocol errors');
  await db.query('DROP TABLE pg_temp."Meeting"');
  fixtureCreated = false;
  // Check the next real create against public foreign keys, not copied temp
  // tables (LIKE does not copy foreign-key constraints). Roll back all writes.
  await db.transaction(async client => {
    await client.query('SAVEPOINT meeting_create_check');
    try {
      const service = new MeetingsService({ query: async (sql, values) => (await client.query(sql, values)).rows }, { name: async () => 'Local test host' }, {}, {});
      const meeting = await service.create({ id: owner, guest: false, name: null }, { title: 'Local create regression', creationKey: randomUUID() });
      const saved = (await client.query('SELECT id FROM public."Meeting" WHERE id=$1', [meeting.id])).rows;
      const recap = (await client.query('SELECT enabled,automatic FROM public."MeetingAiRecap" WHERE "meetingId"=$1', [meeting.id])).rows;
      assert.equal(saved.length, 1);
      assert.deepEqual(recap, [{ enabled: true, automatic: true }]);
      assert.equal(meeting.recordingEnabled, false);
    } finally { await client.query('ROLLBACK TO SAVEPOINT meeting_create_check'); }
  });
  console.log('PASS fixture cleanup restores real meeting creation and automatic recap with public foreign keys');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  clearTimeout(deadline);
  try {
    // PGlite keeps one underlying session after a socket disconnect. Explicitly
    // remove only our fixture so it cannot shadow the application's real table.
    if (fixtureCreated) await db.query('DROP TABLE pg_temp."Meeting"');
    assert.equal((await db.query('SELECT relpersistence FROM pg_class WHERE oid=to_regclass($1)', ['"Meeting"']))[0].relpersistence, 'p');
  } finally { await db.onModuleDestroy(); }
});

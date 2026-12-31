// Run with the local API stopped: TEST_DATABASE_URL=postgres://... node test/recording-io-concurrency.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { RecordingDatabase } = require('../src/recordings/recording-database.service');
const { RecordingsService } = require('../src/recordings/recordings.service');
const { EgressStatus } = require('livekit-server-sdk');
const url = new URL(process.env.TEST_DATABASE_URL || 'about:blank');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
Object.assign(process.env, { DATABASE_URL: url.toString(), DATABASE_POOL_MAX: '1', NODE_ENV: 'development', DATABASE_SSL_CA: '', DATABASE_SSL_CA_FILE: '' });
const db = new RecordingDatabase();
const tables = ['Meeting', 'Recording', 'MeetingAiRecap', 'RecordingWebhook'];
const created = [];
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const headEntered = deferred(), headRelease = deferred(), metadataEntered = deferred(), metadataRelease = deferred();
const owner = 'recording-io-test', meeting = randomUUID(), id = randomUUID(), objectKey = `test/${id}.mp4`;
let headCalls = 0, metadataCalls = 0, pending;
const service = new RecordingsService(db, { inspect: async () => {
  headCalls++; headEntered.resolve(); await headRelease.promise; return { bytes: 1000, versionId: 'test-version' };
} }, { updateRoomMetadata: async () => {
  metadataCalls++; metadataEntered.resolve(); await metadataRelease.promise;
} });
const info = {
  egressId: `test-${id}`, roomName: meeting, status: EgressStatus.EGRESS_COMPLETE,
  fileResults: [{ filename: objectKey, size: 1000n, duration: 10000000000n }],
  request: { case: 'roomComposite', value: { fileOutputs: [{ filepath: objectKey }] } }, result: { case: undefined },
};
async function promptly(work) {
  let timer;
  try { return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Database read blocked by provider IO')), 2000); })]); }
  finally { clearTimeout(timer); }
}
async function main() {
  for (const table of tables) {
    assert.equal((await db.query('SELECT relpersistence FROM pg_class WHERE oid=to_regclass($1)', [`"${table}"`]))[0].relpersistence, 'p');
    await db.query(`CREATE TEMP TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`); created.push(table);
  }
  await db.query(`INSERT INTO "Meeting"(id,"ownerId",title,"roomName","startedAt") VALUES($1::uuid,$2,'IO test',$1::text,now())`, [meeting, owner]);
  await db.query(`INSERT INTO "Recording"(id,"meetingId","ownerId","objectKey","egressId",status) VALUES($1,$2,$3,$4,$5,'RECORDING')`, [id, meeting, owner, objectKey, info.egressId]);
  pending = service.applyEgress(info, 'test-completion');
  await promptly(headEntered.promise);
  assert.equal((await promptly(service.list(owner))).items[0].status, 'RECORDING');
  console.log('PASS recordings list stays responsive while storage verification waits');
  headRelease.resolve(); await promptly(metadataEntered.promise);
  const ready = (await promptly(service.list(owner))).items[0];
  assert.equal(ready.status, 'READY'); assert.equal(ready.sizeBytes, 1000); assert.equal(ready.durationSeconds, 10);
  console.log('PASS verified recording is committed and readable while LiveKit metadata waits');
  await promptly(service.applyEgress({ ...info, status: EgressStatus.EGRESS_ACTIVE }, 'test-late-event'));
  assert.equal((await promptly(service.list(owner))).items[0].status, 'READY');
  metadataRelease.resolve(); await pending;
  await service.applyEgress(info, 'test-completion');
  assert.equal(headCalls, 1); assert.equal(metadataCalls, 1);
  console.log('PASS duplicate and out-of-order events cannot regress a ready recording');
  await db.query(`UPDATE "Recording" SET status='PROCESSING' WHERE id=$1`, [id]);
  await assert.rejects(service.applyEgress({ ...info, fileResults: [{ ...info.fileResults[0], size: 2000n }] }, 'test-invalid-file'));
  assert.equal((await service.list(owner)).items[0].status, 'PROCESSING');
  assert.equal((await db.query('SELECT id FROM "RecordingWebhook" WHERE id=$1', ['test-invalid-file'])).length, 0);
  console.log('PASS unverified storage output cannot complete capture or consume its webhook');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  headRelease.resolve(); metadataRelease.resolve(); await pending?.catch(() => {});
  try { for (const table of created.reverse()) await db.query(`DROP TABLE pg_temp."${table}"`); }
  finally { await db.onModuleDestroy(); }
});

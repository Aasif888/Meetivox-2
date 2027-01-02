// Exercises the persisted host/attendee webinar flow against isolated PGlite.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { PGlite } = require(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');
const { WebinarEngagementService } = require('../src/webinars/webinar-engagement.service');
const { WebinarsService } = require('../src/webinars/webinars.service');
const { accessToken } = require('../src/webinars/webinar-core');

async function main() {
  const database = await PGlite.create();
  try {
    await database.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
    const migrations = path.join(__dirname, '../prisma/migrations');
    for (const name of fs.readdirSync(migrations).sort()) {
      const file = path.join(migrations, name, 'migration.sql');
      if (fs.existsSync(file)) await database.exec(fs.readFileSync(file, 'utf8'));
    }
    let inTransaction = false;
    const db = {
      configured: true,
      query: async (sql, values = []) => (await database.query(sql, values)).rows,
      transaction: async work => {
        await database.exec('BEGIN');
        inTransaction = true;
        try { const value = await work(database); await database.exec('COMMIT'); return value; }
        catch (error) { await database.exec('ROLLBACK'); throw error; }
        finally { inTransaction = false; }
      },
      findWebinarMeetingById: async id => (await database.query(`SELECT * FROM "Meeting" WHERE id=$1 AND "meetingType"='WEBINAR'`, [id])).rows[0],
    };
    process.env.WEBINAR_TOKEN_KEYS = JSON.stringify({ v1: 'test-only-webinar-signing-key-at-least-32-bytes-long' });
    process.env.WEBINARS_ENABLED = 'true';
    const meetingId = randomUUID(), webinarId = randomUUID(), creationKey = randomUUID();
    const now = new Date();
    await db.query(`INSERT INTO "Meeting" (id,"ownerId",title,"roomName","creationKey","meetingType") VALUES($1,'host-account','Team webinar',$3,$2,'WEBINAR')`, [meetingId, creationKey, `room-${meetingId}`]);
    await db.query(`INSERT INTO "Webinar" (id,"ownerId","meetingId","creationKey",slug,title,"hostName","scheduledAt",timezone,"startedAt") VALUES($1,'host-account',$2,$3,'webinar-test1234','Team webinar','Host Name',$4,'UTC',$4)`, [webinarId, meetingId, creationKey, new Date(now.getTime() - 120000)]);
    const people = [
      { id: randomUUID(), name: 'Alice Attendee', email: 'alice@example.test' },
      { id: randomUUID(), name: 'Ben Participant', email: 'ben@example.test' },
    ];
    for (const person of people) {
      await db.query(`INSERT INTO "WebinarRegistration" (id,"webinarId",email,"emailNormalized","displayName",status,"emailVerifiedAt") VALUES($1,$2,$3,$3,$4,'REGISTERED',now())`, [person.id, webinarId, person.email, person.name]);
      await db.query(`INSERT INTO "WebinarPresence" (id,"webinarId","registrationId",state,"reservedUntil","activeAt") VALUES($1,$2,$3,'ACTIVE',now()+interval '1 hour',now())`, [randomUUID(), webinarId, person.id]);
      person.token = accessToken({ id: webinarId }, { id: person.id, tokenVersion: 1 });
    }
    let notifications = 0, failNotification = false;
    const service = new WebinarEngagementService(db, { engagementChanged: async room => {
      assert.equal(inTransaction, false, 'notification must happen after the database commit');
      assert.equal(room, `room-${meetingId}`);
      notifications++;
      if (failNotification) throw new Error('Simulated LiveKit outage');
    } });
    const host = { owner: 'host-account' };
    const alice = { token: people[0].token }, ben = { token: people[1].token };
    const action = (id, body) => ({ action: 'chat', id, text: body });
    const webinarService = new WebinarsService(db, { available: async () => true, queue: async () => {} }, {}, {});
    await assert.rejects(webinarService.register('webinar-test1234', { email: 'no-name@example.test', displayName: ' ' }, 'test-ip'), /Check the text fields/);
    const unnamedId = randomUUID();
    await db.query(`INSERT INTO "WebinarRegistration" (id,"webinarId",email,"emailNormalized","displayName",status,"emailVerifiedAt") VALUES($1,$2,'legacy@example.test','legacy@example.test','','REGISTERED',now())`, [unnamedId, webinarId]);
    await webinarService.register('webinar-test1234', { email: 'legacy@example.test', displayName: 'Legacy Attendee' }, 'test-ip');
    await webinarService.register('webinar-test1234', { email: 'legacy@example.test', displayName: 'Someone Else' }, 'test-ip');
    assert.equal((await db.query(`SELECT "displayName" FROM "WebinarRegistration" WHERE id=$1`, [unnamedId]))[0].displayName, '', 'an unauthenticated resend cannot change an existing registration identity');
    await webinarService.register('webinar-test1234', { email: people[0].email, displayName: 'Someone Else' }, 'test-ip');
    assert.equal((await db.query(`SELECT "displayName" FROM "WebinarRegistration" WHERE id=$1`, [people[0].id]))[0].displayName, people[0].name);

    const chatId = randomUUID();
    await service.request('webinar-test1234', alice, action(chatId, 'Hello from Alice'));
    assert.equal(notifications, 1, 'attendees notify all viewers through the server');
    const benChat = (await service.request('webinar-test1234', ben)).messages.find(m => m.id === chatId);
    assert.equal(benChat.name, 'Alice Attendee');
    assert.equal(benChat.body, 'Hello from Alice');
    assert.equal(notifications, 1, 'reads do not send notifications');
    await service.request('webinar-test1234', alice, action(chatId, 'Hello from Alice'));
    assert.equal((await service.request(webinarId, host)).messages.filter(m => m.id === chatId).length, 1, 'lost-response retry does not duplicate a message');

    const questionId = randomUUID();
    await service.request('webinar-test1234', alice, { action: 'question', id: questionId, text: 'Can you share the slides?' });
    await service.request('webinar-test1234', ben, { action: 'upvote', id: questionId, value: true });
    const question = (await service.request('webinar-test1234', alice)).messages.find(m => m.id === questionId);
    assert.equal(question.name, 'Alice Attendee');
    assert.equal(question.votes, 1);
    assert.equal(question.voted, false);
    assert.equal((await service.request('webinar-test1234', ben)).messages.find(m => m.id === questionId).voted, true);

    const pollId = randomUUID();
    await assert.rejects(service.request('webinar-test1234', alice, { action: 'poll-create', id: randomUUID(), text: 'Host only', options: ['Yes', 'No'] }), /Only the host can do this/);
    await service.request(webinarId, host, { action: 'poll-create', id: pollId, text: 'Which topic next?', options: ['Audio', 'Video'] });
    assert.equal((await service.request('webinar-test1234', alice)).polls[0].counts, null, 'attendee results stay private before sharing');
    await service.request('webinar-test1234', alice, { action: 'vote', id: pollId, choice: 0 });
    await service.request('webinar-test1234', ben, { action: 'vote', id: pollId, choice: 1 });
    await service.request('webinar-test1234', alice, { action: 'vote', id: pollId, choice: 1 });
    assert.equal((await service.request('webinar-test1234', alice)).polls[0].choice, 0, 'retry cannot change or duplicate a vote');
    await service.request(webinarId, host, { action: 'poll-results', id: pollId, value: true });
    assert.deepEqual((await service.request('webinar-test1234', alice)).polls[0].counts, [1, 1]);
    assert.deepEqual((await service.request('webinar-test1234', ben)).polls[0].counts, [1, 1]);
    assert.equal((await service.request(webinarId, host)).polls[0].counts[0], 1);

    await service.request(webinarId, host, { action: 'answer', id: questionId, value: true });
    assert.equal((await service.request('webinar-test1234', ben)).messages.find(m => m.id === questionId).answered, true);
    await service.request(webinarId, host, { action: 'chat-setting', value: false });
    await assert.rejects(service.request('webinar-test1234', ben, action(randomUUID(), 'This is paused')), /paused attendee chat/);
    await assert.rejects(service.request('webinar-test1234', { token: 'invalid-token' }), /invalid|expired/i);
    const beforeFailure = notifications;
    await assert.rejects(service.request('webinar-test1234', ben, { action: 'answer', id: questionId, value: false }), /Only the host/);
    assert.equal(notifications, beforeFailure, 'denied writes never broadcast');
    await service.request(webinarId, host, { action: 'poll-close', id: pollId });
    await assert.rejects(service.request('webinar-test1234', ben, { action: 'vote', id: pollId, choice: 1 }), /closed/);
    failNotification = true;
    const outageMessage = randomUUID();
    await service.request(webinarId, host, action(outageMessage, 'Saved during a notification outage'));
    assert.equal((await service.request('webinar-test1234', ben)).messages.find(m => m.id === outageMessage).name, 'Host Name');
    failNotification = false;
    await db.query(`UPDATE "WebinarPresence" SET state='LEFT' WHERE "registrationId"=$1`, [people[1].id]);
    await assert.rejects(service.request('webinar-test1234', ben), /Join the webinar/);
    await db.query(`UPDATE "WebinarRegistration" SET "tokenVersion"=2 WHERE id=$1`, [people[0].id]);
    await assert.rejects(service.request('webinar-test1234', alice), /revoked/);
    await db.query(`UPDATE "Webinar" SET "endedAt"=now() WHERE id=$1`, [webinarId]);
    await assert.rejects(service.request(webinarId, host, action(randomUUID(), 'Too late')), /not open/);
    console.log('PASS two named attendees receive shared chat, Q&A status/votes and poll results; host controls and attendee restrictions hold');
  } finally {
    await database.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

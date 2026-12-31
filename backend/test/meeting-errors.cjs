const assert = require('node:assert/strict');
const path = require('node:path');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { ServiceUnavailableException } = require('@nestjs/common');
const { meetingFailureDetails, MeetingErrorFilter } = require('../src/meetings/meeting-error.filter');

const privateData = 'private-token-and-meeting-content';
const cause = Object.assign(new Error(privateData), { code: '23505', detail: privateData, query: privateData });
const wrapped = new ServiceUnavailableException(privateData, { cause });
assert.deepEqual(meetingFailureDetails(wrapped), { status: 503, providerStatus: 503, code: '23505' });
assert.deepEqual(meetingFailureDetails({ status: 429, message: privateData, code: privateData }), { status: 503, providerStatus: 429 });
assert.equal(meetingFailureDetails({ cause: { code: 'ECONNRESET' } }).code, 'ECONNRESET');
const cyclic = {}; cyclic.cause = cyclic;
assert.deepEqual(meetingFailureDetails(cyclic), { status: 503 });

let logged, responseBody, responseStatus;
const filter = new MeetingErrorFilter();
filter.logger = { error: value => { logged = value; } };
const response = {
  setHeader: () => response,
  status: value => { responseStatus = value; return response; },
  json: value => { responseBody = value; },
};
filter.catch(wrapped, { switchToHttp: () => ({ getResponse: () => response }) });
assert.equal(responseStatus, 503);
assert.ok(logged.includes('23505'));
assert.ok(!logged.includes(privateData));
assert.ok(!JSON.stringify(responseBody).includes(privateData));
console.log('PASS meeting failures retain diagnostic codes without exposing private error details');

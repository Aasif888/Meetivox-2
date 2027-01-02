const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const file = path.join(__dirname, '../src/components/webinars/webinar-lobby-state.ts');
const scope = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, scope);
const { webinarLobbyState: state } = scope.exports;
const start = Date.parse('2027-01-01T12:00:00Z');
const event = { status: 'SCHEDULED', scheduledAt: new Date(start).toISOString(), endedAt: null, recapPublished: false };
assert.equal(state(event, start - 30 * 60000 - 1, true).canJoin, false);
assert.equal(state(event, start - 30 * 60000, true).canJoin, true);
assert.equal(state(event, start, true).canJoin, true);
console.log('PASS host setup opens exactly 30 minutes before the event');
assert.equal(state({ ...event, status: 'LIVE' }, start - 1, false).canJoin, false);
assert.equal(state({ ...event, status: 'LIVE' }, start, false).canJoin, true);
assert.equal(state(event, start, false).canJoin, false);
assert.equal(state({ ...event, status: 'MISSED' }, start, false).title, 'Waiting for your host');
assert.equal(state({ ...event, status: 'LIVE' }, start, false, false).canJoin, false);
console.log('PASS viewers need their private access link, a live event and the scheduled opening time');
for (const status of ['ENDED', 'CANCELLED']) for (const host of [true, false]) {
  assert.equal(state({ ...event, status }, start, host).canJoin, false);
}
assert.equal(state({ ...event, status: 'LIVE', endedAt: new Date(start).toISOString() }, start, true).canJoin, false);
assert.match(state({ ...event, status: 'ENDED', recapPublished: true }, start, false).message, /replay/);
console.log('PASS ended and cancelled events cannot be joined; published replays remain discoverable');

// Exercise the real room initialization with a fake LiveKit connection. No devices or network are opened.
async function checkMedia({ host, audio = false, video = false, cancel = false, failCamera = false }) {
  const effects = [], calls = [], states = [], rooms = [];
  let connect;
  class FakeRoom {
    constructor(options) { this.options = options; this.metadata = '{}'; this.canPlaybackAudio = true; rooms.push(this); }
    localParticipant = {
      setMicrophoneEnabled: async value => { calls.push(['microphone', value]); },
      setCameraEnabled: async value => { calls.push(['camera', value]); if (failCamera) throw Error('Device unavailable'); },
    };
    on() { return this; }
    connect() { return new Promise(resolve => { connect = resolve; }); }
    disconnect() { calls.push(['disconnect']); return Promise.resolve(); }
    removeAllListeners() {}
  }
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/webinars/BroadcastRoom.tsx'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const context = { exports: {}, require(name) {
    if (name === 'react') return { useRef: current => ({ current }), useState: initial => [initial, value => states.push(value)], useEffect: effect => effects.push(effect) };
    if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null };
    if (name === 'livekit-client') return { Room: FakeRoom, ConnectionState: { Connecting: 'connecting', Connected: 'connected' }, RoomEvent: {}, DisconnectReason: {}, Track: { Source: {} } };
    if (name.includes('participant-display')) return { participantDisplay: value => ({ name: value || 'Host', initials: 'H', secondary: null }) };
    if (name.includes('LocalRecording')) return { useLocalRecording: () => ({ active: false, notices: [] }) };
    return {};
  } };
  vm.runInNewContext(code, context);
  const preferences = { microphoneId: 'test-mic', cameraId: 'test-camera', speakerId: 'test-speaker', echoCancellation: true, noiseSuppression: false, quality: '360', facing: 'environment' };
  context.exports.BroadcastRoom({ webinar: event, initialTicket: { token: 'test-only', serverUrl: 'test-only' }, host, initialMedia: { preferences, audioEnabled: audio, videoEnabled: video }, onLeave() {} });
  const cleanup = effects[0]();
  if (cancel) cleanup();
  connect();
  await new Promise(resolve => setImmediate(resolve));
  if (!cancel) cleanup();
  return { calls, states, room: rooms[0] };
}
(async () => {
  let result = await checkMedia({ host: true, audio: true });
  assert.deepEqual(result.calls.filter(call => call[0] !== 'disconnect'), [['microphone', true]]);
  assert.equal(result.room.options.audioCaptureDefaults.deviceId, 'test-mic');
  assert.equal(result.room.options.audioCaptureDefaults.noiseSuppression, false);
  assert.equal(result.room.options.videoCaptureDefaults.deviceId, 'test-camera');
  assert.equal(result.room.options.videoCaptureDefaults.resolution.height, 360);
  assert.equal(result.room.options.audioOutput.deviceId, 'test-speaker');
  for (const settings of [{ host: true }, { host: false, audio: true, video: true }, { host: true, audio: true, video: true, cancel: true }]) {
    result = await checkMedia(settings);
    assert.equal(result.calls.filter(call => call[0] !== 'disconnect').length, 0);
  }
  console.log('PASS only enabled host devices publish; viewers, devices-off and cancelled connections never open devices; preferences reach LiveKit');
  result = await checkMedia({ host: true, audio: true, video: true, failCamera: true });
  assert.ok(result.states.some(value => typeof value === 'string' && value.includes('device could not be enabled')));
  assert.ok(result.calls.some(call => call[0] === 'microphone'));
  console.log('PASS a failed camera produces a useful warning without discarding the connected microphone');
})().catch(error => { console.error(error); process.exitCode = 1; });

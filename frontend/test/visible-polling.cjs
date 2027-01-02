const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const timers = new Map(); let tick = 0;
const document = Object.assign(new EventTarget(), { hidden: false });
const window = new EventTarget();
const scope = { exports: {}, document, window, AbortController,
  setTimeout: (fn, delay) => { timers.set(++tick, { fn, delay }); return tick; },
  clearTimeout: id => timers.delete(id),
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/visible-polling.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, scope);
const { startVisiblePolling } = scope.exports;
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const runTimer = async () => { const [id, timer] = timers.entries().next().value; timers.delete(id); await timer.fn(); };

async function main() {
  let requests = 0, result = [], received = [], signal;
  const stop = startVisiblePolling(async nextSignal => { signal = nextSignal; requests++; received = result; return 10000; }, ['meetivox:sharing-updated']);
  await flush();
  assert.equal(requests, 1); assert.equal(received.length, 0);
  assert.equal([...timers.values()][0].delay, 10000);
  result = [{ id: 'shared-recap', status: 'PROCESSING' }];
  await runTimer(); assert.equal(received[0].status, 'PROCESSING');
  result = [{ id: 'shared-recap', status: 'READY' }];
  await runTimer(); assert.equal(received[0].status, 'READY');
  result = []; await runTimer(); assert.equal(received.length, 0);
  console.log('PASS empty → shared → ready → revoked without a page reload');

  document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); await flush();
  assert.equal(timers.size, 0);
  const before = requests; window.dispatchEvent(new Event('focus')); await flush(); assert.equal(requests, before);
  document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); await flush(); assert.equal(requests, before + 1);
  for (const event of ['online', 'focus', 'meetivox:sharing-updated']) { window.dispatchEvent(new Event(event)); await flush(); }
  assert.equal(requests, before + 4);
  stop(); assert.ok(signal.aborted); assert.equal(timers.size, 0);
  window.dispatchEvent(new Event('focus')); await flush(); assert.equal(requests, before + 4);
  console.log('PASS hidden tabs pause, visibility/focus/reconnection refresh and cleanup aborts');

  let release, inflight = 0;
  const stopBusy = startVisiblePolling(async () => { inflight++; await new Promise(resolve => { release = resolve; }); return 10000; });
  for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('online'));
  assert.equal(inflight, 1);
  release(); await flush(); assert.equal(timers.size, 1);
  stopBusy();
  const stopError = startVisiblePolling(async () => { throw new Error('network failure'); });
  await flush(); assert.equal([...timers.values()][0].delay, 30000); stopError();
  console.log('PASS concurrent wake events do not overlap and errors cannot stall refresh');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

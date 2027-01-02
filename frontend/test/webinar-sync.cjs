const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
const timers = new Map(); let clock = 0, sequence = 0;
const scope = { exports: {}, AbortController, Date: { now: () => clock },
  setTimeout: (fn, delay) => { timers.set(++sequence, { fn, delay }); return sequence; },
  clearTimeout: id => timers.delete(id),
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/components/webinars/webinar-sync.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, scope);
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const runTimer = async () => { const [id, timer] = timers.entries().next().value; timers.delete(id); clock += timer.delay; await timer.fn(); await flush(); };
async function main() {
  let calls = 0, release, signal;
  const sync = scope.exports.startWebinarSync(async nextSignal => { calls++; signal = nextSignal; if (calls === 1) await new Promise(r => { release = r; }); });
  for (let i = 0; i < 100; i++) sync.wake();
  assert.equal(calls, 1); assert.equal(timers.size, 0);
  release(); await flush(); assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].delay, 1000);
  await runTimer(); assert.equal(calls, 2);
  assert.equal([...timers.values()][0].delay, 15000);
  for (let i = 0; i < 100; i++) sync.wake();
  assert.equal(timers.size, 1); await runTimer(); assert.equal(calls, 3);
  await runTimer(); assert.equal(calls, 4, 'missed notification recovered by fallback');
  sync.stop(); assert.ok(signal.aborted); assert.equal(timers.size, 0);
  sync.wake(); assert.equal(timers.size, 0);
  let failedCalls = 0;
  const failure = scope.exports.startWebinarSync(async () => { failedCalls++; throw Error('offline'); });
  await flush(); await runTimer(); assert.equal(failedCalls, 2); failure.stop();
  const unmounted = scope.exports.startWebinarSync(async () => { await new Promise(r => { release = r; }); });
  unmounted.stop(); release(); await flush(); assert.equal(timers.size, 0, 'in-flight request cannot restart after cleanup');
  console.log('PASS burst coalescing, one read in flight, rate limit, fallback, offline recovery and unmount cancellation');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

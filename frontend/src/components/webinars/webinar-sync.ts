// Coalesce room notifications, keep a single read in flight and recover missed
// packets without allowing a busy webinar to flood the authenticated API.
export function startWebinarSync(task: (signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false, pending = false, lastStarted = -Infinity;
  const delay = () => Math.max(0, 1000 - (Date.now() - lastStarted));
  function schedule(ms: number) {
    clearTimeout(timer);
    if (!controller.signal.aborted) timer = setTimeout(run, ms);
  }
  async function run() {
    if (controller.signal.aborted) return;
    if (running) { pending = true; return; }
    running = true; pending = false; lastStarted = Date.now();
    try { await task(controller.signal); }
    catch { /* The UI reports errors; transport failure must not stop refresh. */ }
    finally { running = false; schedule(pending ? delay() : 15000); }
  }
  const wake = () => { if (controller.signal.aborted) return; pending = true; if (!running) schedule(delay()); };
  void run();
  return { wake, stop: () => { controller.abort(); clearTimeout(timer); } };
}

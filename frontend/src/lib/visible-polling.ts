// Keep dashboard lists fresh even when empty. One request at a time, paused in
// background tabs, with immediate refresh after returning or reconnecting.
export function startVisiblePolling(task: (signal: AbortSignal) => Promise<number | null>, events: string[] = []) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  async function refresh() {
    clearTimeout(timer);
    if (controller.signal.aborted || document.hidden || running) return;
    running = true;
    let delay: number | null = 30000;
    try { delay = await task(controller.signal); }
    catch { /* Unexpected transport errors must not permanently stop refresh. */ }
    finally {
      running = false;
      if (!controller.signal.aborted && !document.hidden && delay !== null) timer = setTimeout(refresh, delay);
    }
  }
  const wake = () => { void refresh(); };
  document.addEventListener('visibilitychange', wake);
  for (const event of ['focus', 'online', ...events]) window.addEventListener(event, wake);
  void refresh();
  return () => {
    controller.abort(); clearTimeout(timer);
    document.removeEventListener('visibilitychange', wake);
    for (const event of ['focus', 'online', ...events]) window.removeEventListener(event, wake);
  };
}

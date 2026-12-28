let dedicatedWorker = false;

// Only the worker entrypoint selects this mode, never a shared deployment env.
export function enableDedicatedWorker(): void {
  dedicatedWorker = true;
}

export function backgroundTimer(task: () => Promise<void>, intervalMs: number): ReturnType<typeof setInterval> | undefined {
  if (process.env.MEETIVOX_BACKGROUND_JOBS === 'false') return undefined;
  // A Vercel HTTP function must not own work after its request completes.
  if (process.env.VERCEL === '1' && !dedicatedWorker) return undefined;
  const timer = setInterval(() => {
    void task().catch(() => {
      console.error('Background task failed. Pending jobs will be checked again.');
    });
  }, intervalMs);
  // Workers need their timers to keep running while no requests are active.
  if (!dedicatedWorker) timer.unref();
  return timer;
}

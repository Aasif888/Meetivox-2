export function SummaryShell({ meetingId }: { meetingId: string }) {
  return (
    <section className="card">
      <p className="break-all text-sm text-slate-500">Page identifier: {meetingId}</p>
      <h2 className="mt-4 text-xl font-semibold">No summary has been generated</h2>
      <p className="mt-3 max-w-2xl leading-7 text-slate-600">A future Gemini integration will produce one shared report with key points, decisions and action items. This page contains no AI-generated meeting content.</p>
      <button className="button mt-5" disabled>Generate summary — coming later</button>
    </section>
  );
}

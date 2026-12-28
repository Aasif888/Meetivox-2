'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { meetingRequest } from '@/lib/meeting-api';
import { AiRecapDisclosure } from '@/components/dashboard/AiRecapPanel';
import { recordingRequest } from '@/lib/recordings-api';
type Capture = { id: string; status: string; error?: string; canStop?: boolean; canRetry?: boolean };
export function useRecordingControl(meetingId: string, enabled = true, allowedAtCreation = true) {
  const [recording, setRecording] = useState<Capture | null>(null); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(''); const [statusError, setStatusError] = useState(''); const [busy, setBusy] = useState(false); const locked = useRef(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    try { const result = await meetingRequest<{ recording: Capture | null }>(`/${meetingId}/recording`, undefined, signal); if (!signal?.aborted) { setRecording(result.recording); setStatusError(''); } }
    catch { if (!signal?.aborted) setStatusError('Recording status could not be checked.'); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [meetingId]);
  useEffect(() => { if (!enabled) return; const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(); let pending = false;
    const poll = async () => { if (document.hidden || pending) return; pending = true; await load(controller.signal); pending = false; };
    const timer = setInterval(poll, 5000); document.addEventListener('visibilitychange', poll);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [enabled, load]);
  async function change() {
    if (locked.current) return;
    const starting = !recording || recording.canRetry;
    if (starting && !window.confirm('Start recording all participants’ published video and audio? Everyone will see a recording notice. Make sure participants agree before continuing.')) return;
    locked.current = true; setBusy(true); setError('');
    try {
      if (starting) await meetingRequest(`/${meetingId}/record/notice`, { enable: true });
      await recordingRequest(starting ? `/meetings/${meetingId}/start` : `/${recording!.id}/stop`, undefined, 'POST', AbortSignal.timeout(45000));
      await load();
    } catch (cause) { setError(cause instanceof Error && cause.name !== 'TimeoutError' ? cause.message : 'The request is taking longer than expected. Checking recording status…'); await load(); }
    finally { setBusy(false); locked.current = false; }
  }
  const active = recording && ['STARTING', 'RECORDING'].includes(recording.status);
  return { meetingId, recording, loading, error, statusError, busy, active, change, load, allowedAtCreation };
}
export function RecordingActions({ control }: { control: ReturnType<typeof useRecordingControl> }) {
  const { recording, loading, error, statusError, busy, change, load, allowedAtCreation } = control;
  return <div className="recording-controls"><span role="status">{loading ? 'Checking recording…' : recording ? `Recording: ${recording.status.toLowerCase()}` : 'Recording is off'}</span>
    {!loading && (!recording || recording.canStop || recording.canRetry) && <button className="recording-action" disabled={busy || !!statusError} onClick={change}>{busy ? 'Updating…' : recording?.canRetry ? 'Retry recording' : recording?.canStop ? 'Stop recording' : allowedAtCreation ? 'Start recording' : 'Enable and start recording'}</button>}
    {recording?.status === 'PROCESSING' && !recording.error && <span>The recording is being saved. It will appear in AI Recap when ready.</span>}
    {recording?.status === 'READY' && <a href="/recaps">Open recording in AI Recap</a>}
    {recording?.error && <span role="alert">{recording.error}</span>}
    {error && <span role="alert">{error}</span>}
    {statusError && <span role="alert">{statusError}</span>}
    {(statusError || error || recording?.error) && <button disabled={busy} onClick={() => load()}>Check recording status</button>}
    <AiRecapDisclosure meetingId={control.meetingId}/>
  </div>;
}

export function RecordingControl({ meetingId }: { meetingId: string }) { return <RecordingActions control={useRecordingControl(meetingId)} />; }

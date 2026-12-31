'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MeetingRequestError, meetingRequest } from '@/lib/meeting-api';
import { recordingRequest } from '@/lib/recordings-api';

type Capture = { id: string; status: string; error?: string; canStop?: boolean; canRetry?: boolean };
export function useRecordingControl(meetingId: string, enabled = true) {
  const [recording, setRecording] = useState<Capture | null>(null);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [statusError, setStatusError] = useState(''), [audioError, setAudioError] = useState('');
  const locked = useRef(false), startKey = useRef<string | null>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await meetingRequest<{ recording: Capture | null }>(`/${meetingId}/recording`, undefined, signal);
      if (!signal?.aborted) { setRecording(result.recording); setStatusError(''); }
    } catch { if (!signal?.aborted) setStatusError('Video recording status could not be checked.'); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [meetingId]);
  const audioPending = useRef(false);
  const checkAudio = useCallback(async (signal?: AbortSignal) => {
    if (audioPending.current) return;
    audioPending.current = true;
    try {
      const result = await meetingRequest<{ status: string; error: string | null }>(`/${meetingId}/connected`, {}, signal);
      if (!signal?.aborted) {
        setAudioStatus(result.status);
        setAudioError(result.error || (result.status === 'FAILED' ? 'AI notes could not start. Please check their status.' : ['READY','DELETED','DELETING'].includes(result.status) ? 'Audio capture has finished for this meeting. Check AI Recap for the saved meeting notes.' : ''));
      }
    } catch (cause) {
      if (!signal?.aborted) setAudioError(cause instanceof MeetingRequestError
        ? `AI notes: ${cause.message}`
        : 'AI notes could not connect. Your call is still connected.');
    }
    finally { audioPending.current = false; }
  }, [meetingId]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(); let pending = false;
    const poll = async () => { if (document.hidden || pending) return; pending = true; await load(controller.signal); pending = false; };
    void load(controller.signal);
    // React's development effect replay can abort the first request before it
    // starts. Start after cleanup so that replay does not defer audio by 30s.
    queueMicrotask(() => { if (!controller.signal.aborted) void checkAudio(controller.signal); });
    const videoTimer = setInterval(poll, 5000);
    const audioTimer = setInterval(() => { void checkAudio(controller.signal); }, 30000);
    document.addEventListener('visibilitychange', poll);
    return () => { controller.abort(); clearInterval(videoTimer); clearInterval(audioTimer); document.removeEventListener('visibilitychange', poll); };
  }, [enabled, load, checkAudio]);
  async function change() {
    if (locked.current || loading || statusError) return;
    const starting = !recording || !['STARTING','RECORDING','PROCESSING'].includes(recording.status);
    if (!starting && !recording?.canStop) return;
    locked.current = true; setBusy(true); setError('');
    try {
      if (starting) {
        startKey.current ??= crypto.randomUUID();
        await meetingRequest(`/${meetingId}/record/notice`, { enable: true });
        await recordingRequest(`/meetings/${meetingId}/start`, undefined, 'POST', AbortSignal.timeout(45000), { requestKey: startKey.current });
        startKey.current = null;
      } else await recordingRequest(`/${recording!.id}/stop`, undefined, 'POST', AbortSignal.timeout(45000));
      await load();
    } catch (cause) { setError(cause instanceof Error && cause.name !== 'TimeoutError' ? cause.message : 'Checking video recording status…'); await load(); }
    finally { setBusy(false); locked.current = false; }
  }
  const active = recording?.status === 'RECORDING';
  const pending = !!recording && ['STARTING','PROCESSING'].includes(recording.status);
  return { recording, loading, error, statusError, audioError, audioStatus, busy, active, pending, change, load, checkAudio };
}

export function RecordingButton({ control }: { control: ReturnType<typeof useRecordingControl> }) {
  const label = control.loading ? 'Checking video…' : control.busy ? 'Updating video…' : control.recording?.status === 'STARTING' ? 'Starting video…' : control.recording?.status === 'PROCESSING' ? 'Saving video…' : control.active ? 'Stop recording' : 'Record video';
  return <button className="room-record-control" data-recording={control.active} aria-pressed={control.active} aria-label={label}
    title="Video recording is optional. Transcript and summary are automatic."
    disabled={control.loading || control.busy || control.pending || !!control.statusError}
    onClick={() => void control.change()}><span className="record-dot" />{label}</button>;
}

'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from './Dialog';
import { recordingRequest, type Recording } from '@/lib/recordings-api';
import { speakerLabel, transcriptExport, transcriptTime, type Transcript } from '@/lib/transcript';
import './transcript.css';

export function TranscriptDialog({ recording, onClose, onPlay }: { recording: Recording; onClose: () => void; onPlay: (seconds: number) => void }) {
  const [data, setData] = useState<Transcript | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [attempt, setAttempt] = useState(0);
  const [requestError, setRequestError] = useState('');
  const [language, setLanguage] = useState('multi'); const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState(''); const [speaker, setSpeaker] = useState('all'); const [page, setPage] = useState(0);
  const mutation = useRef(false); const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined; let loading = false;
    async function load() {
      if (loading || controller.signal.aborted || mutation.current) return;
      loading = true;
      try {
        const result = await recordingRequest<Transcript>(`/${recording.id}/transcript`, undefined, 'GET', AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]));
        if (controller.signal.aborted || mutation.current) return;
        setData(result); setError('');
        if (['QUEUED', 'PROCESSING'].includes(result.status) || result.status === 'FAILED' && result.attempts < 5 && result.retryAt && Date.parse(result.retryAt) > Date.now()) timer = setTimeout(() => { if (!document.hidden) void load(); }, 5000);
      } catch (cause) { if (!controller.signal.aborted) { setData(null); setError(cause instanceof Error ? cause.message : 'Transcript could not be loaded.'); } }
      finally { loading = false; }
    }
    const visible = () => { if (!document.hidden) { clearTimeout(timer); void load(); } };
    void load(); document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [recording.id, attempt]);
  async function generate() {
    if (mutation.current || !consent || !data?.canGenerate) return;
    mutation.current = true; setBusy(true); setError(''); setRequestError('');
    try {
      const result = await recordingRequest<Transcript>(`/${recording.id}/transcript`, undefined, 'POST', AbortSignal.timeout(45000), { language, consent: true });
      if (mounted.current) { setData(result); setConsent(false); }
    } catch (cause) { if (mounted.current) setRequestError(cause instanceof Error ? cause.message : 'Transcription could not be requested.'); }
    finally { mutation.current = false; if (mounted.current) { setBusy(false); setAttempt(value => value + 1); } }
  }
  const filtered = useMemo(() => (data?.segments || []).filter(segment => (speaker === 'all' || String(segment.speaker) === speaker) && segment.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [data, query, speaker]);
  const speakers = useMemo(() => [...new Set((data?.segments || []).map(segment => segment.speaker))], [data]);
  function download(format: 'txt' | 'srt') {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([transcriptExport(data, recording.title, format)], { type: format === 'srt' ? 'application/x-subrip;charset=utf-8' : 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `meetivox-transcript-${recording.id}.${format}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const labels = { NOT_STARTED: 'Not generated', QUEUED: 'Waiting to transcribe', PROCESSING: 'Transcribing audio', READY: 'Transcript ready', FAILED: 'Transcription needs attention' };
  return <Dialog title="Meeting transcript" onClose={onClose} className="transcript-dialog">
    <p className="transcript-title">{recording.title}</p>
    <p className="ws-help">AI-generated text can contain mistakes. Speaker numbers identify detected voices, not verified participant names.</p>
    {error && <div className="transcript-notice" role="alert"><p>{error}</p><button className="ws-button secondary" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Check status</button></div>}
    {requestError && <p className="transcript-notice" role="alert">{requestError}</p>}
    {!data && !error && <p role="status">Loading transcript…</p>}
    {data && <>
      <p className="transcript-status" role="status">{data.status === 'QUEUED' && data.retryAt ? `Retrying transcription after ${new Date(data.retryAt).toLocaleTimeString()}` : labels[data.status]}{data.completedAt && ` · ${new Date(data.completedAt).toLocaleString()}`}</p>
      {data.error && <p className="transcript-notice" role="alert">{data.error}</p>}
      {recording.partialCapture && <p className="transcript-notice">This is a partial recording. The transcript covers only captured audio.</p>}
      {['QUEUED', 'PROCESSING'].includes(data.status) && <p>You can close this window. Processing continues on the server; this view checks for the result while open.</p>}
      {!data.configured && data.status !== 'READY' && <p>Transcription is not configured. Ask the workspace owner to check the Deepgram setup.</p>}
      {recording.owner && ['NOT_STARTED', 'FAILED'].includes(data.status) && <div className="transcript-setup">
        <label>Spoken language<select value={language} disabled={busy} onChange={event => setLanguage(event.target.value)}><option value="multi">Automatic / multilingual (including Hindi + English)</option><option value="en">English</option><option value="hi">Hindi</option></select></label>
        <label className="transcript-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /><span>I have permission to send this recording to Deepgram for transcription. Provider usage charges may apply.</span></label>
        <p className="ws-help">The transcript follows recording sharing settings. Model-training opt-out is requested. Up to 4 hours / 1 GB per recording.</p>
        {data.status === 'FAILED' && data.retryAt && Date.parse(data.retryAt) > Date.now() && <p className="ws-help">Retry becomes available after {new Date(data.retryAt).toLocaleTimeString()}.</p>}
        {data.attempts >= 5 && <p>Retry limit reached. Ask the workspace owner to investigate.</p>}
        <button className="ws-button" disabled={busy || !consent || !data.canGenerate} onClick={() => void generate()}>{busy ? 'Requesting…' : data.status === 'FAILED' ? 'Retry transcription' : 'Generate transcript'}</button>
      </div>}
      {!recording.owner && data.status === 'NOT_STARTED' && <p>The host has not requested a transcript yet.</p>}
      {data.status === 'READY' && <>
        {!data.text ? <p>No speech was detected in this recording.</p> : <>
          <div className="transcript-toolbar"><label>Search transcript<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="Find a word or phrase" /></label><label>Voice<select value={speaker} onChange={event => { setSpeaker(event.target.value); setPage(0); }}><option value="all">All speakers</option>{speakers.map(value => <option key={String(value)} value={String(value)}>{speakerLabel(value)}</option>)}</select></label></div>
          <p className="ws-help" role="status">{filtered.length} passage{filtered.length === 1 ? '' : 's'}{query && ' matching your search'}</p>
          <ol className="transcript-segments">{filtered.slice(page * 50, (page + 1) * 50).map((segment, index) => <li key={`${page}-${index}`}><div className="transcript-segment-meta"><button className="ws-text-link" aria-label={`Play recording at ${transcriptTime(segment.start)}`} onClick={() => onPlay(segment.start)}>{transcriptTime(segment.start)}</button><strong>{speakerLabel(segment.speaker)}</strong>{segment.confidence !== null && segment.confidence < .8 && <span>Check wording</span>}</div><p>{segment.text}</p></li>)}</ol>
          {filtered.length > 50 && <div className="transcript-actions"><button className="ws-button secondary" disabled={!page} onClick={() => setPage(value => value - 1)}>Previous passages</button><span>Page {page + 1} of {Math.ceil(filtered.length / 50)}</span><button className="ws-button secondary" disabled={(page + 1) * 50 >= filtered.length} onClick={() => setPage(value => value + 1)}>Next passages</button></div>}
          {data.canDownload ? <div className="transcript-actions"><button className="ws-button secondary" onClick={() => download('txt')}>Download TXT</button><button className="ws-button secondary" onClick={() => download('srt')}>Download subtitles (SRT)</button></div> : <p className="ws-help">The host has disabled downloads.</p>}
        </>}
      </>}
    </>}
  </Dialog>;
}

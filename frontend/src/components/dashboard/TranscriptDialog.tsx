'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, CircleAlert, Clock3, Copy, Download, Info, MoreHorizontal, UserRound, UsersRound, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { recordingRequest, type Recording } from '@/lib/recordings-api';
import { speakerLabel, transcriptExport, transcriptTime, type Transcript } from '@/lib/transcript';
import './transcript.css';

export function TranscriptDialog({ recording, onClose, onPlay }: { recording: Recording; onClose: () => void; onPlay?: (seconds: number) => void }) {
  const [data, setData] = useState<Transcript | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [attempt, setAttempt] = useState(0);
  const [requestError, setRequestError] = useState('');
  const [nameNotice, setNameNotice] = useState('');
  const [identifySpeakers, setIdentifySpeakers] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [language, setLanguage] = useState('multi'); const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState(''); const [speaker, setSpeaker] = useState('all'); const [page, setPage] = useState(0);
  const mutation = useRef(false); const mounted = useRef(true);
  const options = useRef<HTMLDetailsElement>(null);
  const speakerEditor = useRef<HTMLElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !options.current?.contains(event.target)) options.current?.removeAttribute('open');
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  useEffect(() => {
    if (copyState === 'idle') return;
    const timer = setTimeout(() => setCopyState('idle'), 3500);
    return () => clearTimeout(timer);
  }, [copyState]);
  useEffect(() => {
    if (identifySpeakers) {
      speakerEditor.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      speakerEditor.current?.querySelector('select')?.focus({ preventScroll: true });
    }
  }, [identifySpeakers]);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined; let loading = false;
    async function load() {
      if (loading || controller.signal.aborted || mutation.current) return;
      loading = true;
      try {
        const result = await recordingRequest<Transcript>(`/${recording.id}/transcript`, undefined, 'GET', AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]));
        if (controller.signal.aborted || mutation.current) return;
        setData(result); setError('');
        if (['QUEUED', 'PROCESSING'].includes(result.status) || recording.automaticRecap && result.status === 'NOT_STARTED' || result.status === 'FAILED' && result.attempts < 5 && result.retryAt && Date.parse(result.retryAt) > Date.now()) timer = setTimeout(() => { if (!document.hidden) void load(); }, 5000);
      } catch (cause) { if (!controller.signal.aborted) { setData(null); setError(cause instanceof Error ? cause.message : 'Transcript could not be loaded.'); } }
      finally { loading = false; }
    }
    const visible = () => { if (!document.hidden) { clearTimeout(timer); void load(); } };
    void load(); document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visible); };
  }, [recording.id, recording.automaticRecap, attempt]);
  async function generate() {
    if (mutation.current || (!consent && !recording.automaticRecap) || !data?.canGenerate) return;
    mutation.current = true; setBusy(true); setError(''); setRequestError('');
    try {
      const result = await recordingRequest<Transcript>(`/${recording.id}/transcript`, undefined, 'POST', AbortSignal.timeout(45000), { language, consent: true });
      if (mounted.current) { setData(result); setConsent(false); }
    } catch (cause) { if (mounted.current) setRequestError(cause instanceof Error ? cause.message : 'Transcription could not be requested.'); }
    finally { mutation.current = false; if (mounted.current) { setBusy(false); setAttempt(value => value + 1); } }
  }
  async function nameSpeaker(voice: number | null, participantId: string) {
    if (mutation.current || !data?.canEditSpeakers) return;
    mutation.current = true; setBusy(true); setRequestError(''); setNameNotice('');
    try {
      const result = await recordingRequest<Transcript>(`/${recording.id}/transcript/speakers`, undefined, 'POST', AbortSignal.timeout(20000), { speaker: voice, participantId: participantId || null });
      if (mounted.current) { setData(result); setPage(0); setNameNotice('Speaker name saved.'); }
    } catch (cause) { if (mounted.current) setRequestError(cause instanceof Error ? cause.message : 'The speaker name could not be saved. Please try again.'); }
    finally { mutation.current = false; if (mounted.current) setBusy(false); }
  }
  const filtered = useMemo(() => (data?.segments || []).filter(segment => (speaker === 'all' || String(segment.speaker) === speaker) && `${segment.text} ${speakerLabel(segment.speaker, data?.speakerNames)}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [data, query, speaker]);
  const speakers = useMemo(() => [...new Set((data?.segments || []).map(segment => segment.speaker))], [data]);
  function download(format: 'txt' | 'srt') {
    if (!data?.canDownload) return;
    options.current?.removeAttribute('open');
    options.current?.querySelector('summary')?.focus();
    const url = URL.createObjectURL(new Blob([transcriptExport(data, recording.title, format)], { type: format === 'srt' ? 'application/x-subrip;charset=utf-8' : 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `meetivox-transcript-${recording.id}.${format}`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy() {
    if (!data?.canDownload || data.status !== 'READY') return;
    try { await navigator.clipboard.writeText(transcriptExport(data, recording.title, 'txt')); if (mounted.current) setCopyState('copied'); }
    catch { if (mounted.current) setCopyState('failed'); }
  }
  function closeSpeakerEditor() {
    setIdentifySpeakers(false);
    options.current?.querySelector('summary')?.focus();
  }
  const meetingDate = new Date(recording.createdAt);
  const dateLabel = Number.isNaN(meetingDate.getTime()) ? '' : `${meetingDate.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · ${meetingDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  const labels = { NOT_STARTED: 'Pending', QUEUED: 'Processing', PROCESSING: 'Processing', READY: 'Ready', NO_SPEECH: 'No speech detected', FAILED: 'Failed' };
  const StatusIcon = data?.status === 'READY' ? CheckCircle2 : data?.status === 'FAILED' ? CircleAlert : Clock3;
  return <Dialog title="Meeting transcript" onClose={onClose} className="transcript-dialog">
    <div className="transcript-meeting-header">
      <div><p className="transcript-title">{recording.title}</p>{dateLabel && <time dateTime={recording.createdAt}>{dateLabel}</time>}</div>
      {data && <span className={`transcript-status is-${data.status.toLowerCase()}`} role="status"><StatusIcon aria-hidden="true" />{labels[data.status]}</span>}
    </div>
    <div className="transcript-scroll-body">
    {error && <div className="transcript-notice" role="alert"><p>{error}</p><button className="ws-button secondary" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Check status</button></div>}
    {requestError && <p className="transcript-notice" role="alert">{requestError}</p>}
    {!data && !error && <p role="status">Loading transcript…</p>}
    {data && <>
      {data.error && <p className="transcript-notice" role="alert">{data.error}</p>}
      {recording.partialCapture && <p className="transcript-notice">This is a partial recording. The transcript covers only captured audio.</p>}
      {['QUEUED', 'PROCESSING'].includes(data.status) && <p className="transcript-message">Preparing your transcript. You can close this window and check back shortly.</p>}
      {data.status === 'NO_SPEECH' && <p className="transcript-message">No speech was found in the captured audio.</p>}
      {!data.configured && !['READY', 'NO_SPEECH'].includes(data.status) && <p className="transcript-message">Transcription is temporarily unavailable. Please contact the workspace owner.</p>}
      {recording.owner && !recording.automaticRecap && ['NOT_STARTED', 'FAILED'].includes(data.status) && <div className="transcript-setup">
        <label>Spoken language<select value={language} disabled={busy} onChange={event => setLanguage(event.target.value)}><option value="multi">Automatic / multilingual (including Hindi + English)</option><option value="en">English</option><option value="hi">Hindi</option></select></label>
        <label className="transcript-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /><span>I have permission to send this recording to Deepgram for transcription. Provider usage charges may apply.</span></label>
        <p className="ws-help">The transcript follows recording sharing settings. Model-training opt-out is requested. Up to 4 hours / 1 GB per recording.</p>
        {data.status === 'FAILED' && data.retryAt && Date.parse(data.retryAt) > Date.now() && <p className="ws-help">Retry becomes available after {new Date(data.retryAt).toLocaleTimeString()}.</p>}
        {data.attempts >= 5 && <p>Retry limit reached. Ask the workspace owner to investigate.</p>}
        <button className="ws-button" disabled={busy || !consent || !data.canGenerate} onClick={() => void generate()}>{busy ? 'Requesting…' : data.status === 'FAILED' ? 'Retry transcription' : 'Generate transcript'}</button>
      </div>}
      {recording.automaticRecap && data.status === 'NOT_STARTED' && <p>Your transcript is queued automatically. You can close this window and check back shortly.</p>}
      {recording.automaticRecap && recording.owner && data.status === 'FAILED' && <button className="ws-button" disabled={busy || !data.canGenerate} onClick={()=>void generate()}>Retry transcript</button>}
      {!recording.automaticRecap && !recording.owner && data.status === 'NOT_STARTED' && <p>The host has not requested a transcript yet.</p>}
      {data.status === 'READY' && <>
        {!data.text ? <p>No speech was detected in this recording.</p> : <>
          <div className="transcript-toolbar"><label>Search transcript<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="Find a word or name" /></label><label>Speaker<select value={speaker} onChange={event => { setSpeaker(event.target.value); setPage(0); }}><option value="all">All speakers</option>{speakers.map(value => <option key={String(value)} value={String(value)}>{speakerLabel(value, data.speakerNames)}</option>)}</select></label></div>
          <div className="transcript-preview-heading">
            <p role="status">{query.trim() || speaker !== 'all' ? `${filtered.length} matching passage${filtered.length === 1 ? '' : 's'}` : 'Transcript preview'}</p>
            {data.canDownload && <button type="button" className="transcript-copy" onClick={() => void copy()} aria-label={copyState === 'copied' ? 'Transcript copied' : 'Copy transcript'}>{copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}<span aria-live="polite">{copyState === 'copied' ? 'Copied' : 'Copy'}</span></button>}
          </div>
          {copyState === 'failed' && <p className="transcript-notice" role="alert">Copy wasn’t available. Try again or download the transcript from Transcript options.</p>}
          {data.canEditSpeakers && identifySpeakers && <section ref={speakerEditor} className="transcript-speaker-editor" aria-label="Identify speakers">
            <div className="transcript-editor-heading"><h3>Identify speakers</h3><button type="button" className="ws-icon-button" aria-label="Close speaker editor" onClick={closeSpeakerEditor}><X aria-hidden="true" /></button></div>
            <p className="ws-help">Match each voice to someone who joined. Their saved name will appear for everyone with transcript access.</p>
            <div className="transcript-speaker-choices">{speakers.map(value => <label key={String(value)}>
              <span>{speakerLabel(value)}</span>
              <span className="transcript-voice-example">{data.segments.find(segment => segment.speaker === value)?.text}</span>
              <select aria-label={`Name for ${speakerLabel(value)}`} disabled={busy} value={data.speakerAssignments?.[String(value)] || ''} onChange={event => void nameSpeaker(value, event.target.value)}>
                <option value="">Unassigned</option>
                {(data.participants || []).map(person => <option key={person.id} value={person.id}>{person.name}{person.guest ? ' (Guest)' : ''}</option>)}
              </select>
            </label>)}</div>
            <p className="ws-help" role="status">{busy ? 'Saving…' : nameNotice}</p>
          </section>}
          <ol className="transcript-segments" aria-label="Transcript passages">{filtered.slice(page * 50, (page + 1) * 50).map((segment, index) => {
            const name = speakerLabel(segment.speaker, data.speakerNames);
            const named = Boolean(data.speakerNames?.[String(segment.speaker)]?.trim());
            const role = named ? data.speakerRoles?.[String(segment.speaker)] : undefined;
            const initials = named ? name.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase() : null;
            return <li key={`${page}-${index}`}>
              <span className="transcript-avatar" aria-hidden="true">{initials || <UserRound />}</span>
              <div className="transcript-segment-meta"><strong dir="auto">{name}</strong>{role && <span>{role}</span>}</div>
              {onPlay ? <button type="button" className="transcript-timestamp" aria-label={`Play recording at ${transcriptTime(segment.start)}`} onClick={() => onPlay(segment.start)}>{transcriptTime(segment.start)}</button> : <span className="transcript-timestamp">{transcriptTime(segment.start)}</span>}
              <p dir="auto">{segment.text}</p>
              {segment.confidence !== null && segment.confidence < .8 && <span className="transcript-wording-note">Wording may need review</span>}
            </li>;
          })}</ol>
          {!filtered.length && <div className="transcript-empty"><p>No matching passages.</p><button type="button" className="ws-text-link" onClick={() => { setQuery(''); setSpeaker('all'); setPage(0); }}>Clear filters</button></div>}
          {filtered.length > 50 && <div className="transcript-actions"><button className="ws-button secondary" disabled={!page} onClick={() => setPage(value => value - 1)}>Previous passages</button><span>Page {page + 1} of {Math.ceil(filtered.length / 50)}</span><button className="ws-button secondary" disabled={(page + 1) * 50 >= filtered.length} onClick={() => setPage(value => value + 1)}>Next passages</button></div>}
        </>}
      </>}
    </>}
    </div>
    <div className="transcript-footer">
      <span className="transcript-disclaimer" title="AI-generated text can contain mistakes. Check important details against the recording."><Info aria-hidden="true" />AI-generated transcript</span>
      {data?.status === 'READY' && data.text && (data.canDownload || data.canEditSpeakers) && <details ref={options} className="transcript-options" onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) { event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
      }}>
        <summary aria-label="Transcript options" title="Transcript options"><MoreHorizontal aria-hidden="true" /></summary>
        <div className="transcript-options-menu">
          {data.canEditSpeakers && <button type="button" onClick={() => {
            options.current?.removeAttribute('open');
            if (identifySpeakers) { speakerEditor.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); speakerEditor.current?.querySelector('select')?.focus({ preventScroll: true }); }
            else setIdentifySpeakers(true);
          }}><UsersRound aria-hidden="true" />Identify speakers</button>}
          {data.canDownload && <><button type="button" onClick={() => download('txt')}><Download aria-hidden="true" />Download TXT</button><button type="button" onClick={() => download('srt')}><Download aria-hidden="true" />Download subtitles (SRT)</button></>}
        </div>
      </details>}
    </div>
  </Dialog>;
}

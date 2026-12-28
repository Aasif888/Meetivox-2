'use client';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { useCallback, useEffect, useState } from 'react';
import { FileText, LockKeyhole } from 'lucide-react';
import { formatBytes } from '@/lib/dashboard-api';
import { recordingRequest, type Recording, type RecordingList as ListResult } from '@/lib/recordings-api';
import { EmptyState, SectionHeader, Skeleton, StatusBadge } from './Shared';
import { Dialog } from './Dialog';
import { useDashboard } from './DashboardData';
import { RecordingPlayer } from './RecordingPlayer';
import { AiRecapDisclosure } from './AiRecapPanel';
import { TranscriptDialog } from './TranscriptDialog';

const labels: Record<Recording['status'], string> = { STARTING: 'Starting recording', RECORDING: 'Recording', PROCESSING: 'Processing', READY: 'Ready', FAILED: 'Failed', DELETING: 'Deletion pending', DELETED: 'Deleted', EXPIRED: 'Expired' };
const pending = new Set(['STARTING', 'RECORDING', 'PROCESSING']);

export function RecordingList({ full = false, scope = 'all' }: { full?: boolean; scope?: string }) {
  const { getToken, isLoaded, userId } = useAuth();
  const { retry: refreshDashboard } = useDashboard();
  const [items, setItems] = useState<Recording[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pageCursor, setPageCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [player, setPlayer] = useState<{ id: string; title: string; url: string; startTime: number } | null>(null);
  const [transcript, setTranscript] = useState<Recording | null>(null);
  const [deleting, setDeleting] = useState<Recording | null>(null);
  const token = useCallback(async () => {
    const value = await getToken();
    if (!value) throw new Error('Sign in to view your recordings.');
    return value;
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded) return;
    const controller = new AbortController();
    let active = true, inFlight = false, timer: ReturnType<typeof setTimeout> | undefined;
    let hasPending = false;
    setLoading(true); setError(null); setItems([]); setCursor(null); setPlayer(null); setTranscript(null);
    async function load() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const result = await recordingRequest<ListResult>(`?limit=${full ? 20 : 3}&scope=${scope}${pageCursor ? '&cursor=' + encodeURIComponent(pageCursor) : ''}`, await token(), 'GET', AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
        if (!active) return;
        setItems(result.items);
        setCursor(result.nextCursor); setError(null);
        hasPending = result.items.some(item => pending.has(item.status));
      } catch (cause) { if (active) { setError(cause instanceof Error ? cause.message : 'Unable to load recordings.'); hasPending = false; } }
      finally {
        inFlight = false;
        if (active) { setLoading(false); if (hasPending && document.visibilityState === 'visible') timer = setTimeout(load, 10000); }
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (hasPending && document.visibilityState === 'visible') timer = setTimeout(load, 1000);
    }
    void load(); document.addEventListener('visibilitychange', visibility);
    return () => { active = false; controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [isLoaded, userId, token, full, scope, pageCursor, attempt]);

  async function open(item: Recording, download: boolean, startTime = 0) {
    setBusy(item.id); setError(null);
    try {
      const result = await recordingRequest<{ url: string }>(`/${item.id}/${download ? 'download' : 'playback'}`, await token(), 'POST', AbortSignal.timeout(20000));
      if (download) { const anchor = document.createElement('a'); anchor.href = result.url; anchor.rel = 'noreferrer'; anchor.referrerPolicy = 'no-referrer'; anchor.click(); }
      else { setTranscript(null); setPlayer({ id: item.id, title: item.title, url: result.url, startTime }); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Recording could not be opened.'); }
    finally { setBusy(null); }
  }
  async function remove() {
    if (!deleting || busy) return;
    setBusy(deleting.id); setError(null);
    try {
      await recordingRequest(`/${deleting.id}`, await token(), 'DELETE', AbortSignal.timeout(20000));
      setItems(value => value.filter(item => item.id !== deleting.id)); setDeleting(null); refreshDashboard();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Deletion failed.'); }
    finally { setBusy(null); }
  }

  return <section className="list-section recap-section">
    {full && <p><Link href="/local-recordings">Local recordings & offline transcription</Link> · Saved on this device</p>}
    {!full && <SectionHeader title="Recent AI Recaps" href="/recaps" link="View all recaps" />}
    {error && <div className="ws-section-error" role="alert"><div><h3>Recordings unavailable</h3><p>{error}</p></div><button className="ws-text-link" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>}
    {loading ? <Skeleton label="Loading recordings" /> : !error && !items.length ? <EmptyState icon={FileText} title="Your meeting recaps will appear here">Once a recording is ready, the host can request a transcript and share it with eligible participants. Hosts can enable automatic transcription and summaries with processing consent.</EmptyState> : null}
    <div className="recording-list">{items.map(item => <article key={item.id} className="recording-card">
      <div className="recording-card-heading"><div><h3>{item.title}</h3><p className="ws-help">{new Date(item.createdAt).toLocaleString()} · {item.owner ? 'Hosted by you' : 'Shared by the host'}</p></div><StatusBadge>Recording · {pending.has(item.status)&&item.error?'Needs attention':labels[item.status]}</StatusBadge></div>
      <p className="ws-help recording-numbers">{formatBytes(item.sizeBytes)}{item.durationSeconds !== null && ` · ${Math.round(item.durationSeconds / 60)} min`}</p>
      <AiRecapDisclosure meetingId={item.meetingId} onPlay={seconds => void open(item, false, seconds)}/>
      {item.status === 'STARTING' && <p className="ws-help">Waiting for LiveKit to confirm capture. If this persists, the host should check Egress availability.</p>}
      {item.error && <p role="status">{item.error}</p>}
      {item.partialCapture && <p>Partial recording: capture stopped at the recording limit.</p>}
      {item.expiresAt && <p className="ws-help">{item.status === 'EXPIRED' ? 'Expired' : 'Available until'} {new Date(item.expiresAt).toLocaleString()}</p>}
      <div className="recording-actions"><Link className="ws-button secondary" href={'/meeting/' + encodeURIComponent(item.meetingId) + '/notes'}>Whiteboard / Notes</Link>
        {item.status === 'READY' && <><button className="ws-button" disabled={busy !== null} onClick={() => void open(item, false)}>Play recording</button>{item.canDownload && <button className="ws-button secondary" disabled={busy !== null} onClick={() => void open(item, true)}>Download</button>}</>}
        {item.status === 'READY' && <button className="ws-button secondary" disabled={busy !== null} onClick={() => setTranscript(item)}>Transcript</button>}
        {item.owner && !pending.has(item.status) && <button className="ws-button secondary" disabled={busy !== null} onClick={() => setDeleting(item)}>{item.status === 'DELETING' ? 'Retry deletion' : 'Delete'}</button>}
        {busy === item.id && <span role="status">Please wait…</span>}
      </div>
    </article>)}</div>
    {full && <div className="recording-actions">{pageCursor && <button className="ws-button secondary" disabled={loading || busy !== null} onClick={() => setPageCursor(null)}>Most recent</button>}{cursor && <button className="ws-button secondary" disabled={loading || busy !== null} onClick={() => setPageCursor(cursor)}>Older recordings</button>}</div>}
    <div className="privacy-note"><LockKeyhole aria-hidden="true" /><span>Hosts control recording and sharing. AI processing requires host consent and configured providers.</span></div>
    {player && (
      <RecordingPlayer
        title={player.title}
        initialUrl={player.url}
        startTime={player.startTime}
        onClose={() => setPlayer(null)}
        onRenew={async () => {
          const fresh = await recordingRequest<{ url: string }>(
            `/${player.id}/playback`,
            await token(),
            'POST',
            AbortSignal.timeout(20000),
          );
          return fresh.url;
        }}
      />
    )}
    {transcript && <TranscriptDialog recording={transcript} onClose={() => setTranscript(null)} onPlay={seconds => { const item = transcript; setTranscript(null); void open(item, false, seconds); }} />}
    {deleting && <Dialog title="Delete recording?" onClose={() => { if (!busy) setDeleting(null); }}><p>This permanently removes “{deleting.title}” for you and everyone it was shared with.</p>{error && <p role="alert">{error}</p>}<div className="dialog-actions"><button className="ws-button secondary" disabled={busy !== null} onClick={() => setDeleting(null)}>Cancel</button><button className="ws-button" disabled={busy !== null} onClick={() => void remove()}>{busy ? 'Deleting…' : 'Delete recording'}</button></div></Dialog>}
  </section>;
}


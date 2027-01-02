'use client';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { useCallback, useEffect, useState } from 'react';
import { FileText, Film, LockKeyhole, Share2 } from 'lucide-react';
import { formatBytes } from '@/lib/dashboard-api';
import { recordingRequest, RecordingRequestError, type Recording, type RecordingList as ListResult } from '@/lib/recordings-api';
import { EmptyState, SectionHeader, Skeleton, StatusBadge } from './Shared';
import { Dialog } from './Dialog';
import { useDashboard } from './DashboardData';
import { RecordingPlayer } from './RecordingPlayer';
import { RecapCard } from './RecapCard';
import { TranscriptDialog } from './TranscriptDialog';
import { RecordingSharingDialog } from './RecordingSharingDialog';
import { startVisiblePolling } from '@/lib/visible-polling';

const labels: Record<Recording['status'], string> = { STARTING: 'Starting recording', RECORDING: 'Recording', PROCESSING: 'Processing', READY: 'Ready', NO_AUDIO: 'No audio captured', FAILED: 'Failed', DELETING: 'Deletion pending', DELETED: 'Deleted', EXPIRED: 'Expired' };
const pending = new Set(['STARTING', 'RECORDING', 'PROCESSING']);

export function RecordingList({ full = false, scope = 'all', view = 'recaps' }: { full?: boolean; scope?: string; view?: 'recaps' | 'videos' }) {
  const videos = view === 'videos';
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
  const [sharing, setSharing] = useState<Recording | null>(null);
  const [notice, setNotice] = useState('');
  const token = useCallback(async () => {
    const value = await getToken();
    if (!value) throw new Error('Sign in to view your recordings.');
    return value;
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded) return;
    let failures = 0;
    setLoading(true); setError(null); setItems([]); setCursor(null); setPlayer(null); setTranscript(null); setSharing(null); setNotice('');
    return startVisiblePolling(async signal => {
      let delay: number | null = 10000;
      try {
        const result = await recordingRequest<ListResult>(`?limit=${full ? 20 : 3}&scope=${scope}&view=${view}${pageCursor ? '&cursor=' + encodeURIComponent(pageCursor) : ''}`, await token(), 'GET', AbortSignal.any([signal, AbortSignal.timeout(30000)]));
        if (signal.aborted) return null;
        setItems(result.items);
        setCursor(result.nextCursor); setError(null);
        // Revoked sharing/deletion must also close an already-open viewer.
        const available = new Set(result.items.map(item => item.id));
        setPlayer(current => current && available.has(current.id) ? current : null);
        setTranscript(current => current && available.has(current.id) ? current : null);
        failures = 0;
      } catch (cause) { if (!signal.aborted) {
        failures++;
        delay = cause instanceof RecordingRequestError && cause.retryable ? Math.min(60000, 2000 * 2 ** Math.min(failures - 1, 5)) : null;
        setError(cause instanceof Error ? cause.message : 'Unable to load recordings.');
      } }
      finally { if (!signal.aborted) setLoading(false); }
      return delay;
    }, ['meetivox:sharing-updated']);
  }, [isLoaded, userId, token, full, scope, view, pageCursor, attempt]);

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
    {full && videos && <p className="ws-help recordings-local-link"><Link className="ws-text-link" href="/local-recordings">Local recordings</Link> stay on this device. Only shared cloud recordings appear in other accounts.</p>}
    {!full && <SectionHeader title={videos ? 'Recent recordings' : 'Recent AI Recaps'} href={videos ? '/recordings' : '/recaps'} link={videos ? 'View all recordings' : 'View all recaps'} />}
    {error && <div className="ws-section-error" role="alert"><div><h3>{videos ? 'Recordings unavailable' : 'AI recaps unavailable'}</h3><p>{videos ? error : 'We couldn’t load your meeting recaps. Please try again.'}</p></div><button className="ws-text-link" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>}
    {notice && <p className="ws-help" role="status">{notice}</p>}
    {loading ? <Skeleton label={videos ? 'Loading recordings' : 'Loading AI recaps'} /> : !error && !items.length ? <EmptyState icon={videos ? Film : FileText} title={videos ? 'Your recorded videos will appear here' : 'Your meeting recaps will appear here'}>{scope === 'shared' ? 'Shared content from meetings you joined while signed in appears here after the meeting ends. Hosts can keep individual meetings private.' : videos ? 'Cloud videos appear after a recorded meeting ends. The host must start Record video and allow participant access.' : 'Recaps appear after meetings you host or join while signed in. Hosts can keep individual meetings private.'}</EmptyState> : null}
    {items.length > 0 && <div className="recording-list">{items.map(item => !videos ? <RecapCard key={item.id} item={item} busy={busy !== null} canDelete={item.owner && !item.meetingActive && !pending.has(item.status) && item.captureKind === 'AUDIO'} onTranscript={() => setTranscript(item)} onDelete={() => setDeleting(item)} onShare={() => setSharing(item)} /> : <article key={item.id} className="recording-card">
      <div className="recording-card-heading"><div><h3>{item.title}</h3><p className="ws-help">{new Date(item.createdAt).toLocaleString()} · {item.owner ? `Hosted by you · ${item.recapAudience === 'JOINED' ? 'Shared with participants' : 'Only you'}` : 'Shared by the host'}</p></div><StatusBadge>{videos ? 'Video' : 'AI notes'} · {pending.has(item.status)&&item.error?'Needs attention':!videos && item.status === 'RECORDING' ? 'Meeting in progress' : !videos && item.status === 'READY' ? 'Audio saved' : labels[item.status]}</StatusBadge></div>
      {videos && <p className="ws-help recording-numbers">{formatBytes(item.sizeBytes)}{item.durationSeconds !== null && ` · ${Math.round(item.durationSeconds / 60)} min`}</p>}
      {item.status === 'STARTING' && <p className="ws-help">{item.captureKind === 'AUDIO' ? 'Starting meeting notes…' : 'Starting video recording…'}</p>}
      {item.error && <p role="status">{item.error}</p>}
      {item.partialCapture && <p>Partial recording: capture stopped at the recording limit.</p>}
      {item.expiresAt && <p className="ws-help">{item.status === 'EXPIRED' ? 'Expired' : 'Available until'} {new Date(item.expiresAt).toLocaleString()}</p>}
      <div className="recording-actions"><Link className="ws-button secondary" href={'/meeting/' + encodeURIComponent(item.meetingId) + '/notes'}>Whiteboard Notes</Link>
        {item.owner && <button className="ws-button secondary" disabled={busy !== null} onClick={() => setSharing(item)}><Share2 size={16} />Sharing</button>}
        {videos && item.status === 'READY' && <><button className="ws-button" disabled={busy !== null} onClick={() => void open(item, false)}>Play video</button>{item.canDownload && <button className="ws-button secondary" disabled={busy !== null} onClick={() => void open(item, true)}>Download video</button>}</>}
        {!videos && item.status === 'READY' && <button className="ws-button secondary" disabled={busy !== null} onClick={() => setTranscript(item)}>Transcript</button>}
        {item.owner && !pending.has(item.status) && (videos || item.captureKind === 'AUDIO') && <button className="ws-button secondary" disabled={busy !== null} onClick={() => setDeleting(item)}>{item.status === 'DELETING' ? 'Retry deletion' : videos ? 'Delete video' : 'Delete meeting notes'}</button>}
        {busy === item.id && <span role="status">Please wait…</span>}
      </div>
    </article>)}</div>}
    {full && (pageCursor || cursor) && <div className="recording-actions">{pageCursor && <button className="ws-button secondary" disabled={loading || busy !== null} onClick={() => setPageCursor(null)}>Most recent</button>}{cursor && <button className="ws-button secondary" disabled={loading || busy !== null} onClick={() => setPageCursor(cursor)}>{videos ? 'Older recordings' : 'Older recaps'}</button>}</div>}
    {!videos && <div className="privacy-note"><LockKeyhole aria-hidden="true" /><span>Your recap and transcript are saved here after each meeting.</span></div>}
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
    {transcript && <TranscriptDialog recording={transcript} onClose={() => setTranscript(null)} />}
    {sharing && <RecordingSharingDialog item={sharing} token={token} onClose={() => setSharing(null)} onSaved={settings => {
      setItems(current => current.map(item => item.meetingId === sharing.meetingId ? { ...item, ...settings } : item));
      setSharing(null); setNotice(settings.recapAudience === 'JOINED' ? 'Sharing saved. Signed-in participants who joined can see this content after the meeting ends.' : 'Sharing saved. Only you can access this meeting’s content.');
      window.dispatchEvent(new Event('meetivox:sharing-updated'));
    }} />}
    {deleting && <Dialog title={videos ? 'Delete video?' : 'Delete meeting notes?'} onClose={() => { if (!busy) setDeleting(null); }}><p>This permanently removes {videos ? 'the video' : 'the transcript, summary, and source audio'} for “{deleting.title}” for you and everyone it was shared with.</p><p>{videos ? deleting.automaticRecap ? 'The meeting transcript and summary will be kept.' : 'For older meetings, this also removes any recap created from this video.' : 'Recordings will be kept.'}</p>{error && <p role="alert">{error}</p>}<div className="dialog-actions"><button className="ws-button secondary" disabled={busy !== null} onClick={() => setDeleting(null)}>Cancel</button><button className="ws-button" disabled={busy !== null} onClick={() => void remove()}>{busy ? 'Deleting…' : videos ? 'Delete video' : 'Delete meeting notes'}</button></div></Dialog>}
  </section>;
}

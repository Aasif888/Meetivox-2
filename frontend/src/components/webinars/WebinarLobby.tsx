'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, CameraOff, MicOff, Radio } from 'lucide-react';
import { PrejoinPreview } from '@/components/meeting/PrejoinPreview';
import { usePreviewMedia, type MediaPreferences } from '@/components/meeting/usePreviewMedia';
import { webinarWhen, type Webinar } from './webinar-api';
import { webinarLobbyState } from './webinar-lobby-state';
import '@/components/meeting/meeting.css';
import './webinar-lobby.css';

export type WebinarInitialMedia = { preferences: MediaPreferences; audioEnabled: boolean; videoEnabled: boolean };

function LobbyHeader({ slug, host = false, busy = false, onBack }: { slug: string; host?: boolean; busy?: boolean; onBack?: () => void }) {
  return <header className="meeting-header">
    <Link href={host ? '/webinars' : '/'} className="meeting-brand"><img src="/logo.svg" alt="" width="28" height="28" /><span>Meetivox</span></Link>
    <div className="meeting-header-actions">{onBack
      ? <button type="button" className="meeting-back" disabled={busy} onClick={onBack}><ArrowLeft size={18} /><span>Back to event</span></button>
      : <Link className="meeting-back" href={`/webinar/${slug}`}><ArrowLeft size={18} /><span>Event details</span></Link>}</div>
  </header>;
}

export function WebinarLobbyNotice({ slug, error, onRetry }: { slug: string; error: string; onRetry: () => void }) {
  return <div className="meeting-app webinar-lobby"><LobbyHeader slug={slug} /><main id="main" className="prejoin-main">
    <div className="prejoin-intro"><h1>{error ? 'Webinar unavailable' : 'Getting your webinar ready…'}</h1><p role={error ? 'alert' : 'status'}>{error || 'Loading the event details.'}</p></div>
    {error && <button type="button" className="ws-button" onClick={onRetry}>Try again</button>}
  </main></div>;
}

export function WebinarLobby({ webinar, title, description, preview, children, onBack, host = false, busy = false }: {
  webinar: Webinar; title: string; description: string; preview?: ReactNode; children: ReactNode;
  onBack?: () => void; host?: boolean; busy?: boolean;
}) {
  const closed = ['ENDED', 'CANCELLED'].includes(webinar.status) || !!webinar.endedAt;
  return <div className="meeting-app webinar-lobby">
    <LobbyHeader slug={webinar.slug} host={host} busy={busy} onBack={onBack} />
    <main id="main" className="prejoin-main">
      <div className="prejoin-intro"><h1>{title}</h1><p>{description}</p></div>
      <div className="prejoin-columns">
        {preview || <section className="preview-column" aria-label="Webinar waiting area">
          <div className="camera-preview webinar-waiting-preview"><div className="camera-off"><span aria-hidden="true"><Radio size={36} /></span><p>{closed ? 'This event is closed' : webinar.status === 'LIVE' ? 'Your webinar is ready' : 'Your webinar will appear here'}</p></div><span className="preview-label">{closed ? 'Meetivox webinar' : 'Join to watch the host’s presentation'}</span></div>
          {!closed && <div className="webinar-viewer-devices"><span><CameraOff size={18} />Camera off</span><span><MicOff size={18} />Microphone off</span></div>}
          <p className="preview-help">{closed ? "You’re not connected to this webinar." : "You’ll only watch and listen. No camera or microphone access is needed."}</p>
        </section>}
        <section className="join-details" aria-label="Webinar details">
          <div className="meeting-summary"><span className="meeting-eyebrow">{closed ? 'Webinar closed' : webinar.status === 'LIVE' ? 'Live webinar' : 'Scheduled webinar'}</span><h2>{webinar.title}</h2>{webinar.hostName && <p>Hosted by {webinar.hostName}</p>}<p className="meeting-schedule">{webinarWhen(webinar)}</p></div>
          {!closed && <div className="joining-identity"><span className="identity-avatar" aria-hidden="true"><Radio size={18} /></span><div className="identity-copy"><span>Joining as</span><strong>{host ? 'Host' : 'Viewer'}</strong></div></div>}
          {children}
        </section>
      </div>
    </main>
  </div>;
}

export function WebinarHostLobby({ webinar, now, onBack, onJoin }: {
  webinar: Webinar; now: number; onBack: () => void; onJoin: (media: WebinarInitialMedia) => Promise<void>;
}) {
  const media = usePreviewMedia();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = webinarLobbyState(webinar, now, true);
  async function join() {
    if (lock.current || !state.canJoin) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await onJoin({ preferences: media.preferences, audioEnabled: !!media.tracks.audio, videoEnabled: !!media.tracks.video });
      media.stop('audio'); media.stop('video');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start the webinar. Please try again.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <WebinarLobby webinar={webinar} host title={state.title} description="Check your camera and microphone before entering your webinar." onBack={onBack} busy={busy}
    preview={<PrejoinPreview media={media} identity={webinar.hostName || 'Host'} disabled={busy} help="Your preview is private until you enter the webinar." />}>
    <p className="entry-status" role="status">{state.message}</p>
    {error && <p className="meeting-error" role="alert">{error}</p>}
    <button type="button" className="ws-button join-primary" disabled={busy || !state.canJoin || media.busy.video || media.busy.audio} aria-busy={busy} onClick={() => void join()}>{busy ? 'Joining…' : webinar.startedAt ? 'Return to broadcast' : now < new Date(webinar.scheduledAt).getTime() ? 'Enter host setup' : 'Start webinar'}</button>
    {webinar.recordingEnabled && <p className="prejoin-recording-info">Recording is enabled for this event. Capture starts once the scheduled webinar begins.</p>}
  </WebinarLobby>;
}

'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth, useClerk, useUser, UserButton } from '@clerk/nextjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Mic, MicOff, Settings2, ArrowLeft, Circle, ChevronDown } from 'lucide-react';
import type { Room } from 'livekit-client';
import { entryMessages, MeetingDetails, MeetingEntryData, meetingPath, meetingRequest, validMeetingId } from '@/lib/meeting-api';
import { usePreviewMedia } from './usePreviewMedia';
import { DeviceSettings } from './DeviceSettings';
import { LiveMeeting } from './LiveMeeting';

export function MeetingEntry({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const { isLoaded, userId } = useAuth(); const { user } = useUser(); const clerk = useClerk();
  const media = usePreviewMedia(); const preview = useRef<HTMLVideoElement>(null);
  const [data, setData] = useState<MeetingEntryData | null>(null); const [error, setError] = useState('');
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [settings, setSettings] = useState(false); const [name, setName] = useState(''); const [passcode, setPasscode] = useState('');
  const [room, setRoom] = useState<Room | null>(null); const activeRoom = useRef<Room | null>(null);
  const [joinedMeeting, setJoinedMeeting] = useState<MeetingDetails | null>(null);
  const [exit, setExit] = useState<'left' | 'ended' | 'removed' | 'disconnected' | null>(null); const mounted = useRef(true);
  const valid = validMeetingId(meetingId);
  const returnPath = meetingPath(meetingId);
  const signIn = `/sign-in?redirect_url=${encodeURIComponent(returnPath)}`;
  const backPath = userId ? '/dashboard' : '/';
  const refresh = useCallback(async (signal?: AbortSignal, heartbeat = false) => {
    try { const result = await meetingRequest(`/${meetingId}/status${heartbeat ? '?heartbeat=true' : ''}`, undefined, signal); if (mounted.current && !signal?.aborted) { setData(result); setError(''); } }
    catch (cause) { if (mounted.current && !signal?.aborted) setError(cause instanceof Error ? cause.message : 'Could not load the meeting.'); }
    finally { if (mounted.current && !signal?.aborted) setLoading(false); }
  }, [meetingId]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void activeRoom.current?.disconnect(); activeRoom.current = null; }; }, []);
  useEffect(() => { if (!isLoaded || !valid) return; const controller = new AbortController(); setLoading(true); setData(null); void refresh(controller.signal); return () => controller.abort(); }, [isLoaded, userId, valid, refresh]);
  useEffect(() => {
    if (room || exit || !['WAITING_FOR_HOST', 'WAITING_FOR_ADMISSION', 'NOT_OPEN'].includes(data?.state || '')) return;
    const controller = new AbortController(); let running = false;
    const poll = async () => { if (document.hidden || running) return; running = true; await refresh(controller.signal, true); running = false; };
    const timer = setInterval(poll, 5000); document.addEventListener('visibilitychange', poll);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [data?.state, room, exit, refresh]);
  useEffect(() => { const video = preview.current; if (video) video.srcObject = media.tracks.video ? new MediaStream([media.tracks.video]) : null; return () => { if (video) video.srcObject = null; }; }, [media.tracks.video, room, exit]);
  const onExit = useCallback((ended: boolean, reason?: 'removed' | 'disconnected') => { void activeRoom.current?.disconnect(); activeRoom.current = null; setRoom(null); setExit(ended ? 'ended' : reason || 'left'); }, []);
  async function run(action: () => Promise<void>) { if (lock.current) return; lock.current = true; setBusy(true); setError(''); try { await action(); } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'Please try again.'); } finally { lock.current = false; if (mounted.current) setBusy(false); } }
  async function join() {
    await run(async () => {
      const result = await meetingRequest(`/${meetingId}/join`, {});
      if (result.state !== 'JOIN' || !result.token || !result.serverUrl || !result.meeting) { await refresh(); if (result.state !== 'JOIN') setData(previous => ({ ...previous, ...result })); return; }
      const { Room: LiveKitRoom, Track } = await import('livekit-client');
      if (!mounted.current) return;
      const next = new LiveKitRoom({ adaptiveStream: true, dynacast: true,
        audioCaptureDefaults: { deviceId: media.preferences.microphoneId || undefined, echoCancellation: media.preferences.echoCancellation, noiseSuppression: media.preferences.noiseSuppression },
        videoCaptureDefaults: { deviceId: media.preferences.cameraId || undefined, facingMode: media.preferences.facing, resolution: { width: media.preferences.quality === '720' ? 1280 : 640, height: Number(media.preferences.quality) } },
        audioOutput: { deviceId: media.preferences.speakerId || 'default' },
      }); activeRoom.current = next;
      const tracks = media.takeTracks();
      try {
        await next.connect(result.serverUrl, result.token);
        if (!mounted.current) { await next.disconnect(); Object.values(tracks).forEach(track => track?.stop()); return; }
        if (tracks.video) await next.localParticipant.publishTrack(tracks.video, { source: Track.Source.Camera });
        if (tracks.audio && media.preferences.computerAudio) await next.localParticipant.publishTrack(tracks.audio, { source: Track.Source.Microphone }); else tracks.audio?.stop();
        if (media.preferences.computerAudio) await next.startAudio().catch(() => {});
        setJoinedMeeting(result.meeting); setRoom(next);
      } catch {
        Object.values(tracks).forEach(track => track?.stop()); await next.disconnect(); activeRoom.current = null;
        await refresh(); throw new Error('Could not connect to the call. Your devices have been released. Enable them again if needed, then retry joining.');
      }
    });
  }
  const identity = user?.fullName || user?.username || data?.meeting?.displayName || name || 'You';
  const initials = identity.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  // A notice timestamp confirms an announcement, not that capture is still active.
  const recordingAnnounced = Boolean(data?.meeting?.recordingNoticeAt);
  return <>
    {!room && <header className="meeting-header">
      <Link href={userId ? '/dashboard' : '/'} className="meeting-brand"><img src="/logo.svg" alt="" width="28" height="28" /><span>Meetivox</span></Link>
      <div className="meeting-header-actions">
        <Link href={backPath} replace className="meeting-back"><ArrowLeft size={18} /><span>Back</span></Link>
        {isLoaded && (userId ? <UserButton /> : <Link href={signIn}>Sign in</Link>)}
      </div>
    </header>}
    {room && joinedMeeting ? <LiveMeeting room={room} meeting={joinedMeeting} preferences={media.preferences} onExit={onExit} onLeavePage={() => router.replace(backPath)} /> : exit ? <main className="meeting-exit"><h1>{exit === 'ended' ? 'This meeting has ended.' : exit === 'removed' ? 'You were removed from this meeting.' : exit === 'disconnected' ? 'You disconnected from the meeting.' : 'You left the meeting.'}</h1><p>Your camera and microphone are off.</p>{(exit === 'left' || exit === 'disconnected') && <button className="ws-button" onClick={() => { setExit(null); setLoading(true); void refresh(); }}>Return to Pre-Join</button>}<Link className="ws-button secondary" href={backPath} replace>{userId ? 'Back to dashboard' : 'Back to Meetivox'}</Link>{userId && <Link href="/recaps">View available recordings and recaps</Link>}</main> : <main className="prejoin-main">
      <div className="prejoin-intro"><h1>Ready to join?</h1><p>Check your camera and microphone before joining.</p></div>
      <div className="prejoin-columns">
        <section className="preview-column" aria-label="Camera and microphone preview">
          <div className="camera-preview">
            {/* Mount only after camera access; empty SSR videos attract extension controls before hydration. */}
            {media.tracks.video && <video ref={preview} autoPlay playsInline muted className={media.preferences.mirror ? 'mirrored' : ''} />}
            {!media.tracks.video && <div className="camera-off"><span aria-hidden="true">{initials}</span><p>{media.busy.video ? 'Opening camera…' : 'Camera is off'}</p></div>}
            <span className="preview-label">Only you can see this preview</span>
          </div>
          <div className="preview-controls">
            <button className="device-toggle" data-state={media.errors.audio ? 'error' : media.tracks.audio ? 'on' : 'off'}
              disabled={media.busy.audio || busy} aria-pressed={!!media.tracks.audio}
              aria-label={media.tracks.audio ? 'Mute microphone' : 'Enable microphone'} aria-describedby={media.errors.audio ? 'preview-audio-error' : undefined}
              onClick={() => { if (media.tracks.audio) media.stop('audio'); else { media.updatePreferences({ computerAudio: true }); void media.start('audio', { ...media.preferences, computerAudio: true }); } }}>
              {media.tracks.audio ? <Mic /> : <MicOff />}<span>{media.busy.audio ? 'Opening…' : !media.preferences.computerAudio ? 'Audio off' : media.errors.audio ? 'Check mic' : media.tracks.audio ? 'Mic on' : 'Enable mic'}</span>
            </button>
            <button className="device-toggle" data-state={media.errors.video ? 'error' : media.tracks.video ? 'on' : 'off'}
              disabled={media.busy.video || busy} aria-pressed={!!media.tracks.video}
              aria-label={media.tracks.video ? 'Turn camera off' : 'Enable camera'} aria-describedby={media.errors.video ? 'preview-video-error' : undefined}
              onClick={() => media.tracks.video ? media.stop('video') : void media.start('video')}>
              {media.tracks.video ? <Camera /> : <CameraOff />}<span>{media.busy.video ? 'Opening…' : media.errors.video ? 'Check camera' : media.tracks.video ? 'Camera on' : 'Enable camera'}</span>
            </button>
            <button className="device-toggle" disabled={busy} onClick={() => setSettings(true)} aria-haspopup="dialog"><Settings2 /><span>Settings</span></button>
          </div>
          {media.tracks.audio && <div className="microphone-meter"><span>Microphone input</span><meter min="0" max="100" value={media.level} aria-label="Microphone input level" /></div>}
          <p className="preview-help">You can join with your mic and camera off.</p>
          {(['video', 'audio'] as const).map(kind => media.errors[kind] && <p className="meeting-error" role="alert" id={`preview-${kind}-error`} key={kind}>{kind === 'video' ? 'Camera: ' : 'Microphone: '}{media.errors[kind]}</p>)}
        </section>
        <section className="join-details" aria-label="Meeting details">
          {!valid ? <><h2>Invalid meeting link</h2><p>Check the full link or meeting code with your host.</p></> : !isLoaded || loading ? <p role="status">{!isLoaded ? 'Checking your account…' : 'Loading meeting details…'}</p> : <>
            {data?.meeting && <div className="meeting-summary">
              <span className="meeting-eyebrow">{data.meeting.startedAt ? 'Meeting started' : data.meeting.scheduledAt ? 'Scheduled meeting' : 'Instant meeting'}</span>
              <h2>{data.meeting.title}</h2>
              {data.meeting.hostName && <p>Hosted by {data.meeting.hostName}</p>}
              {data.meeting.scheduledAt && <p className="meeting-schedule">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: data.meeting.timezone }).format(new Date(data.meeting.scheduledAt))} · {data.meeting.timezone}</p>}
            </div>}
            <div className="joining-identity">
              <span className="identity-avatar" aria-hidden="true">{userId || data?.meeting?.displayName ? initials : 'G'}</span>
              <div className="identity-copy"><span>Joining as</span><strong>{userId ? identity : data?.meeting?.displayName || 'Guest'}</strong></div>
              {userId && <button className="text-action account-change" disabled={busy} aria-label="Use another account" onClick={() => run(async () => { media.stop('audio'); media.stop('video'); await clerk.signOut({ redirectUrl: signIn }); })}>Change account</button>}
            </div>
            {data?.state && entryMessages[data.state] && <p className="entry-status" role="status">{entryMessages[data.state]}</p>}
            {recordingAnnounced && <div className="prejoin-recording-alert" role="status"><Circle aria-hidden="true" /><div><strong>Recording has been announced</strong><p>The host may already be recording. Check the recording indicator when you enter.</p></div></div>}
            {data?.state === 'SIGN_IN_REQUIRED' && <Link className="ws-button join-primary" href={signIn}>Sign in to join</Link>}
            {(data?.state === 'IDENTITY_REQUIRED' || data?.state === 'PASSCODE_REQUIRED') && <form className="meeting-form" onSubmit={event => { event.preventDefault(); void run(async () => { const result = await meetingRequest(`/${meetingId}/${data.state === 'IDENTITY_REQUIRED' ? 'guest' : 'unlock'}`, { name: name.trim(), passcode }); if (result.state === 'PASSCODE_REQUIRED') { setError(result.message || 'Enter the correct passcode.'); return; } setPasscode(''); await refresh(); }); }}>
              {data.state === 'IDENTITY_REQUIRED' && <label>Your name<input autoComplete="name" value={name} minLength={2} maxLength={60} required onChange={event => setName(event.target.value)} /></label>}
              {(data.passcodeRequired || data.state === 'PASSCODE_REQUIRED') && <label>Meeting passcode<input type="password" autoComplete="off" value={passcode} maxLength={64} required onChange={event => setPasscode(event.target.value)} aria-describedby={error ? 'entry-error' : undefined} /></label>}
              <button className="ws-button join-primary" disabled={busy} aria-busy={busy}>{busy ? 'Checking…' : 'Continue'}</button>
            </form>}
            {data?.state === 'READY' && <>
              <button className="ws-button join-primary" disabled={busy || media.busy.video || media.busy.audio} aria-busy={busy} onClick={join}>{busy ? 'Joining…' : data.requiresApproval ? 'Ask to join' : data.meeting?.isHost && !data.meeting.startedAt ? 'Start meeting' : 'Join meeting'}</button>
              <div className="optional-audio">
                <label className="meeting-check"><input type="checkbox" checked={!media.preferences.computerAudio} disabled={busy} aria-describedby="computer-audio-help" onChange={event => { const withoutAudio = event.target.checked; if (withoutAudio) media.stop('audio'); media.updatePreferences({ computerAudio: !withoutAudio }); }} />Join without computer audio</label>
                <p id="computer-audio-help">For when another device is providing meeting audio.</p>
              </div>
              <p className="prejoin-recording-info">Meeting audio is processed automatically to create a transcript and AI summary. Video is saved only when the host turns recording on.</p>
              {data.meeting?.recordingEnabled && !recordingAnnounced && <details className="prejoin-recording-info"><summary><Circle aria-hidden="true" /><span>The host may record this meeting.</span><ChevronDown aria-hidden="true" /></summary><p>You’ll see a recording indicator in the call when recording is active.</p></details>}
            </>}
            {data?.state === 'WAITING_FOR_ADMISSION' && <button className="ws-button secondary" disabled={busy} onClick={() => run(async () => { await meetingRequest(`/${meetingId}/cancel`, {}); await refresh(); })}>Cancel request</button>}
            {['LOCKED', 'FULL', 'ACCESS_DENIED'].includes(data?.state || '') && <button className="ws-button secondary" disabled={busy} onClick={() => run(() => refresh())}>Check again</button>}
          </>}
          {error && <div className="meeting-error" id="entry-error" role="alert"><p>{error}</p><button disabled={busy} onClick={() => run(() => refresh())}>Retry</button></div>}
        </section>
      </div>
    </main>}
    {settings && <DeviceSettings media={media} onClose={() => setSettings(false)} />}
  </>;
}

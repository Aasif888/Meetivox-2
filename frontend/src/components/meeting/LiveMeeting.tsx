'use client';
import { resolveRoomLayout, isRoomLayout, type RoomLayout } from '@/lib/room-layout';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, Participant, DisconnectReason } from 'livekit-client';
import { Camera, Mic, MicOff, MonitorUp, Phone, Copy, Maximize, Users, MessageSquareText, Hand, MoreHorizontal, Settings2, X, Info, ChevronDown, PenLine, Send, Check, Smile, Focus, PanelRight, Volume2 } from 'lucide-react';
import { MeetingDetails, meetingPath, meetingRequest } from '@/lib/meeting-api';
import { guardMeetingNavigation } from '@/lib/meeting-navigation';
import { useMeetingShareUrl } from '@/components/auth/AppProviders';
import { MediaPreferences } from './usePreviewMedia';
import { LocalRecordingActions, useLocalRecording } from '../local-recording/LocalRecording';
import { RecordingActions, useRecordingControl } from './RecordingControl';
import { MeetingPopover } from './MeetingPopover';
import { Dialog } from '@/components/dashboard/Dialog';
import { useCollaboration } from './useCollaboration';
import './live-meeting.css';
import { Whiteboard } from './Whiteboard';
import { participantDisplay, meetingDuration } from './participant-display';

const Media = memo(function Media({ track, local, mirror, speakerId }: { track: Track; local: boolean; mirror: boolean; speakerId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const attached = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    if (local && track.kind === Track.Kind.Audio) return;
    const element = track.attach(); element.autoplay = true;
    attached.current = element;
    if (element instanceof HTMLVideoElement) { element.playsInline = true; element.muted = local; }
    // Fit a solo camera tile to the actual picture, not a wider letterboxed stage.
    const tile = ref.current?.closest<HTMLElement>('.room-tile');
    const updateAspect = () => {
      if (element instanceof HTMLVideoElement && element.videoWidth && element.videoHeight) {
        tile?.style.setProperty('--camera-aspect', String(element.videoWidth / element.videoHeight));
      }
    };
    element.addEventListener('loadedmetadata', updateAspect);
    element.addEventListener('resize', updateAspect);
    updateAspect();
    ref.current?.append(element);
    // Keep the last known aspect on the participant tile when their camera turns off.
    return () => { attached.current = null; element.removeEventListener('loadedmetadata', updateAspect); element.removeEventListener('resize', updateAspect); track.detach(element); element.remove(); };
  }, [track, local]);
  useEffect(() => {
    if (attached.current instanceof HTMLVideoElement) attached.current.style.transform = local && mirror ? 'scaleX(-1)' : '';
  }, [track, local, mirror]);
  useEffect(() => {
    const audio = attached.current as (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (track.kind === Track.Kind.Audio && audio?.setSinkId) void audio.setSinkId(speakerId || 'default').catch(() => {});
  }, [track, local, speakerId]);
  return <div className={track.kind === Track.Kind.Audio ? 'room-audio' : 'room-media'} ref={ref} />;
});
const reactionSymbols: Record<string, string> = { applause: '👏', agree: '👍', love: '❤️', celebrate: '🎉' };
function OffIcon({ camera = false }: { camera?: boolean }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="room-off-icon">
    {camera ? <><path fill="currentColor" d="M4 5h11a2 2 0 0 1 2 2v2l5-3v12l-5-3v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /></> : <><rect x="9" y="2" width="6" height="13" rx="3" fill="currentColor" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></>}
    <path d="m3 3 18 18" fill="none" stroke="var(--off-icon-bg, #663a40)" strokeWidth="5" /><path d="m3 3 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}
// Normalize shouting display labels without changing participant identity or saved names.
function callName(name: string) {
  return name === name.toLocaleUpperCase() ? name.toLocaleLowerCase().replace(/(^|\s)\p{L}/gu, letter => letter.toLocaleUpperCase()) : name;
}
export function LiveMeeting({ room, meeting, preferences, onExit, onLeavePage }: { room: Room; meeting: MeetingDetails; preferences: MediaPreferences; onExit: (ended: boolean, reason?: 'removed' | 'disconnected') => void; onLeavePage: () => void }) {
  const [, render] = useState(0); const [now, setNow] = useState(Date.now());
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [panel, setPanel] = useState<'people' | 'chat' | null>(null); const [modal, setModal] = useState<'settings' | 'info' | 'leave' | null>(null);
  const [popup, setPopup] = useState<{ kind: 'more' | 'reactions' | 'recording'; anchor: HTMLElement } | null>(null);
  const [fullscreen, setFullscreen] = useState(false); const [expanded, setExpanded] = useState(false);
  const [thumbnailCorner, setThumbnailCorner] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const audioTest = useRef<AudioContext | null>(null);
  const localRecording = useLocalRecording(room, meeting.title, meeting.isHost);
  const recording = useRecordingControl(meeting.id, meeting.isHost, meeting.recordingEnabled);
  const [layout,setLayout]=useState<RoomLayout>('grid');
  const [activeSpeaker,setActiveSpeaker]=useState('');
  useEffect(()=>{try{const saved=localStorage.getItem('meetivox-room-layout');if(isRoomLayout(saved))setLayout(saved);}catch{}},[]);
  const chooseLayout=(value:RoomLayout)=>{setLayout(value);setPinned('');try{localStorage.setItem('meetivox-room-layout',value);}catch{}};
  const [hideSelf, setHideSelf] = useState(false); const [pinned, setPinned] = useState(''); const [strip, setStrip] = useState(false);
  const [prefs, setPrefs] = useState(preferences); const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [computerAudio, setComputerAudio] = useState(preferences.computerAudio);
  const [waiting, setWaiting] = useState<{ principalId: string; displayName: string }[]>([]); const [admissionError, setAdmissionError] = useState('');
  const [draft, setDraft] = useState(''); const [sending, setSending] = useState(false); const sendLock = useRef(false);
  const [unread, setUnread] = useState(0); const seen = useRef<Set<string> | null>(null); const chatEnd = useRef<HTMLDivElement>(null);
  const chatList = useRef<HTMLDivElement>(null); const followChat = useRef(true); const previousPanel = useRef<typeof panel>(null);
  const [dismissedUnmute, setDismissedUnmute] = useState(''); const [copied, setCopied] = useState(false);
  const exiting = useRef(false); const container = useRef<HTMLDivElement>(null);
  const shareUrl = useMeetingShareUrl();
  const leavingPage = useRef(false);
  const releaseNavigation = useRef<(() => void) | null>(null);
  useEffect(() => {
    const dispose = guardMeetingNavigation(() => { leavingPage.current = true; setPopup(null); setModal('leave'); });
    releaseNavigation.current = dispose;
    return () => { dispose(); releaseNavigation.current = null; };
  }, []);
  function closeDialog() { if (busy) return; leavingPage.current = false; setModal(null); }
  const collaboration = useCollaboration(meeting.id); const state = collaboration.state;
  const local = room.localParticipant;
  const [stage, setStage] = useState<'video' | 'screen' | 'board'>('video');
  const [boardUnsaved, setBoardUnsaved] = useState(false);
  const tilePositions = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const tiles = container.current?.querySelectorAll<HTMLElement>('.room-grid>.room-tile');
    const next = new Map<string, DOMRect>(); const animations: Animation[] = [];
    tiles?.forEach(tile => {
      const id = tile.dataset.participant!; const rect = tile.getBoundingClientRect(); const before = tilePositions.current.get(id);
      next.set(id, rect);
      // Translate only: never scale video, text or the whiteboard's drawing coordinates.
      if (before && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const x = before.x - rect.x, y = before.y - rect.y;
        if (Math.abs(x) + Math.abs(y) > 1) animations.push(tile.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'translate(0,0)' }], { duration: 200, easing: 'cubic-bezier(.2,0,0,1)' }));
      }
    });
    tilePositions.current = next;
    return () => animations.forEach(animation => animation.cancel());
  }, [panel, stage, strip, pinned, hideSelf, layout, activeSpeaker, state?.spotlightTarget, room.remoteParticipants.size]);
  useEffect(() => {
    const resetPositions = () => tilePositions.current.clear();
    window.addEventListener('resize', resetPositions);
    return () => window.removeEventListener('resize', resetPositions);
  }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || modal || popup || stage === 'board') return;
      if (event.target instanceof Element && event.target.closest('input,textarea,select,button,a,[contenteditable], [role="textbox"], [role="dialog"]')) return;
      const key = event.key.toLowerCase();
      if (!['m', 'v', 'h'].includes(key)) return;
      const button = container.current?.querySelector<HTMLButtonElement>(`[data-call-shortcut="${key}"]`);
      if (button && !button.disabled) { event.preventDefault(); button.click(); }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [modal, popup, stage]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    let frame = 0;
    const update = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(value => value + 1); }); };
    const events = [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.ConnectionQualityChanged, RoomEvent.ConnectionStateChanged, RoomEvent.RecordingStatusChanged, RoomEvent.RoomMetadataChanged, RoomEvent.AudioPlaybackStatusChanged];
    events.forEach(event => room.on(event, update));
    const deviceError = () => setError('A camera or microphone is unavailable. Choose another device in settings, or continue with it off.');
    room.on(RoomEvent.MediaDevicesError, deviceError);
    const disconnected = async (reason?: DisconnectReason) => {
      if (exiting.current) return; exiting.current = true;
      let ended = reason === DisconnectReason.ROOM_DELETED;
      try { const status = await meetingRequest(`/${meeting.id}/status`); ended ||= status.state === 'ENDED'; } catch {}
      onExit(ended, reason === DisconnectReason.PARTICIPANT_REMOVED ? 'removed' : 'disconnected');
    };
    room.on(RoomEvent.Disconnected, disconnected);
    return () => { cancelAnimationFrame(frame); events.forEach(event => room.off(event, update)); room.off(RoomEvent.Disconnected, disconnected); room.off(RoomEvent.MediaDevicesError, deviceError); };
  }, [room, meeting.id, onExit]);
  useEffect(() => {
    if (!meeting.isHost) return;
    let alive = true; let running = false; const controller = new AbortController();
    const poll = async () => { if (document.hidden || running) return; running = true; try { const result = await meetingRequest<{ items: typeof waiting }>(`/${meeting.id}/waiting`, undefined, controller.signal); if (alive) { setWaiting(result.items); setAdmissionError(''); } } catch { if (alive) setAdmissionError('Admission requests could not be refreshed.'); } finally { running = false; } };
    void poll(); const timer = setInterval(poll, 5000); document.addEventListener('visibilitychange', poll);
    return () => { alive = false; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [meeting.id, meeting.isHost]);
  useEffect(() => {
    let alive = true;
    const update = async () => { try { const list = await navigator.mediaDevices?.enumerateDevices(); if (alive && list) setDevices(list); } catch {} };
    void update(); navigator.mediaDevices?.addEventListener('devicechange', update);
    return () => { alive = false; navigator.mediaDevices?.removeEventListener('devicechange', update); };
  }, []);
  useEffect(() => {
    if (!state) return;
    const fresh = state.messages.filter(message => seen.current && !seen.current.has(message.id) && message.senderId !== local.identity);
    seen.current = new Set(state.messages.map(message => message.id));
    if (panel === 'chat') {
      setUnread(0);
      if (previousPanel.current !== 'chat' || followChat.current) chatList.current?.scrollTo({ top: chatList.current.scrollHeight, behavior: 'instant' });
    }
    else setUnread(count => count + fresh.length);
    previousPanel.current = panel;
  }, [state?.messages, panel, local.identity]);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === container.current);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.fullscreenElement) setExpanded(false); };
    document.addEventListener('fullscreenchange', update); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('fullscreenchange', update); document.removeEventListener('keydown', escape); void audioTest.current?.close(); };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const size = () => { if (container.current) container.current.style.setProperty('--meeting-height', `${viewport?.height || innerHeight}px`); };
    size(); viewport?.addEventListener('resize', size); window.addEventListener('resize', size);
    return () => { viewport?.removeEventListener('resize', size); window.removeEventListener('resize', size); };
  }, []);
  async function toggleFullscreen() {
    setPopup(null);
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    if (expanded) { setExpanded(false); return; }
    try { if (!document.fullscreenEnabled || !container.current?.requestFullscreen) throw new Error(); await container.current.requestFullscreen(); }
    catch { setExpanded(true); setPanel(null); setStrip(false); }
  }
  async function testSpeaker() {
    await action(async () => {
      await audioTest.current?.close(); const context = new AudioContext(); audioTest.current = context;
      const sink = context as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (prefs.speakerId && sink.setSinkId) await sink.setSinkId(prefs.speakerId);
      await context.resume(); const tone = context.createOscillator(), gain = context.createGain();
      tone.frequency.value = 440; gain.gain.setValueAtTime(0.08, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + .5);
      tone.connect(gain).connect(context.destination); tone.start(); tone.stop(context.currentTime + .5); tone.onended = () => { void context.close(); if (audioTest.current === context) audioTest.current = null; };
    });
  }
  const openPopup = (kind: 'more' | 'reactions' | 'recording', anchor: HTMLElement) => setPopup(current => current?.kind === kind ? null : { kind, anchor });
  async function action(fn: () => Promise<unknown>) {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try { await fn(); render(value => value + 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not complete that action. Try again.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function leave(end: boolean) {
    if (boardUnsaved && !window.confirm('Some whiteboard changes are not saved. Leave anyway and discard those changes?')) return;
    await action(async () => { if(!await localRecording.prepareLeave())return; if (end) await meetingRequest(`/${meeting.id}/end`, {}); exiting.current = true; await room.disconnect(); releaseNavigation.current?.(); onExit(end); if (leavingPage.current) onLeavePage(); });
  }
  async function decide(principalId: string, choice: 'admit' | 'reject') {
    await action(async () => { await meetingRequest(`/${meeting.id}/decide`, { principalId, action: choice }); setWaiting(previous => principalId === 'all' ? [] : previous.filter(item => item.principalId !== principalId)); });
  }
  const moderate = (actionName: string, target?: string) => action(() => meetingRequest(`/${meeting.id}/collaboration/moderate`, { action: actionName, target }));
  async function send() {
    if (!draft.trim() || sendLock.current) return; sendLock.current = true; setSending(true);
    try { await collaboration.command({ kind: 'chat', text: draft.trim() }); setDraft(''); setError(''); followChat.current = true; chatList.current?.scrollTo({ top: chatList.current.scrollHeight, behavior: 'instant' }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Message not sent. Your draft is saved; try again.'); }
    finally { sendLock.current = false; setSending(false); }
  }
  function savePrefs(next: MediaPreferences) { setPrefs(next); try { localStorage.setItem('meetivox.media', JSON.stringify(next)); } catch {} }
  async function switchDevice(kind: MediaDeviceKind, value: string) {
    await action(async () => { const success = await room.switchActiveDevice(kind, value || 'default'); if (!success) throw new Error('The device could not be selected. Try another device.'); savePrefs({ ...prefs, [kind === 'videoinput' ? 'cameraId' : kind === 'audioinput' ? 'microphoneId' : 'speakerId']: value }); });
  }
  async function copyInvite() { await action(async () => { await navigator.clipboard.writeText(shareUrl(meeting.id)); setCopied(true); }); }
  const people: Participant[] = [local, ...room.remoteParticipants.values()];
  const resolved=resolveRoomLayout(people,local.identity,hideSelf,layout,pinned,state?.spotlightTarget,activeSpeaker);
  const {visible,focusId,spotlightId}=resolved;
  const speakingIds=people.filter(p=>p.isSpeaking).map(p=>p.identity).join('|');
  useEffect(()=>{
    const speaker=speakingIds.split('|')[0];
    if(!speaker||speaker===activeSpeaker)return;
    const timer=setTimeout(()=>setActiveSpeaker(speaker),1200);return()=>clearTimeout(timer);
  },[speakingIds,activeSpeaker]);
  const previousSpotlight=useRef<string|null|undefined>(undefined);
  useEffect(()=>{if(state?.spotlightTarget&&state.spotlightTarget!==previousSpotlight.current)setStage('video');previousSpotlight.current=state?.spotlightTarget;},[state?.spotlightTarget]);
  const sharing = people.flatMap(person => [...person.videoTrackPublications.values()].filter(publication => publication.source === Track.Source.ScreenShare && publication.track).map(publication => ({ person, track: publication.track! })));
  const selectedShare = sharing.find(item => item.person.identity === pinned) || sharing[0];
  const [boardOpened, setBoardOpened] = useState(false); const previousStage = useRef('');
  useEffect(() => { if (state?.stage === 'board' && previousStage.current !== 'board') { if (window.matchMedia('(max-width: 760px)').matches) setStrip(false); setBoardOpened(true); setStage('board'); } previousStage.current = state?.stage || ''; }, [state?.stage]);
  const openBoard = () => { setStrip(false); setBoardOpened(true); setStage('board'); setModal(null); setPopup(null); };
  const toggleBoard = () => { if (stage === 'board') { setStage('video'); setPopup(null); } else openBoard(); };
  const focusBoard = () => { openBoard(); setPanel(null); }; 
  const previousShares = useRef(0);
  useEffect(() => { if (sharing.length && !previousShares.current) setStage(current => current === 'board' ? current : 'screen'); if (!sharing.length) setStage(current => current === 'screen' ? 'video' : current); previousShares.current = sharing.length; }, [sharing.length]);
  const elapsedText = meetingDuration(meeting.startedAt, now);
  let noticeKey = meeting.recordingNoticeAt || ''; try { noticeKey = JSON.parse(room.metadata || '{}').recordingNoticeAt || noticeKey; } catch {}
  const announced = !!noticeKey;
  useEffect(() => {
    setNoticeDismissed(room.isRecording);
    const timer = setTimeout(() => setNoticeDismissed(true), 12000);
    return () => clearTimeout(timer);
  }, [noticeKey, room.isRecording]);
  const unmute = state?.unmuteRequests[local.identity];
  const tile = (person: Participant) => {
    const camera = person.getTrackPublication(Track.Source.Camera)?.track; const isLocal = person === local;
    const identity = participantDisplay(person.name);
    const reaction = state?.reactions[person.identity];
    return <article className={`room-tile ${person.isSpeaking ? 'is-speaking' : ''} ${focusId === person.identity ? 'is-layout-focus' : ''}`} style={stage==='video'&&resolved.mode==='sidebar'&&focusId===person.identity?{gridRow:`span ${Math.max(1,visible.length-1)}`}:undefined} key={person.identity} data-participant={person.identity} aria-label={`${person.name || 'Participant'}${isLocal ? ', you' : ''}`}>
      {camera && !camera.isMuted ? <Media track={camera} local={isLocal} mirror={prefs.mirror} speakerId={prefs.speakerId} /> : <div className="room-camera-off"><div className="room-avatar" aria-hidden="true">{identity.initials}</div></div>}
      {!person.isMicrophoneEnabled && <span className="tile-muted" role="img" aria-label="Microphone muted"><OffIcon /></span>}
      <div className="tile-caption"><div className="tile-identity"><span>{callName(identity.name)}{isLocal && <small> (you)</small>}</span>{identity.secondary && <small>{identity.secondary}</small>}</div>{person.isSpeaking && <span className="tile-speaking" aria-label="Speaking"><i /><i /><i /></span>}{state?.hands[person.identity] && <Hand size={16} aria-label="Hand raised" />}</div>
      {['poor', 'lost'].includes(person.connectionQuality) && <span className="tile-quality">{person.connectionQuality === 'lost' ? 'Connection lost' : 'Weak connection'}</span>}
      {reaction && reaction.until > now && <span className="tile-reaction" role="img" aria-label={reaction.value}>{reactionSymbols[reaction.value]}</span>}
    </article>;
  };
  return <div className={`meeting-room ${expanded ? 'room-expanded' : ''}`} ref={container}>
    <div className="room-header-region">
      <header className="room-topbar">
        <div className="room-title"><time aria-label="Current local time" dateTime={new Date(now).toISOString()}>{new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><span className="room-title-divider" aria-hidden="true">|</span><h1 title={meeting.title}>{meeting.title}</h1><button title="Meeting information" aria-label="Meeting information" aria-haspopup="dialog" aria-expanded={modal === 'info'} onClick={() => setModal('info')}><Info size={19} /></button></div>
        {localRecording.active && <span className="room-recording" role="status">Local recording: {localRecording.state}</span>}
        {room.isRecording && <span className="room-recording" role="status"><i /><span>Recording</span></span>}
        <button className="room-participant-chip" title={`${people.length} ${people.length === 1 ? 'participant' : 'participants'}${waiting.length ? ` · ${waiting.length} waiting` : ''}`} aria-label={`Show participants (${people.length})`} aria-expanded={panel === 'people'} onClick={() => setPanel(panel === 'people' ? null : 'people')}><span className="person-avatar" aria-hidden="true">{participantDisplay(local.name).initials}</span><span>{people.length}</span>{waiting.length > 0 && <b className="room-badge" aria-label={`${waiting.length} waiting for admission`}>{waiting.length}</b>}</button>
      </header>
      <div className="room-layout-controls"><label htmlFor="room-layout">Your layout</label><select id="room-layout" value={layout} onChange={e=>{if(isRoomLayout(e.target.value))chooseLayout(e.target.value);}}><option value="grid">Grid</option><option value="speaker">Speaker</option><option value="sidebar">Sidebar</option></select>
        {spotlightId?<span role="status">Host spotlight: {participantDisplay(people.find(p=>p.identity===spotlightId)?.name || 'Participant').name}</span>:<span>{pinned&&focusId?'Pinned for you':stage==='video'?'Applies to your view':'Applies to participant videos'}</span>}
        {meeting.isHost&&state?.spotlightTarget&&<button disabled={busy} onClick={()=>action(()=>collaboration.command({kind:'spotlight',target:null}))}>Clear spotlight</button>}
        {spotlightId&&stage!=='video'&&<button onClick={()=>setStage('video')}>View spotlight</button>}
      </div>
      <div className="room-notices" aria-live="polite">
        {room.state !== 'connected' && <div role="status">{room.state === 'reconnecting' || room.state === 'signalReconnecting' ? 'Reconnecting to the meeting…' : `Connection: ${room.state}`}</div>}
        {error && <div role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
        {collaboration.error && <div role="alert">Shared tools: {collaboration.error}<button onClick={() => collaboration.refresh()}>Retry</button></div>}
        {localRecording.notices.map((name,index)=><div key={index} role="status">{name}</div>)}
        {(recording.error || recording.statusError || recording.recording?.status === 'FAILED') && <div role="alert">{recording.error || recording.statusError || 'Recording failed. Your meeting is still connected.'}<button onClick={event => openPopup('recording', event.currentTarget)}>Recording details</button></div>}
        {!room.isRecording && ['STARTING','PROCESSING'].includes(recording.recording?.status || '') && <div role="status">{recording.recording?.status === 'STARTING' ? 'Starting recording…' : 'Recording is processing…'}</div>}
        {announced && !room.isRecording && !recording.error && recording.recording?.status !== 'FAILED' && !noticeDismissed && <div>The host announced recording.<button aria-label="Dismiss recording notice" onClick={() => setNoticeDismissed(true)}><X size={16} /></button></div>}
        {!room.canPlaybackAudio && computerAudio && <div><button onClick={() => action(() => room.startAudio())}>Enable meeting sound</button></div>}
        {unmute && unmute !== dismissedUnmute && <div>The host asked you to unmute.<button disabled={busy} onClick={() => action(async () => { if (!computerAudio) { await room.startAudio(); setComputerAudio(true); } await local.setMicrophoneEnabled(true); setDismissedUnmute(unmute); })}>Unmute</button><button onClick={() => setDismissedUnmute(unmute)}>Keep muted</button></div>}
      </div>
    </div>
    <div className={`room-body ${panel ? 'with-panel' : ''}`}>
      <main className={`room-stage ${stage !== 'video' ? 'presentation-stage' : ''} ${strip ? 'with-filmstrip' : ''}`}>
        <div className="room-stage-content">
          {boardOpened && <Whiteboard meetingId={meeting.id} room={room} collaboration={collaboration} visible={stage === 'board'} onUnsavedChange={setBoardUnsaved} />}
          {stage === 'screen' && selectedShare ? <div className="room-presentation"><Media track={selectedShare.track} local={selectedShare.person === local} mirror={false} speakerId={prefs.speakerId} /><span>{selectedShare.person.name || 'Participant'} is presenting</span></div> : stage === 'video' && <div className="room-grid" data-layout={resolved.mode} data-focus={!!focusId} data-count={Math.min(visible.length, 7)}>{visible.length ? [...visible].sort((a,b) => Number(b.identity === focusId) - Number(a.identity === focusId)).map(tile) : <div className="room-empty">Your self-view is hidden.<button onClick={() => setHideSelf(false)}>Show self-view</button></div>}</div>}
        </div>
        {stage !== 'video' && strip && <aside className={`room-filmstrip ${thumbnailCorner ? 'filmstrip-left' : ''}`} aria-label="Video thumbnails"><div className="filmstrip-actions"><button aria-label="Move video thumbnail" title="Move thumbnail to other corner" onClick={() => setThumbnailCorner(!thumbnailCorner)}><PanelRight size={16} /></button><button aria-label="Hide video thumbnails" title="Hide video thumbnails" onClick={() => setStrip(false)}><X size={16} /></button></div>{visible.map(tile)}</aside>}
      </main>
      {panel && <aside className="room-panel" aria-label={panel === 'people' ? 'Participants' : 'Meeting chat'}><div className="room-panel-heading"><h2>{panel === 'people' ? `Participants (${people.length})` : 'Meeting chat'}</h2><button aria-label="Close panel" title="Close panel" onClick={() => setPanel(null)}><X size={20} /></button></div>
        {panel === 'people' ? <div className="room-panel-scroll">
          {meeting.isHost && <section className="room-waiting"><h3>Waiting room · {waiting.length}</h3>{admissionError && <p role="alert">{admissionError}</p>}{waiting.length > 1 && <button disabled={busy} onClick={() => decide('all', 'admit')}>Admit all</button>}{waiting.map(person => <div key={person.principalId}><strong>{person.displayName}</strong><div><button disabled={busy} onClick={() => decide(person.principalId, 'admit')}>Admit</button><button disabled={busy} onClick={() => decide(person.principalId, 'reject')}>Reject</button></div></div>)}</section>}
          {people.map(person => <div className="room-person" key={person.identity}><div><span className="person-avatar">{participantDisplay(person.name).initials}</span><span className="person-name">{participantDisplay(person.name).name}{person === local && ' (you)'}{participantDisplay(person.name).secondary && <small>{participantDisplay(person.name).secondary}</small>}<small>{person.identity === collaboration.snapshot?.hostId || (person === local && meeting.isHost) ? 'Host' : 'Participant'}</small></span>{state?.hands[person.identity] && <Hand size={17} aria-label="Hand raised" />}{!person.isMicrophoneEnabled && <MicOff size={16} aria-label="Muted" />}</div><button className="person-pin-action" aria-pressed={pinned === person.identity} onClick={() => setPinned(pinned === person.identity ? '' : person.identity)}>{pinned === person.identity ? 'Unpin' : 'Pin for me'}</button>{meeting.isHost && <button disabled={busy || !state} aria-pressed={state?.spotlightTarget === person.identity} onClick={()=>action(()=>collaboration.command({kind:'spotlight',target:state?.spotlightTarget === person.identity?null:person.identity}))}>{state?.spotlightTarget === person.identity?'Remove spotlight':'Spotlight for everyone'}</button>}{meeting.isHost && person !== local && <details><summary>Manage participant</summary><button disabled={busy || !state} onClick={() => action(() => collaboration.command({ kind: 'permission', target: person.identity, allowed: !((state?.everyone || state?.editors.includes(person.identity)) && !state?.revoked?.includes(person.identity)) }))}>{((state?.everyone || state?.editors.includes(person.identity)) && !state?.revoked?.includes(person.identity)) ? 'Revoke drawing permission' : 'Allow drawing'}</button><button disabled={busy} onClick={() => moderate('mute', person.identity)}>Mute microphone</button><button disabled={busy || !state} onClick={() => action(() => collaboration.command({ kind: 'request-unmute', target: person.identity }))}>Request unmute</button><button disabled={busy} onClick={() => { if (window.confirm(`Remove ${person.name || 'this participant'}? They will not be able to rejoin this meeting.`)) void moderate('remove', person.identity); }}>Remove from meeting</button></details>}</div>)}
          {meeting.isHost && people.length > 1 && <button className="room-wide-button" disabled={busy} onClick={() => moderate('mute-all')}>Mute everyone else</button>}
        </div> : <><div className="room-messages" ref={chatList} onScroll={event => { const list = event.currentTarget; followChat.current = list.scrollHeight - list.scrollTop - list.clientHeight < 64; }} role="log" aria-label="Chat messages" aria-live="polite">{!state ? <p>Loading chat…</p> : !state.messages.length ? <div className="room-chat-empty"><MessageSquareText /><p>Start the conversation</p><small>Messages are shared with everyone in this meeting.</small></div> : state.messages.map(message => <article className={message.senderId === local.identity ? 'own-message' : ''} key={message.id}><header><strong>{message.sender}</strong><time dateTime={message.at}>{new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></header><p>{message.text}</p></article>)}<div ref={chatEnd} /></div><form className="room-chat-form" onSubmit={event => { event.preventDefault(); void send(); }}><label className="sr-only" htmlFor="meeting-message">Message everyone</label><textarea id="meeting-message" maxLength={2000} rows={1} placeholder="Message everyone" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} /><button type="submit" title="Send message" aria-label="Send message" disabled={sending || !draft.trim() || !state}><Send size={19} /></button></form></>}
      </aside>}
    </div>
    {computerAudio && [...room.remoteParticipants.values()].flatMap(person => [...person.audioTrackPublications.values()].filter(publication => publication.track).map(publication => <Media key={`${person.identity}-${publication.trackSid}`} track={publication.track!} local={false} mirror={false} speakerId={prefs.speakerId} />))}
    <footer className="room-toolbar" aria-label="Meeting controls"><div className="room-primary-controls">
      <div className="toolbar-media">
        <div className="room-control-group" data-muted={!local.isMicrophoneEnabled} data-disconnected={!computerAudio}><button data-call-shortcut="m" aria-keyshortcuts="M" disabled={busy || !computerAudio} title={computerAudio ? local.isMicrophoneEnabled ? 'Mute microphone (M)' : 'Unmute microphone (M)' : 'Meeting audio disconnected'} aria-label={computerAudio ? local.isMicrophoneEnabled ? 'Mute microphone' : 'Unmute microphone' : 'Meeting audio disconnected'} aria-pressed={local.isMicrophoneEnabled} onClick={() => action(() => local.setMicrophoneEnabled(!local.isMicrophoneEnabled, { deviceId: prefs.microphoneId || undefined, echoCancellation: prefs.echoCancellation, noiseSuppression: prefs.noiseSuppression }))}>{local.isMicrophoneEnabled ? <Mic /> : <OffIcon />}<span>{!computerAudio ? 'No audio' : local.isMicrophoneEnabled ? 'Mute' : 'Unmute'}</span></button><button className="device-chevron" title="Microphone and speaker settings" aria-label="Microphone and speaker settings" onClick={() => setModal('settings')}><ChevronDown size={14} /></button></div>
        <div className="room-control-group" data-muted={!local.isCameraEnabled}><button data-call-shortcut="v" aria-keyshortcuts="V" disabled={busy} title={local.isCameraEnabled ? 'Turn camera off (V)' : 'Turn camera on (V)'} aria-label={local.isCameraEnabled ? 'Stop video' : 'Start video'} aria-pressed={local.isCameraEnabled} onClick={() => action(() => local.setCameraEnabled(!local.isCameraEnabled, { deviceId: prefs.cameraId || undefined, resolution: { width: prefs.quality === '720' ? 1280 : 640, height: Number(prefs.quality) } }))}>{local.isCameraEnabled ? <Camera /> : <OffIcon camera />}<span>{local.isCameraEnabled ? 'Stop video' : 'Start video'}</span></button><button className="device-chevron" title="Camera settings" aria-label="Camera settings" onClick={() => setModal('settings')}><ChevronDown size={14} /></button></div>
      </div>
      <div className="toolbar-actions">
        <button className="room-whiteboard-control" aria-label="Whiteboard" title={stage === 'board' ? 'Close whiteboard' : 'Open whiteboard'} aria-pressed={stage === 'board'} onClick={toggleBoard}><PenLine className="filled-active-icon" /><span>Whiteboard</span></button>
        <button className="room-secondary-control" data-call-shortcut="h" aria-keyshortcuts="H" title={state?.hands[local.identity] ? 'Lower hand (H)' : 'Raise hand (H)'} aria-label={state?.hands[local.identity] ? 'Lower hand' : 'Raise hand'} disabled={busy || !state} aria-pressed={!!state?.hands[local.identity]} onClick={() => action(() => collaboration.command({ kind: 'hand', raised: !state?.hands[local.identity] }))}><Hand className="filled-active-icon" /><span>{state?.hands[local.identity] ? 'Lower hand' : 'Raise hand'}</span></button>
        <button className="room-secondary-control" title="Reactions" aria-label="Reactions" aria-haspopup="dialog" aria-expanded={popup?.kind === 'reactions'} onClick={event => openPopup('reactions', event.currentTarget)}><Smile /><span>Reactions</span></button>
        <button aria-label="More meeting options" title="More meeting options" aria-haspopup="dialog" aria-expanded={popup?.kind === 'more'} onClick={event => openPopup('more', event.currentTarget)}><MoreHorizontal /><span>More</span></button>
      </div>
      <button aria-label="Leave" title="Leave meeting" className="room-leave" onClick={() => setModal('leave')}><Phone /><span>Leave</span></button></div><div className="toolbar-panels" aria-label="Meeting panels">
        <button aria-label="Meeting details" title="Meeting details" aria-haspopup="dialog" aria-expanded={modal === 'info'} onClick={() => setModal('info')}><Info /><span>Info</span></button>
        <button aria-label="Chat" title="Chat" aria-expanded={panel === 'chat'} onClick={() => setPanel(panel === 'chat' ? null : 'chat')}><MessageSquareText className="room-chat-icon" /><span>Chat</span>{unread > 0 && <b className="room-badge">{unread > 99 ? '99+' : unread}</b>}</button>
      </div>
    </footer>
    {popup && <MeetingPopover compact={popup.kind === 'reactions'} anchor={popup.anchor} title={popup.kind === 'reactions' ? 'Reactions' : popup.kind === 'recording' ? 'Recording' : 'Meeting options'} onClose={() => setPopup(null)} className={popup.kind === 'reactions' ? 'reaction-popover' : ''}>
      {popup.kind === 'reactions' ? <div className="room-reactions">{Object.entries(reactionSymbols).map(([value,symbol]) => <button key={value} disabled={busy || !state} aria-label={value} onClick={() => action(async () => { await collaboration.command({ kind: 'reaction', value }); setPopup(null); })}>{symbol}</button>)}</div> : popup.kind === 'recording' ? <><RecordingActions control={recording} />{meeting.isHost && <LocalRecordingActions control={localRecording}/>}</> : <div className="room-options">
        <div className="menu-group">{sharing.length > 0 && <button onClick={() => { setStage(stage === 'screen' ? 'video' : 'screen'); setPopup(null); }}><MonitorUp size={18} />{stage === 'screen' ? 'Show participant videos' : 'View shared screen'}</button>}<button onClick={focusBoard}><Focus size={18} />Focus board</button>{stage !== 'video' && <button onClick={() => { setStrip(!strip); setPopup(null); }}><PanelRight size={18} />{strip ? 'Hide' : 'Show'} video thumbnails</button>}<button onClick={() => { setHideSelf(!hideSelf); setPopup(null); }}>{hideSelf ? 'Show' : 'Hide'} self-view</button><button aria-label={fullscreen || expanded ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={() => void toggleFullscreen()}><Maximize size={18} />{fullscreen || expanded ? 'Exit fullscreen' : 'Enter fullscreen'}</button></div>
        <div className="menu-group"><button disabled={busy} onClick={() => action(() => local.setScreenShareEnabled(!local.isScreenShareEnabled, { audio: true }))}><MonitorUp size={18} />{local.isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}</button><button onClick={() => { setPopup(null); setModal('settings'); }}><Settings2 size={18} />Device settings</button><button disabled={busy} onClick={() => action(async () => { if (computerAudio) await local.setMicrophoneEnabled(false); else await room.startAudio(); setComputerAudio(!computerAudio); savePrefs({ ...prefs, computerAudio: !computerAudio }); })}><Volume2 size={18} />{computerAudio ? 'Disconnect' : 'Connect'} meeting audio</button></div>
        <div className="menu-group narrow-menu-actions"><button className="mobile-whiteboard-action" onClick={toggleBoard}><PenLine size={18} />{stage === 'board' ? 'Close whiteboard' : 'Open whiteboard'}</button><button onClick={() => { setPanel('people'); setPopup(null); }}><Users size={18} />Participants ({people.length})</button><button onClick={() => { setPanel('chat'); setPopup(null); }}><MessageSquareText size={18} />Chat {unread > 0 ? `(${unread} unread)` : ''}</button><button disabled={busy || !state} onClick={() => action(() => collaboration.command({ kind: 'hand', raised: !state?.hands[local.identity] }))}><Hand size={18} />{state?.hands[local.identity] ? 'Lower' : 'Raise'} hand</button><div className="room-reactions">{Object.entries(reactionSymbols).map(([value,symbol]) => <button key={value} aria-label={value} disabled={busy || !state} onClick={() => action(async () => { await collaboration.command({ kind: 'reaction', value }); setPopup(null); })}>{symbol}</button>)}</div></div>
        {meeting.isHost && <div className="menu-group"><><RecordingActions control={recording} />{meeting.isHost && <LocalRecordingActions control={localRecording}/>}</><button className="room-danger-text" onClick={() => { setPopup(null); setModal('leave'); }}>End meeting for everyone…</button></div>}
      </div>}
    </MeetingPopover>}
    {modal && <Dialog title={{ settings: 'Camera and audio', info: 'Meeting information', leave: 'Leave meeting?' }[modal]} onClose={closeDialog} className="room-dialog">
      {modal === 'info' && <div className="room-dialog-content"><h3>{meeting.title}</h3>{meeting.hostName && <p>Hosted by {meeting.hostName}</p>}<p>Meeting duration: {elapsedText || 'Not available yet'}</p><p>{room.isRecording ? 'This meeting is being recorded.' : announced ? 'The host announced recording. Recording is not currently active.' : 'Recording is not currently active.'}</p><button onClick={copyInvite}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Link copied' : 'Copy invitation link'}</button><a href={`${meetingPath(meeting.id)}/notes`} target="_blank" rel="noopener noreferrer">Open meeting notes</a></div>}
      {modal === 'leave' && <div className="room-dialog-content"><p>{meeting.isHost ? 'Leave to keep the meeting open for people already here, or end it for everyone. New arrivals wait for you. An empty room closes after five minutes.' : 'You can return through Pre-Join if the meeting is still open and the host permits it.'}</p><button disabled={busy} onClick={closeDialog}>Stay in meeting</button><button disabled={busy} onClick={() => leave(false)}>Leave meeting</button>{meeting.isHost && <button className="room-danger" disabled={busy} onClick={() => { if (window.confirm('End this meeting for everyone? This cannot be undone.')) void leave(true); }}>End meeting for everyone</button>}</div>}
      {modal === 'settings' && <div className="room-dialog-content"><p>Choose devices for this call and your next Pre-Join.</p>{(['audioinput','videoinput','audiooutput'] as const).map(kind => <label key={kind}>{kind === 'audioinput' ? 'Microphone' : kind === 'videoinput' ? 'Camera' : 'Speaker'}<select disabled={busy || (kind === 'audiooutput' && !('setSinkId' in HTMLMediaElement.prototype))} value={kind === 'audioinput' ? prefs.microphoneId : kind === 'videoinput' ? prefs.cameraId : prefs.speakerId} onChange={event => switchDevice(kind,event.target.value)}><option value="">System default</option>{devices.filter(device => device.kind === kind).map((device,index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `${kind === 'videoinput' ? 'Camera' : 'Audio device'} ${index+1}`}</option>)}</select></label>)}{!('setSinkId' in HTMLMediaElement.prototype) && <p>Speaker selection is unavailable in this browser. Use your system audio settings.</p>}<button onClick={testSpeaker}><Volume2 size={17} />Test speaker</button><label className="room-switch-row"><span>Mirror my preview</span><button role="switch" aria-label="Mirror my preview" aria-checked={prefs.mirror} className="room-switch" onClick={() => savePrefs({ ...prefs, mirror: !prefs.mirror })}><i /></button></label><p>Mirroring only affects your preview. If a device is missing, allow camera/microphone access in browser settings and reconnect it. Screen audio depends on your browser and sharing choice.</p></div>}
    </Dialog>}
  </div>;
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { ConnectionState, DisconnectReason, Participant, Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, ScreenShare, Phone, Users, Circle, Square, Volume2, MessageSquareText, MessageCircleQuestion, ListChecks, ChevronDown, MoreVertical, Info, Settings, X, LogOut } from 'lucide-react';
import { LocalRecordingActions, useLocalRecording } from '../local-recording/LocalRecording';
import { WebinarEngagement, type WebinarEngagementPanel } from './WebinarEngagement';
import { BroadcastDeviceSettings } from './BroadcastDeviceSettings';
import type { WebinarInitialMedia } from './WebinarLobby';
import { MeetingOptionsMenu } from '../meeting/MeetingOptionsMenu';
import { participantDisplay } from '../meeting/participant-display';
import '../meeting/live-meeting.css';
import './broadcast-room.css';
import { Dialog } from '@/components/dashboard/Dialog';
import { JoinTicket, Webinar, WebinarError, webinarApi } from './webinar-api';

function Camera({track,muted=false,mirror=false}:{track:Track;muted?:boolean;mirror?:boolean}){const ref=useRef<HTMLVideoElement>(null);useEffect(()=>{const el=ref.current;if(!el)return;track.attach(el);return()=>{track.detach(el);};},[track]);return <video ref={ref} autoPlay playsInline muted={muted} style={mirror?{transform:'scaleX(-1)'}:undefined}/>;}
function BroadcastClock() {
 const [time,setTime]=useState('');
 useEffect(()=>{const tick=()=>setTime(new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}));tick();const timer=setInterval(tick,30000);return()=>clearInterval(timer);},[]);
 return <time suppressHydrationWarning>{time}</time>;
}

type Presence={items:{registrationId:string;displayName:string;email:string;state:string}[];count:number};
export function BroadcastRoom({webinar,initialTicket,host=false,onLeave,refreshTicket,accessToken,initialMedia}:{webinar:Webinar;initialTicket:JoinTicket;host?:boolean;initialMedia?:WebinarInitialMedia;accessToken?:string;onLeave:()=>void;refreshTicket?:()=>Promise<JoinTicket>}){
 const [engagement,setEngagement]=useState<WebinarEngagementPanel|null>(null);
 const [engagementRevision,setEngagementRevision]=useState(0);
 const [localPanel,setLocalPanel]=useState(false);
 const roomRef=useRef<Room|null>(null),audio=useRef<HTMLDivElement>(null),ticket=useRef(initialTicket),mounted=useRef(true);
 const [connection,setConnection]=useState<ConnectionState>(ConnectionState.Connecting),[version,setVersion]=useState(0),[error,setError]=useState(''),[actionBusy,setBusy]=useState(false),[ended,setEnded]=useState(false),[removed,setRemoved]=useState(false),[people,setPeople]=useState(false),[presence,setPresence]=useState<Presence>({items:[],count:0}),[recording,setRecording]=useState<string|null>(null),[hostAbsent,setHostAbsent]=useState(false),[endConfirm,setEndConfirm]=useState(false),[audioBlocked,setAudioBlocked]=useState(false),[settings,setSettings]=useState<'audioinput'|'videoinput'|null>(null);
 const [deviceBusy,setDeviceBusy]=useState(false);
 const busy=actionBusy||deviceBusy;
 const [info,setInfo]=useState(false),[options,setOptions]=useState(false);
 const optionsButton=useRef<HTMLButtonElement>(null);
 const chatButton=useRef<HTMLButtonElement>(null);
 const openEngagement=(panel:WebinarEngagementPanel)=>{setEngagement(panel);setPeople(false);};
 const closeEngagement=()=>{setEngagement(null);(engagement==='chat'?chatButton:optionsButton).current?.focus({preventScroll:true});};
 const mediaAtJoin=useRef(initialMedia);
 const refresh=useRef(refreshTicket);refresh.current=refreshTicket;
 useEffect(()=>{
  mounted.current=true;const prefs=mediaAtJoin.current?.preferences;
  const room=new Room({adaptiveStream:true,dynacast:true,disconnectOnPageLeave:true,
   audioCaptureDefaults:prefs?{deviceId:prefs.microphoneId||undefined,echoCancellation:prefs.echoCancellation,noiseSuppression:prefs.noiseSuppression}:undefined,
   videoCaptureDefaults:prefs?{deviceId:prefs.cameraId||undefined,facingMode:prefs.facing,resolution:{width:prefs.quality==='720'?1280:640,height:Number(prefs.quality)}}:undefined,
   audioOutput:{deviceId:prefs?.speakerId||'default'},
  });roomRef.current=room;let cancelled=false;
  const update=()=>setVersion(v=>v+1);
  const subscribe=(track:RemoteTrack)=>{if(track.kind===Track.Kind.Audio){const el=track.attach();el.autoplay=true;audio.current?.appendChild(el);}update();};
  const unsubscribe=(track:RemoteTrack)=>{track.detach().forEach(el=>el.remove());update();};
  const metadata=()=>{try{setHostAbsent(JSON.parse(room.metadata||'{}').hostAbsent===true);}catch{}};
  room.on(RoomEvent.ConnectionStateChanged,setConnection).on(RoomEvent.ParticipantConnected,update).on(RoomEvent.ParticipantDisconnected,update).on(RoomEvent.TrackSubscribed,subscribe).on(RoomEvent.TrackUnsubscribed,unsubscribe).on(RoomEvent.TrackMuted,update).on(RoomEvent.TrackUnmuted,update).on(RoomEvent.LocalTrackPublished,update).on(RoomEvent.LocalTrackUnpublished,update).on(RoomEvent.RoomMetadataChanged,metadata).on(RoomEvent.DataReceived,(_payload,participant,_kind,topic)=>{if(topic==='meetivox-webinar-engagement-v1'&&participant?.identity!==room.localParticipant.identity)setEngagementRevision(revision=>revision+1);}).on(RoomEvent.AudioPlaybackStatusChanged,()=>setAudioBlocked(!room.canPlaybackAudio)).on(RoomEvent.Disconnected,reason=>{if(cancelled)return;if(reason===DisconnectReason.PARTICIPANT_REMOVED){setRemoved(true);setError('Your connection was removed or replaced.');}else if(reason===DisconnectReason.ROOM_DELETED){setError('The broadcast connection closed. Reconnect when the host is available.');}else setError('The connection was interrupted. Reconnect when you are ready.');});
  void room.connect(ticket.current.serverUrl,ticket.current.token).then(async()=>{
   if(cancelled){void room.disconnect();return;}metadata();update();setAudioBlocked(!room.canPlaybackAudio);
   // Only hosts who explicitly enabled a device in the lobby publish it.
   if(host&&mediaAtJoin.current){
    setBusy(true);
    const results=await Promise.allSettled([
     mediaAtJoin.current.audioEnabled?room.localParticipant.setMicrophoneEnabled(true):Promise.resolve(),
     mediaAtJoin.current.videoEnabled?room.localParticipant.setCameraEnabled(true):Promise.resolve(),
    ]);
    if(cancelled){await room.disconnect(true);return;}
    setBusy(false);
    if(results.some(result=>result.status==='rejected'))setError('You’re connected, but a device could not be enabled. Check its permissions, then use the microphone or camera button to try again.');
    update();
   }
  }).catch(()=>{if(!cancelled)setError('Could not connect to the broadcast. Please retry.');});
  return()=>{cancelled=true;mounted.current=false;room.removeAllListeners();void room.disconnect(true);audio.current?.replaceChildren();roomRef.current=null;};
 },[]);
 useEffect(()=>{let stopped=false,timer:ReturnType<typeof setTimeout>;async function poll(){try{
  const status=await webinarApi<Webinar>(`public/webinars/${webinar.slug}/status`);if(stopped)return;setRecording(status.recordingStatus||null);setHostAbsent(!!status.hostDisconnected);
  if(['ENDED','CANCELLED'].includes(status.status)){setEnded(true);void roomRef.current?.disconnect(true);if(!host)sessionStorage.removeItem(`webinar:${webinar.slug}`);}
  if(host){const result=await webinarApi<Presence>(`webinars/${webinar.id}/presence`);if(!stopped)setPresence(result);}
 }catch{if(!stopped)setError('Webinar status could not be refreshed. Your existing connection is unchanged.');}finally{if(!stopped)timer=setTimeout(()=>void poll(),5000);}}void poll();return()=>{stopped=true;clearTimeout(timer);};},[webinar.id,webinar.slug,host]);
 const run=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setError('');try{await fn();setVersion(v=>v+1);}catch(e){setError(e instanceof WebinarError?e.message:'This action could not be completed. Check device permissions or your connection, then retry.');}finally{if(mounted.current)setBusy(false);}};
 const reconnect=()=>run(async()=>{const next=host?await webinarApi<JoinTicket>(`webinars/${webinar.id}/host-token`,'POST',{}):await refresh.current!();ticket.current=next;await roomRef.current!.connect(next.serverUrl,next.token);setRemoved(false);setEnded(false);});
 const localRecording=useLocalRecording(roomRef.current,webinar.title,host);
 const leaveLocal=async()=>{if(await localRecording.prepareLeave())onLeave();};
 const room=roomRef.current,local=room?.localParticipant;
 const participants:Participant[]=room?[room.localParticipant,...room.remoteParticipants.values()]:[];
 const presenter=host?local:participants.find(p=>!p.isLocal&&p.identity.startsWith('host:'));
 const share=presenter?.getTrackPublication(Track.Source.ScreenShare),camera=presenter?.getTrackPublication(Track.Source.Camera);
 const showingShare=!!(share?.track&&!share.isMuted);
 const shown=showingShare?share!.track:camera?.track&&!camera.isMuted?camera.track:null;
 const mic=local?.isMicrophoneEnabled||false,cam=local?.isCameraEnabled||false,sharing=local?.isScreenShareEnabled||false;
 const connected=connection===ConnectionState.Connected;
 const identity=participantDisplay(presenter?.name||webinar.hostName||'Your host');
 const unavailable=ended||removed;
 const openDevices=(kind:'audioinput'|'videoinput'='audioinput')=>{setOptions(false);setSettings(kind);};
 const connectionLabel=connected?'Connected':connection===ConnectionState.Reconnecting?'Reconnecting…':connection===ConnectionState.Connecting?'Connecting…':'Disconnected';
 void version;
 return <main id="main" className="meeting-room wb-broadcast">
  <div className="room-header-region">
   <header className="room-topbar">
    <div className="room-title">
     <BroadcastClock/><span className="room-title-divider" aria-hidden="true">|</span>
     <h1 title={webinar.title}>{webinar.title}</h1>
     <button type="button" aria-label="Webinar information" title="Webinar information" aria-haspopup="dialog" onClick={()=>setInfo(true)}><Info size={20}/></button>
    </div>
    <div className="room-topbar-actions">
     {recording&&<span className="room-recording" role="status">{recording==='RECORDING'?<><i/> Recording</>:recording==='STARTING'?'Recording starting…':recording==='PROCESSING'?'Recording processing':recording==='FAILED'?'Recording failed':null}</span>}
     {host&&!unavailable&&<button className="room-record-control" data-recording={localRecording.active} onClick={()=>setLocalPanel(true)} aria-haspopup="dialog" title="Record video"><span className="record-dot"/><span className="wb-record-label">{localRecording.active?'Recording':'Record video'}</span></button>}
     {host&&!unavailable&&<button className="room-participant-chip" aria-label={`${presence.count} attendees`} title="Attendees" aria-expanded={people} onClick={()=>{setPeople(p=>!p);setEngagement(null);}}><span className="person-avatar" aria-hidden="true">{identity.initials}</span><Users size={16}/><span>{presence.count}</span></button>}
    </div>
   </header>
   <div className="room-notices" aria-live="polite">
    {!connected&&!unavailable&&<div role="status">{connectionLabel}</div>}
    {webinar.recordingEnabled&&<div>{recording==='RECORDING'?'This webinar is being recorded.':recording==='FAILED'?'The webinar recording could not be completed.':'This webinar may be recorded.'}</div>}
    {localRecording.active&&<div role="status">Local recording: {localRecording.state}</div>}
    {localRecording.notices.map((name,index)=><div key={index} role="status">{name}</div>)}
    {error&&<div role="alert">{error}{!connected&&!unavailable&&<button disabled={busy} onClick={()=>void reconnect()}>Reconnect</button>}</div>}
    {audioBlocked&&!unavailable&&<div><Volume2 size={16}/> Your browser paused the webinar audio.<button onClick={()=>void run(()=>roomRef.current!.startAudio())}>Enable audio</button></div>}
    {hostAbsent&&!host&&!unavailable&&<div role="status">Your host disconnected. Waiting for them to return.</div>}
   </div>
  </div>
  <div className="room-body wb-broadcast-body">
   <section className="wb-stage-viewport" aria-label="Host presentation">
    <div className={`room-tile wb-broadcast-stage ${showingShare?'is-presentation':''}`}>
     {unavailable?<div className="wb-stage-empty"><h2>{removed?'You are no longer connected':'The webinar has closed'}</h2><p>{removed?'Use your email link to check whether access is still available.':'Return to the event page for any published replay.'}</p><button onClick={()=>void leaveLocal()}>Return to event</button></div>:<>
      {shown?<div className="room-media"><Camera track={shown} muted={host} mirror={host&&!showingShare}/></div>:<div className="room-camera-off"><span className="room-avatar" aria-hidden="true">{identity.initials}</span></div>}
      {!presenter?.isMicrophoneEnabled&&<span className="tile-muted" title="Microphone off" aria-label="Host microphone is off"><MicOff size={18}/></span>}
      <div className="tile-caption"><div className="tile-identity"><span>{identity.name}{host?' (you)':''}</span><small>{showingShare?'Presenting':identity.secondary||'Host'}</small></div></div>
      {!host&&!shown&&!hostAbsent&&<span className="wb-stage-waiting" role="status">Waiting for your host’s video</span>}
     </>}
    </div>
   </section>
   {!unavailable&&<WebinarEngagement webinar={webinar} host={host} accessToken={accessToken} connected={connected} panel={engagement} revision={engagementRevision} onClose={closeEngagement}/>}
   {people&&host&&!unavailable&&<aside className="room-panel wb-live-people" aria-label="Attendees">
    <div className="room-panel-heading"><h2>Attendees</h2><button onClick={()=>setPeople(false)} aria-label="Close attendees"><X size={20}/></button></div>
    <div className="room-panel-scroll"><p className="wb-people-count">{presence.count} connected · {presence.items.filter(p=>p.state==='RESERVED').length} connecting</p>
     {presence.items.length===0?<p className="wb-people-empty">Attendees will appear here when they join.</p>:<ul>{presence.items.map(p=><li className="room-person" key={p.registrationId}><div><span className="person-avatar" aria-hidden="true">{participantDisplay(p.displayName).initials}</span><span className="person-name">{p.displayName||'Attendee'}<small>{p.email}</small></span></div><button className="room-danger-text" disabled={busy} onClick={()=>{if(window.confirm('Remove this attendee and revoke their access link?'))void run(()=>webinarApi(`webinars/${webinar.id}/remove`,'POST',{registrationId:p.registrationId}));}}>Remove attendee</button></li>)}</ul>}
    </div>
   </aside>}
  </div>
  <div ref={audio} hidden/>
  <footer className="room-toolbar wb-broadcast-toolbar">
   {!host&&!unavailable&&<span className="wb-viewer-label"><Volume2 size={16}/> You’re watching · Camera and mic off</span>}
   <div className="room-primary-controls">
    {host&&!unavailable&&<>
     <div className="toolbar-media">
      <div className="room-control-group" data-muted={!mic}>
       <button disabled={busy||!connected} aria-label={mic?'Mute microphone':'Enable microphone'} title={mic?'Mute microphone':'Enable microphone'} aria-pressed={mic} onClick={()=>void run(()=>local!.setMicrophoneEnabled(!mic))}>{mic?<Mic/>:<MicOff/>}</button>
       <button className="device-chevron" disabled={busy||!connected} aria-label="Microphone settings" title="Microphone settings" aria-haspopup="dialog" onClick={()=>openDevices('audioinput')}><ChevronDown/></button>
      </div>
      <div className="room-control-group" data-muted={!cam}>
       <button disabled={busy||!connected} aria-label={cam?'Turn camera off':'Turn camera on'} title={cam?'Turn camera off':'Turn camera on'} aria-pressed={cam} onClick={()=>void run(()=>local!.setCameraEnabled(!cam))}>{cam?<Video/>:<VideoOff/>}</button>
       <button className="device-chevron" disabled={busy||!connected} aria-label="Camera settings" title="Camera settings" aria-haspopup="dialog" onClick={()=>openDevices('videoinput')}><ChevronDown/></button>
      </div>
     </div>
     <button className="wb-share-control" disabled={busy||!connected} aria-pressed={sharing} title={sharing?'Stop sharing':'Share presentation'} aria-label={sharing?'Stop sharing':'Share presentation'} onClick={()=>void run(()=>local!.setScreenShareEnabled(!sharing,{audio:true}))}><ScreenShare/></button>
    </>}
    {!unavailable&&<button ref={optionsButton} aria-label="More options" title="More options" aria-haspopup="menu" aria-expanded={options} aria-controls="webinar-options-menu" onClick={()=>setOptions(v=>!v)}><MoreVertical/></button>}
    <button className="room-leave" onClick={()=>void leaveLocal()} aria-label="Leave webinar" title="Leave webinar"><Phone/></button>
   </div>
   {!unavailable&&<div className="toolbar-panels"><button aria-label="Webinar information" title="Webinar information" aria-haspopup="dialog" onClick={()=>setInfo(true)}><Info/></button><button ref={chatButton} aria-label="Chat" title="Chat" aria-expanded={engagement==='chat'} aria-controls="webinar-chat-panel" onClick={()=>{if(engagement==='chat')closeEngagement();else openEngagement('chat');}}><MessageSquareText className="room-chat-icon"/></button></div>}
  </footer>
  <MeetingOptionsMenu anchor={optionsButton.current} open={options&&!unavailable} onClose={()=>setOptions(false)} id="webinar-options-menu" label="Webinar options">
   {host&&<div className="menu-group">
    <button role="menuitem" disabled={busy||!connected} onClick={()=>openDevices()}><Settings/> Device settings</button>
    <button role="menuitem" disabled={busy||!connected} onClick={()=>void run(()=>local!.setScreenShareEnabled(!sharing,{audio:true}))}><ScreenShare/> {sharing?'Stop sharing':'Share presentation'}</button>
    <button role="menuitem" onClick={()=>setLocalPanel(true)}><Circle/> {localRecording.active?'Manage local recording':'Record video'}</button>
    {webinar.recordingEnabled&&<button role="menuitem" disabled={busy||!connected||['STARTING','PROCESSING','READY','FAILED'].includes(recording||'')} onClick={()=>void run(()=>webinarApi(`webinars/${webinar.id}/recording/${recording==='RECORDING'?'stop':'start'}`,'POST',{}))}>{recording==='RECORDING'?<Square/>:<Circle/>} {recording==='RECORDING'?'Stop cloud recording':'Record to cloud'}</button>}
   </div>}
   <div className="menu-group"><button role="menuitem" onClick={()=>setInfo(true)}><Info/> Webinar information</button><button role="menuitem" aria-expanded={engagement==='questions'} aria-controls="webinar-questions-panel" onClick={()=>openEngagement('questions')}><MessageCircleQuestion/> Q&A</button><button role="menuitem" aria-expanded={engagement==='polls'} aria-controls="webinar-polls-panel" onClick={()=>openEngagement('polls')}><ListChecks/> Polls</button>{host&&<button role="menuitem" onClick={()=>{setPeople(true);setEngagement(null);}}><Users/> Attendees</button>}</div>
   {host&&<div className="menu-group"><button role="menuitem" className="room-danger-text" disabled={busy} onClick={()=>setEndConfirm(true)}><LogOut/> End for everyone</button></div>}
  </MeetingOptionsMenu>
  {info&&<Dialog title="Webinar information" className="wb-live-dialog room-dialog" onClose={()=>setInfo(false)}><dl className="wb-info-list"><div><dt>Webinar</dt><dd>{webinar.title}</dd></div><div><dt>Host</dt><dd>{identity.name}</dd></div><div><dt>Connection</dt><dd>{unavailable?'Closed':connectionLabel}</dd></div><div><dt>Your role</dt><dd>{host?'Host':'Attendee — your camera and microphone are off'}</dd></div></dl>{webinar.description&&<p>{webinar.description}</p>}</Dialog>}
  {localPanel&&host&&<Dialog title="Record video" className="wb-live-dialog room-dialog" onClose={()=>setLocalPanel(false)}><LocalRecordingActions control={localRecording}/></Dialog>}
  {endConfirm&&<Dialog title="End webinar for everyone?" className="wb-live-dialog room-dialog" onClose={()=>setEndConfirm(false)}><p>Recording will stop and all attendees will disconnect. This webinar cannot be restarted.</p><div className="wb-dialog-actions"><button onClick={()=>setEndConfirm(false)}>Keep webinar open</button><button className="wb-end-button" disabled={busy} onClick={()=>void run(async()=>{if(!await localRecording.prepareLeave())return;await webinarApi(`webinars/${webinar.id}/end`,'POST',{});setEndConfirm(false);onLeave();})}>End webinar</button></div></Dialog>}
  {host&&room&&<BroadcastDeviceSettings room={room} initialKind={settings} disabled={actionBusy||!connected||unavailable} onClose={()=>setSettings(null)} onPendingChange={setDeviceBusy}/>}
 </main>;
}

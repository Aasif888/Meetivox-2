'use client';

import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type RemoteParticipant } from 'livekit-client';
import { participantDisplay } from '@/components/meeting/participant-display';
import './recording-renderer.css';

function Media({track}:{track:Track}) {
  const container=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const element=track.attach(); element.autoplay=true;
    if(element instanceof HTMLVideoElement){element.playsInline=true;element.muted=true;}
    container.current?.appendChild(element);
    return()=>{track.detach(element);element.remove();};
  },[track]);
  return <div ref={container} className={track.kind===Track.Kind.Audio?'capture-audio':'capture-video'}/>;
}

export function RecordingStage({participants}:{participants:RemoteParticipant[]}) {
  // Membership drives tiles, not camera publications: camera-off users remain.
  // Subscription events, reconnects and new publications all rebuild this list.
  const people=participants.filter(p=>p.kind!==2 && p.kind!==4 && !p.permissions?.recorder);
  const shares=people.flatMap(p=>[...p.videoTrackPublications.values()].filter(t=>t.source===Track.Source.ScreenShare&&t.track&&!t.isMuted).map(t=>({p,track:t.track!})));
  const columns=Math.max(1,Math.ceil(Math.sqrt(people.length*(shares.length?0.5:16/9))));
  return <main id="main" className={`capture-stage ${shares.length?'capture-presenting':''}`}>
    {shares.length>0&&<section className="capture-shares" style={{gridTemplateColumns:`repeat(${Math.ceil(Math.sqrt(shares.length))},minmax(0,1fr))`}}>{shares.map(({p,track})=><div className="capture-share" key={track.sid}><Media track={track}/><span>{participantDisplay(p.name).name} · Presentation</span></div>)}</section>}
    <section className="capture-grid" style={{gridTemplateColumns:`repeat(${columns},minmax(0,1fr))`,gridTemplateRows:`repeat(${Math.max(1,Math.ceil(people.length/columns))},minmax(0,1fr))`}}>
      {people.map(p=>{const camera=p.getTrackPublication(Track.Source.Camera),name=participantDisplay(p.name);return <article key={p.identity} className={`capture-person ${p.isSpeaking?'capture-speaking':''}`} data-participant={p.identity}>
        {camera?.track&&!camera.isMuted?<Media track={camera.track}/>:<div className="capture-avatar">{name.initials}</div>}
        <div className="capture-name">{name.name}{!p.isMicrophoneEnabled&&<span aria-label="Microphone muted"> · Muted</span>}</div>
      </article>;})}
      {!people.length&&<div className="capture-waiting">Waiting for participants</div>}
    </section>
    {/* Audio is independent of layout, camera state, pinning and presentation. */}
    {people.flatMap(p=>[...p.audioTrackPublications.values()].filter(t=>t.track).map(t=><Media key={`${p.identity}:${t.trackSid}`} track={t.track!}/>))}
  </main>;
}

export default function RecordingRenderer(){
  const [participants,setParticipants]=useState<RemoteParticipant[]>([]),[failure,setFailure]=useState('');
  const params=useRef<{url:string;token:string}|null>(null);
  useEffect(()=>{
    if(!params.current){const query=new URLSearchParams(location.search);params.current={url:query.get('url')||'',token:query.get('token')||''};history.replaceState(null,'',location.pathname);}
    const {url,token}=params.current;
    if(!/^wss:\/\//.test(url)||!token){setFailure('A server-issued recording connection is required.');return;}
    const room=new Room({adaptiveStream:false,dynacast:false});
    let disposed=false,started=false,ended=false,timer:ReturnType<typeof setInterval>|undefined;
    const sync=()=>setParticipants([...room.remoteParticipants.values()]);
    // These exact, content-free signals are LiveKit's documented template API.
    const end=()=>{if(started&&!ended&&!disposed){ended=true;console.log('END_RECORDING');}};
    const events=[RoomEvent.ParticipantConnected,RoomEvent.ParticipantDisconnected,RoomEvent.TrackSubscribed,RoomEvent.TrackUnsubscribed,RoomEvent.TrackPublished,RoomEvent.TrackUnpublished,RoomEvent.TrackMuted,RoomEvent.TrackUnmuted,RoomEvent.ParticipantNameChanged,RoomEvent.ActiveSpeakersChanged,RoomEvent.Reconnected];
    events.forEach(event=>room.on(event,sync));room.on(RoomEvent.Disconnected,end);
    void room.connect(url,token,{autoSubscribe:true}).then(async()=>{
      if(disposed){await room.disconnect();return;}
      sync();await room.startAudio();
      const readyAt=Date.now();
      timer=setInterval(()=>{
        if(disposed||started)return;
        // Give subscribed cameras a chance to paint, but permit an all-muted,
        // camera-off room to start rather than waiting forever for media.
        const videos=[...document.querySelectorAll<HTMLVideoElement>('.capture-stage video')];
        if(Date.now()-readyAt<700|| (videos.some(v=>v.readyState<2)&&Date.now()-readyAt<5000))return;
        started=true;console.log('START_RECORDING');clearInterval(timer);
      },100);
    }).catch(()=>{if(!disposed)setFailure('The recording connection could not be established.');});
    return()=>{disposed=true;clearInterval(timer);room.removeAllListeners();void room.disconnect();};
  },[]);
  return failure?<main id="main" className="capture-failure" role="alert">{failure}</main>:<RecordingStage participants={participants}/>;
}

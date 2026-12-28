"use client";
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Mic, MicOff, Video, VideoOff, Users } from 'lucide-react';
import styles from './LobbyPreview.module.css';

export default function LobbyPreview() {
  const [name, setName] = useState('Aman');
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [microphone, setMicrophone] = useState('Built-in microphone');
  const [quality, setQuality] = useState('HD');
  const waitingTitle = useRef<HTMLHeadingElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (waiting) waitingTitle.current?.focus();
    else if (wasWaiting.current) nameInput.current?.focus();
    wasWaiting.current = waiting;
  }, [waiting]);
  const displayName = name.trim() || 'You';
  const initials = displayName.split(/\s+/).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase();
  return <div className={styles.lobby} role="group" aria-label="Interactive pre-join demo">
    <header className={styles.header}><div><span className={styles.kicker}>Pre-Join · Interactive demo</span><strong>Creative catch-up</strong></div><span className={styles.people}><span aria-hidden="true"><i>A</i><i>S</i></span><Users size={16} aria-hidden="true"/>Alex and Sam are in</span></header>
    <div className={styles.body}>
      <div className={styles.camera} data-camera={camera}>
        {camera ? <svg className={styles.portrait} viewBox="0 0 640 400" role="img" aria-label="Illustrated demo camera preview, not your live camera" preserveAspectRatio="xMidYMid slice">
          <rect width="640" height="400" fill="#dddcd5"/>
          <path d="M0 0h174v400H0z" fill="#c1c8bd"/><path d="M18 0h10v400H18zM76 0h4v400h-4zM132 0h4v400h-4z" fill="#b0bbaa"/>
          <rect x="470" y="56" width="108" height="132" rx="4" fill="#f0ede4"/><path d="M494 162l28-76 31 76" fill="#d1bda0"/>
          <path d="M469 398v-92c0-31 18-52 46-52s43 21 43 52v92" fill="#b1baa8"/>
          <path d="M181 400v-45c0-65 51-100 139-100s139 35 139 100v45" fill="#566b72"/>
          <path d="M291 234h58v57c-13 19-45 19-58 0z" fill="#ba8668"/>
          <ellipse cx="320" cy="173" rx="77" ry="94" fill="#c99676"/>
          <path d="M245 179c-19-67 12-121 75-121 66 0 97 50 76 121l-17-39c-30 0-66-12-87-34-4 34-26 39-39 42z" fill="#343433"/>
          <path d="M282 170h16m44 0h16" stroke="#423b36" strokeWidth="5" strokeLinecap="round"/>
          <path d="M317 184l-5 23h12m-23 20q19 14 38 0" fill="none" stroke="#946149" strokeWidth="4" strokeLinecap="round"/>
          <path d="M275 280l45 41 45-41" fill="none" stroke="#829396" strokeWidth="3"/>
        </svg> : <div className={styles.cameraOff}><span>{initials}</span><p>Camera is off</p></div>}
        <span className={styles.previewLabel}>{camera?'Demo camera preview':'Camera off'}{camera&&<small>{quality}</small>}</span>
        <span className={styles.name}>{displayName} <small>(you)</small></span>
        <div className={styles.toggles}>
          <button type="button" aria-label={mic?'Mute demo microphone':'Unmute demo microphone'} aria-pressed={mic} title={mic?'Mute demo microphone':'Unmute demo microphone'} onClick={()=>setMic(value=>!value)}>{mic?<Mic size={20}/>:<MicOff size={20}/>}</button>
          <button type="button" aria-label={camera?'Turn demo camera off':'Turn demo camera on'} aria-pressed={camera} title={camera?'Turn demo camera off':'Turn demo camera on'} onClick={()=>setCamera(value=>!value)}>{camera?<Video size={20}/>:<VideoOff size={20}/>}</button>
        </div>
      </div>
      <div className={styles.settings}>
        {waiting ? <div className={styles.waiting}><span className={styles.waitingIcon}><Check size={24}/></span><h4 ref={waitingTitle} tabIndex={-1}>Waiting for the host</h4><p>{displayName}, you’re ready. In a real meeting, the host would let you in from here.</p><button type="button" onClick={()=>setWaiting(false)}>Back to preview</button></div> : <form onSubmit={event=>{event.preventDefault();if(name.trim())setWaiting(true);}}>
          <label className={styles.nameLabel} htmlFor="lobby-demo-name">Your name</label><input ref={nameInput} id="lobby-demo-name" value={name} maxLength={40} autoComplete="off" onChange={event=>setName(event.target.value)} required/>
          <div className={styles.device}><label htmlFor="lobby-demo-mic"><Mic size={16} aria-hidden="true"/> Microphone <span className={styles.meter} data-muted={!mic} aria-label={mic?'Simulated microphone level':'Demo microphone muted'}>{[0,1,2,3,4,5,6].map(bar=><i key={bar}/>)}</span></label><select id="lobby-demo-mic" value={microphone} onChange={event=>setMicrophone(event.target.value)}><option>Built-in microphone</option><option>Headset microphone</option></select></div>
          <div className={styles.device}><label htmlFor="lobby-demo-camera"><Video size={16} aria-hidden="true"/> Camera <span>{camera?quality:'Off'}</span></label><select id="lobby-demo-camera" value={quality} onChange={event=>setQuality(event.target.value)}><option value="HD">Camera HD</option><option value="SD">Camera SD</option></select></div>
          <button className={styles.join} type="submit" disabled={!name.trim()}>Join now <ArrowRight size={18} aria-hidden="true"/></button>
        </form>}
        <p className={styles.disclaimer}>Try it out. This demo never accesses your camera or microphone.</p>
      </div>
    </div>
    <div className={styles.status} role="status" aria-live="polite">{waiting?'Demo: waiting for the host. No meeting has been joined.':`${mic?'Microphone on':'Microphone muted'} · ${camera?'Camera on':'Camera off'} · Simulated preview`}</div>
  </div>;
}

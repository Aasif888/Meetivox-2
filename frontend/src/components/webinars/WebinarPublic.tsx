'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock, Mail, Radio } from 'lucide-react';
import { PublicAiSummary } from '@/components/dashboard/AiRecapPanel';
import { EventTools } from './EventTools';
import { BroadcastRoom } from './BroadcastRoom';
import { WebinarLobby, WebinarLobbyNotice } from './WebinarLobby';
import { webinarLobbyState } from './webinar-lobby-state';
import { JoinTicket, Webinar, WebinarError, webinarApi, webinarWhen } from './webinar-api';
import './webinars.css';

function Replay({slug}:{slug:string}){const video=useRef<HTMLVideoElement>(null),[url,setUrl]=useState(''),[error,setError]=useState(''),renewing=useRef(false),lastRenewal=useRef(0);
 const renew=useCallback(async()=>{if(renewing.current)return;renewing.current=true;const position=video.current?.currentTime||0,playing=video.current?!video.current.paused:false;try{const r=await webinarApi<{url:string}>(`public/webinars/${slug}/recap`);setUrl(r.url);setError('');lastRenewal.current=Date.now();const el=video.current;if(el){el.onloadedmetadata=()=>{el.currentTime=position;if(playing)void el.play().catch(()=>{});};}}catch(e){setError((e as Error).message);}finally{renewing.current=false;}},[slug]);
 useEffect(()=>{void renew();},[renew]);return <section className="wb-card"><h2>Webinar replay</h2>{url&&<video ref={video} src={url} controls playsInline preload="metadata" onError={()=>{if(Date.now()-lastRenewal.current>5000)void renew();else setError('Playback could not start. Please retry.');}}/>}{error&&<p role="alert">{error} <button onClick={()=>void renew()}>Reload playback</button></p>}</section>;
}
export function WebinarPublic({slug,join=false}:{slug:string;join?:boolean}){
 const [w,setW]=useState<Webinar|null>(null),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[sent,setSent]=useState(false),[ticket,setTicket]=useState<JoinTicket|null>(null),[access,setAccess]=useState(''),[storageError,setStorageError]=useState(''),[now,setNow]=useState(Date.now());
 const joining=useRef(false);
 const [loadError,setLoadError]=useState('');
 const key=`webinar:${slug}`;
 const clear=useCallback(()=>{try{sessionStorage.removeItem(key);}catch{}setAccess('');},[key]);
 useEffect(()=>{if(!join)return;const tk=new URLSearchParams(location.hash.slice(1)).get('tk');if(location.hash)history.replaceState(null,'',location.pathname);try{if(tk&&tk.length<=256)sessionStorage.setItem(key,tk);setAccess(sessionStorage.getItem(key)||'');}catch{setAccess(tk||'');setStorageError('Private session storage is unavailable. Keep your access email for reopening this page.');}},[join,key]);
 const load=useCallback(async()=>{try{const data=await webinarApi<Webinar>(`public/webinars/${slug}${join?'/status':''}`);setW(data);setLoadError('');if(['ENDED','CANCELLED'].includes(data.status))clear();}catch(e){setLoadError((e as Error).message);}finally{setLoaded(true);}},[slug,join,clear]);
 useEffect(()=>{if(ticket)return;void load();const timer=setInterval(()=>{setNow(Date.now());void load();},10000);return()=>clearInterval(timer);},[load,ticket]);
 const getTicket=useCallback(async()=>{try{return await webinarApi<JoinTicket>(`public/webinars/${slug}/join`,'POST',{token:access});}catch(e){if(e instanceof WebinarError&&[401,404].includes(e.status))clear();throw e;}},[slug,access,clear]);
 if(ticket&&w)return <BroadcastRoom webinar={w} initialTicket={ticket} accessToken={access} refreshTicket={getTicket} onLeave={()=>{setTicket(null);void load();}}/>;
 const closed=w&&(['ENDED','CANCELLED'].includes(w.status)||!!w.endedAt);
 if(join&&!w)return <WebinarLobbyNotice slug={slug} error={loadError} onRetry={()=>void load()}/>;
 if(join&&w){
  const state=webinarLobbyState(w,now,false,!!access);
  return <WebinarLobby webinar={w} title={state.title} description={closed ? "View the event details and any replay shared by your host." : "Get ready to watch your webinar."}>
   <p className="entry-status" role="status">{state.message}</p>
   {storageError&&<p className="prejoin-recording-info" role="status">{storageError}</p>}
   {(error||loadError)&&<p className="meeting-error" role="alert">{error||loadError}</p>}
   {closed?<Link className="ws-button join-primary" href={`/webinar/${slug}`}>{w.recapPublished?'Watch replay':'Back to event'}</Link>:access?<button type="button" className="ws-button join-primary" disabled={busy||!state.canJoin} aria-busy={busy} onClick={async()=>{
    if(joining.current)return;joining.current=true;setBusy(true);setError('');
    try{setTicket(await getTicket());}catch(e){setError((e as Error).message);}finally{joining.current=false;setBusy(false);}
   }}>{busy?'Joining…':state.canJoin?'Join webinar':'Waiting to join'}</button>:<Link className="ws-button join-primary" href={`/webinar/${slug}`}>Register or resend access</Link>}
   {!closed&&w.recordingEnabled&&<p className="prejoin-recording-info">This webinar may be recorded. You’ll see an indicator when recording is active.</p>}
  </WebinarLobby>;
 }
 return <main id="main" className="wb-public"><header><Link href="/">Meetivox</Link><span>Webinars</span><Link href="/webinars">Host an event</Link></header><div className="wb-public-content">{!loaded?<p className="wb-empty" role="status">Loading webinar…</p>:!w?<div className="wb-card"><h1>Webinar unavailable</h1><p role="alert">{loadError}</p><button onClick={()=>void load()}>Retry</button></div>:<>
  <section className="wb-public-intro"><span className="wb-status"><Radio size={14}/>{w.status.toLowerCase()}</span><h1>{w.title}</h1><p className="wb-event-description">{w.description||'Join us for a live session with your host.'}</p><div className="wb-event-facts"><p><CalendarDays size={20}/>{webinarWhen(w)}</p><p><Clock size={20}/>{w.durationMinutes} minutes</p>{w.hostName&&<p>Hosted by <strong>{w.hostName}</strong></p>}</div>{w.speakers?.length>0&&<div><h2>Featured speakers</h2>{w.speakers.map((s,i)=><p key={i}><strong>{s.name}</strong>{s.bio&&<span> · {s.bio}</span>}</p>)}</div>}</section>
  <section className="wb-entry-card">{closed?<><h2>{w.status==='CANCELLED'?'This webinar was cancelled':'This webinar has ended'}</h2><p>{w.recapPublished?'The host has shared a replay below.':'Thank you for your interest. Check back for a replay if the host publishes one.'}</p></>:sent?<div role="status"><Mail size={32}/><h2>Check your email</h2><p>If registration is available, an access email will be sent. Keep the link private; forwarding it shares your access.</p><button onClick={()=>{setSent(false);setError('');}}>Use another email or resend</button></div>:<><h2>Reserve your place</h2><p>Your private access link arrives by email.</p><form className="wb-form" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');const f=new FormData(e.currentTarget);try{await webinarApi(`public/webinars/${slug}/register`,'POST',{email:f.get('email'),displayName:f.get('displayName'),website:f.get('website')});setSent(true);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}><label>Name<input name="displayName" autoComplete="name" maxLength={120} required/></label><label>Email<input type="email" name="email" autoComplete="email" maxLength={254} required/></label><label className="wb-honeypot" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off"/></label><button className="wb-primary" disabled={busy||!w.registrationAvailable}>{busy?'Sending request…':w.registrationAvailable?'Email my access link':'Registration unavailable'}</button><small>Your name appears with your messages and questions. Your email is visible only to the host. Registration details are anonymized after 90 days and deleted 120 days later. <Link href="/webinar/privacy" target="_blank">Webinar privacy</Link></small></form></>}{(error||loadError)&&<p className="wb-error" role="alert">{error||loadError}</p>}<EventTools webinar={w}/></section>
  {w.recapPublished&&<><Replay slug={slug}/><PublicAiSummary slug={slug}/></>}
 </>}</div></main>;
}

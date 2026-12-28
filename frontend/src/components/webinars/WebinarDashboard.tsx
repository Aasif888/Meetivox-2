'use client';
import { AiRecapPanel } from '@/components/dashboard/AiRecapPanel';
import { EventTools } from './EventTools';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CalendarDays, Download, Plus, Radio, Users } from 'lucide-react';
import { Dialog } from '@/components/dashboard/Dialog';
import { BroadcastRoom } from './BroadcastRoom';
import { JoinTicket, Webinar, saveFile, webinarApi, webinarWhen } from './webinar-api';
import './webinars.css';

function ErrorNotice({message,retry}:{message:string;retry?:()=>void}){return <div className="wb-error" role="alert">{message}{retry&&<button onClick={retry}>Retry</button>}</div>;}
function WebinarSetupStatus(){
 const [setup,setSetup]=useState<{missing:string[];enabled:boolean;emailAvailable:boolean;reason:string|null}|null>(null),[error,setError]=useState('');
 const load=useCallback(async()=>{try{setSetup(await webinarApi('webinars/setup'));setError('');}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{void load();},[load]);
 return <details className="wb-card"><summary>Email setup status</summary>{setup&&<><p>{setup.emailAvailable?'Sending-domain readiness check passed. Inbox delivery still requires a test.':setup.reason}</p>{setup.missing.length>0&&<p>Missing backend settings: {setup.missing.join(', ')}</p>}{!setup.enabled&&<p>Webinar creation is disabled in the backend configuration.</p>}</>}{error&&<p role="alert">{error}</p>}<button onClick={()=>void load()}>Recheck setup</button></details>;
}
function WebinarForm({initial,onClose,onSaved}:{initial?:Webinar;onClose:()=>void;onSaved:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const key=useRef('');
 const local=(value:string)=>{const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
 return <Dialog title={initial?'Edit webinar':'Schedule a webinar'} onClose={onClose} className="wb-form-dialog"><form className="wb-form" onSubmit={async e=>{e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);setBusy(true);setError('');try{
  const body:Record<string,unknown>={title:String(f.get('title')),description:String(f.get('description')),hostName:String(f.get('hostName')),speakers:String(f.get('speakers')||'').split('\n').map(s=>s.trim()).filter(Boolean).map(name=>({name}))};
  if(!initial?.startedAt)Object.assign(body,{scheduledAt:new Date(String(f.get('scheduledAt'))).toISOString(),timezone:String(f.get('timezone')),durationMinutes:Number(f.get('durationMinutes')),maxAttendees:Number(f.get('maxAttendees')),recordingEnabled:f.get('recordingEnabled')==='on'});
  if(!initial){key.current ||=crypto.randomUUID();body.creationKey=key.current;}
  await webinarApi(`webinars${initial?'/'+initial.id:''}`,initial?'PATCH':'POST',body);onSaved();onClose();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>
  <label>Webinar title<input name="title" maxLength={120} required defaultValue={initial?.title} placeholder="What will you share?"/></label>
  <label>Description<textarea name="description" rows={3} maxLength={5000} defaultValue={initial?.description||''}/></label>
  <label>Host display name<input name="hostName" maxLength={120} defaultValue={initial?.hostName||''}/></label>
  {!initial?.startedAt&&<><div className="wb-form-grid"><label>Date and time<input type="datetime-local" name="scheduledAt" required defaultValue={local(initial?.scheduledAt||new Date(Date.now()+3600000).toISOString())}/><small>Entered in your device’s local timezone.</small></label><label>Event timezone<input name="timezone" required defaultValue={initial?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone}/><small>Shown on invitations and event details.</small></label></div>
  <div className="wb-form-grid"><label>Duration (minutes)<input name="durationMinutes" type="number" min={15} max={480} defaultValue={initial?.durationMinutes||60} required/></label><label>Attendee limit<input name="maxAttendees" type="number" min={1} max={100} defaultValue={initial?.maxAttendees||100} required/></label></div>
  <label className="wb-check"><input name="recordingEnabled" type="checkbox" defaultChecked={initial?.recordingEnabled}/> Record once the scheduled webinar begins</label><small>Attendees see a recording notice. Setup before the scheduled time is not automatically recorded.</small></>}
  <label>Featured speakers (one name per line)<textarea name="speakers" rows={2} defaultValue={initial?.speakers?.map(s=>s.name).join('\n')}/><small>Speaker names are event descriptions. Only the host can broadcast in this version.</small></label>
  {error&&<ErrorNotice message={error}/>}<div className="wb-actions"><button type="button" onClick={onClose}>Cancel</button><button className="wb-primary" disabled={busy}>{busy?'Saving…':initial?'Save changes':'Create webinar'}</button></div>
 </form></Dialog>;
}
export function WebinarDashboard(){
 const [view,setView]=useState('upcoming'),[data,setData]=useState<{items:Webinar[];nextCursor:string|null;enabled:boolean;emailAvailable:boolean}|null>(null),[error,setError]=useState(''),[create,setCreate]=useState(false),[loading,setLoading]=useState(false);const request=useRef(0);
 const load=useCallback(async(cursor?:string)=>{const generation=++request.current;setLoading(true);setError('');try{const d=await webinarApi<NonNullable<typeof data>>(`webinars?view=${view}${cursor?'&cursor='+cursor:''}`);if(generation===request.current)setData(old=>({...d,items:cursor?[...(old?.items||[]),...d.items]:d.items}));}catch(e){if(generation===request.current)setError((e as Error).message);}finally{if(generation===request.current)setLoading(false);}},[view]);
 useEffect(()=>{setData(null);void load();return()=>{request.current++;};},[load]);
 return <section className="wb-dashboard"><header className="wb-heading"><div><h1>Webinars.</h1><p>Bring your audience together, one idea at a time.</p></div><button className="wb-primary" disabled={!data?.enabled} onClick={()=>setCreate(true)}><Plus size={18}/> Create webinar</button></header>
  <nav className="wb-tabs" aria-label="Webinar status">{['upcoming','live','past'].map(v=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v[0].toUpperCase()+v.slice(1)}</button>)}</nav>
  {data&&!data.enabled&&<p className="wb-notice">New webinars are currently disabled. Existing events and host controls remain available.</p>}{data?.enabled&&!data.emailAvailable&&<p className="wb-notice">Email registration is unavailable until the sending service is configured and healthy.</p>}
  {data&&(!data.enabled||!data.emailAvailable)&&<WebinarSetupStatus/>}
  {error&&<ErrorNotice message={error} retry={()=>void load()}/>}<div aria-live="polite">{loading&&!data&&<p className="wb-empty">Loading your webinars…</p>}{data?.items.length===0&&<div className="wb-empty"><Radio size={32}/><h2>No {view} webinars</h2><p>{view==='upcoming'?'Schedule an event and share its registration page.':'Your events will appear here when their status changes.'}</p></div>}</div>
  <div className="wb-cards">{data?.items.map(w=><Link key={w.id} href={`/webinars/${w.id}/host`} className="wb-event-card"><span className="wb-status">{w.status.toLowerCase()}</span><h2>{w.title}</h2><p><CalendarDays size={17}/>{webinarWhen(w)}</p><div className="wb-card-footer"><span><Users size={17}/>{w.registeredCount} registered</span><span>Manage event <ArrowRight size={16}/></span></div></Link>)}</div>
  {data?.nextCursor&&<button disabled={loading} onClick={()=>void load(data.nextCursor!)}>{loading?'Loading…':'Load more'}</button>}{create&&<WebinarForm onClose={()=>setCreate(false)} onSaved={()=>void load()}/>}
 </section>;
}
type Registration={id:string;email:string;displayName:string;status:string;firstJoinedAt:string|null};
export function WebinarHost({id}:{id:string}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(timer);},[]);
 const [webinar,setWebinar]=useState<Webinar|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[edit,setEdit]=useState(false),[ticket,setTicket]=useState<JoinTicket|null>(null),[confirm,setConfirm]=useState<'cancel'|'end'|null>(null),[notice,setNotice]=useState('');
 const [registrations,setRegistrations]=useState<{items:Registration[];nextCursor:string|null}>({items:[],nextCursor:null});const [recording,setRecording]=useState<string|null>(null);
 const load=useCallback(async()=>{try{const [w,r]=await Promise.all([webinarApi<Webinar>(`webinars/${id}`),webinarApi<{recording:{status:string}|null}>(`webinars/${id}/recording`)]);setWebinar(w);setRecording(r.recording?.status||null);setError('');}catch(e){setError((e as Error).message);}},[id]);
 const loadRegistrations=useCallback(async(cursor?:string)=>{try{const d=await webinarApi<typeof registrations>(`webinars/${id}/registrations${cursor?'?cursor='+cursor:''}`);setRegistrations(old=>({...d,items:cursor?[...old.items,...d.items]:d.items}));}catch(e){setError((e as Error).message);}},[id]);
 useEffect(()=>{void load();void loadRegistrations();},[load,loadRegistrations]);
 const action=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setError('');try{await fn();await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 if(ticket&&webinar)return <BroadcastRoom webinar={webinar} initialTicket={ticket} host onLeave={()=>{setTicket(null);void load();void loadRegistrations();}}/>;
 return <main id="main" className="wb-host"><Link className="wb-back" href="/webinars"><ArrowLeft size={17}/> Your webinars</Link>{error&&<ErrorNotice message={error} retry={()=>void load()}/>} {!webinar?<p>Loading webinar…</p>:<>
  <header className="wb-heading"><div><span className="wb-status">{webinar.status.toLowerCase()}</span><h1>{webinar.title}</h1><p>{webinarWhen(webinar)}</p></div><div className="wb-actions">{!['ENDED','CANCELLED'].includes(webinar.status)&&<><button onClick={()=>setEdit(true)}>Edit details</button><button className="wb-primary" disabled={busy||now<new Date(webinar.scheduledAt).getTime()-1800000} onClick={()=>void action(async()=>setTicket(await webinarApi<JoinTicket>(`webinars/${id}/start`,'POST',{})))}><Radio size={18}/>{webinar.startedAt?'Return to broadcast':'Start setup'}</button></>}</div></header>
  <div className="wb-summary"><div><strong>{webinar.registeredCount}</strong><span>Registered</span></div><div><strong>{webinar.attendedCount}</strong><span>Attended</span></div><div><strong>{webinar.peakAttendees}</strong><span>Peak attendance</span></div><div><strong>{webinar.maxAttendees}</strong><span>Attendee limit</span></div></div>
  <section className="wb-card"><h2>Share your event</h2><EventTools webinar={webinar}/><p>Share the registration page. Each attendee receives their private access link by email.</p><div className="wb-actions"><Link href={`/webinar/${webinar.slug}`} target="_blank">Open registration page <ArrowRight size={16}/></Link></div><p className="wb-muted">Host setup opens 30 minutes before the event. Attendees enter at the scheduled time after you start.</p></section>
  <section className="wb-card"><h2>Recording & replay</h2><p>{recording?`Recording: ${recording.toLowerCase()}.`:webinar.recordingEnabled?'Recording is enabled for this event.':'Recording is off.'}</p>{recording==='FAILED'&&<p role="alert">Capture failed. Check the recording service before your next event.</p>}{webinar.endedAt&&<><p>Publishing makes the replay available to anyone with the registration-page link.</p><button disabled={busy||(!webinar.recapPublished&&recording!=='READY')} onClick={()=>void action(()=>webinarApi(`webinars/${id}/recap/${webinar.recapPublished?'unpublish':'publish'}`,'POST',{}))}>{webinar.recapPublished?'Unpublish replay':'Publish replay'}</button></>}</section>
  <AiRecapPanel webinarId={id}/>
  <section className="wb-card"><div className="wb-heading"><h2>Attendance report</h2><button disabled={busy} onClick={()=>void action(async()=>{const {csv}=await webinarApi<{csv:string}>(`webinars/${id}/attendance/export`);saveFile(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),`${webinar.slug}-attendance.csv`);})}><Download size={17}/> Export attendance</button></div><p className="wb-muted">All registrations, attended/not attended, and first and latest join timestamps (UTC). Attendance reflects recorded room joins, not watch duration. Live reports may change as people join.</p></section>
  <section className="wb-card"><div className="wb-heading"><h2>Registrations</h2><button disabled={busy} onClick={()=>void action(async()=>{const {csv}=await webinarApi<{csv:string}>(`webinars/${id}/registrations/export`);saveFile(new Blob([csv],{type:'text/csv;charset=utf-8'}),'webinar-registrations.csv');})}><Download size={17}/> Export CSV</button></div>
   <p className="wb-muted">Private to you. Personal details are anonymized after 90 days and deleted 120 days later.</p>{registrations.items.length===0?<p className="wb-empty">No registrations yet.</p>:<ul className="wb-registrations">{registrations.items.map(r=><li key={r.id}><div><strong>{r.displayName||'Attendee'}</strong><span>{r.email||'Personal data deleted'}</span><small>{r.status.toLowerCase().replace('_',' ')}{r.firstJoinedAt?' · Attended':''}</small></div><button disabled={busy||!r.email} onClick={()=>{if(window.confirm('Delete this attendee’s personal details and revoke their access?'))void action(async()=>{await webinarApi(`webinars/${id}/registrations/${r.id}`,'DELETE');await loadRegistrations();});}}>Delete data</button></li>)}</ul>}{registrations.nextCursor&&<button onClick={()=>void loadRegistrations(registrations.nextCursor!)}>Load more registrations</button>}
  </section>{!['ENDED','CANCELLED'].includes(webinar.status)&&<button className="wb-danger-text" disabled={busy} onClick={()=>setConfirm(webinar.startedAt?'end':'cancel')}>{webinar.startedAt?'End webinar for everyone':'Cancel webinar'}</button>}<p role="status">{notice}</p>
 </>}{edit&&webinar&&<WebinarForm initial={webinar} onClose={()=>setEdit(false)} onSaved={()=>void load()}/>} {confirm&&<Dialog title={confirm==='end'?'End this webinar?':'Cancel this webinar?'} onClose={()=>setConfirm(null)}><p>{confirm==='end'?'This disconnects everyone and stops recording. The event cannot be restarted.':'Registered attendees will receive a cancellation email. This cannot be undone.'}</p><div className="wb-actions"><button onClick={()=>setConfirm(null)}>Keep event</button><button className="wb-danger" disabled={busy} onClick={()=>void action(async()=>{await webinarApi(`webinars/${id}/${confirm}`,'POST',{});setConfirm(null);})}>Confirm {confirm}</button></div></Dialog>}
 </main>;
}

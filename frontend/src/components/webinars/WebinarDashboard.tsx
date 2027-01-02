'use client';
import { AiRecapPanel } from '@/components/dashboard/AiRecapPanel';
import { EventTools } from './EventTools';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, Download, Mail, Plus, Radio, Users } from 'lucide-react';
import { Dialog } from '@/components/dashboard/Dialog';
import { BroadcastRoom } from './BroadcastRoom';
import { WebinarHostLobby, type WebinarInitialMedia } from './WebinarLobby';
import { JoinTicket, Webinar, saveFile, webinarApi, webinarWhen } from './webinar-api';
import './webinars.css';
import './webinar-management.css';

function ErrorNotice({message,retry}:{message:string;retry?:()=>void}){return <div className="wb-error" role="alert">{message}{retry&&<button onClick={retry}>Retry</button>}</div>;}
function WebinarSetupStatus({ enabled }: { enabled: boolean }) {
 const [setup, setSetup] = useState<{missing: string[]; enabled: boolean; emailAvailable: boolean; reason: string | null} | null>(null);
 const [error, setError] = useState(''), [loading, setLoading] = useState(false);
 const pending = useRef(false);
 const load = async () => {
  if (pending.current) return;
  pending.current = true; setLoading(true); setError('');
  try { setSetup(await webinarApi('webinars/setup')); }
  catch { setError('Could not check email delivery. Please try again.'); }
  finally { pending.current = false; setLoading(false); }
 };
 return <details className="wb-setup" onToggle={event => { if (event.currentTarget.open && !setup) void load(); }}>
  <summary><Mail size={18} aria-hidden="true"/><span><strong>{enabled ? 'Registration emails are unavailable' : 'New webinars are unavailable'}</strong><span>{enabled ? 'You can prepare an event. Email delivery needs to be restored before attendees can register.' : 'You can still manage your existing events.'}</span></span><ChevronDown size={16} aria-hidden="true"/></summary>
  <div className="wb-setup-details">
   <p>{loading ? 'Checking availability…' : setup?.emailAvailable ? 'Email delivery is available. Refresh the page to update registration availability.' : 'The workspace administrator needs to check the email service.'}</p>
   {setup && <details><summary>Setup details</summary><p>{setup.reason}</p>{setup.missing.length > 0 && <p>Missing settings: {setup.missing.join(', ')}</p>}</details>}
   {error && <p role="alert">{error}</p>}<button type="button" disabled={loading} onClick={() => void load()}>{loading ? 'Checking…' : 'Check again'}</button>
  </div>
 </details>;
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
 return <section className="wb-dashboard"><header className="wb-heading"><div><h1>Webinars</h1><p>Bring your audience together, one idea at a time.</p></div><button className="wb-primary" disabled={!data?.enabled || loading} onClick={()=>setCreate(true)}><Plus size={18}/> Create webinar</button></header>
  <nav className="wb-tabs" aria-label="Webinar status">{['upcoming','live','past'].map(v=><button type="button" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v[0].toUpperCase()+v.slice(1)}</button>)}</nav>
  {data && (!data.enabled || !data.emailAvailable) && <WebinarSetupStatus enabled={data.enabled}/>}
  {error&&<ErrorNotice message={error} retry={()=>void load()}/>}<div aria-live="polite">{loading&&!data&&<p className="wb-empty">Loading your webinars…</p>}{data?.items.length===0&&<div className="wb-empty"><Radio size={32}/><h2>No {view} webinars</h2><p>{view==='upcoming'?'Schedule an event and share its registration page.':view==='live'?'Webinars appear here when you start broadcasting.':'Your ended and cancelled webinars will appear here.'}</p></div>}</div>
  <div className="wb-cards">{data?.items.map(w=><Link key={w.id} href={`/webinars/${w.id}/host`} className="wb-event-card"><span className="wb-status">{w.status.toLowerCase()}</span><h2>{w.title}</h2><p><CalendarDays size={17}/>{webinarWhen(w)}</p><div className="wb-card-footer"><span><Users size={17}/>{w.registeredCount} registered</span><span>Manage event <ArrowRight size={16}/></span></div></Link>)}</div>
  {data?.nextCursor&&<button disabled={loading} onClick={()=>void load(data.nextCursor!)}>{loading?'Loading…':'Load more'}</button>}{create&&<WebinarForm onClose={()=>setCreate(false)} onSaved={()=>void load()}/>}
 </section>;
}
type Registration={id:string;email:string;displayName:string;status:string;firstJoinedAt:string|null};
export function WebinarHost({id}:{id:string}){
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(timer);},[]);
 const [lobby,setLobby]=useState(false),[initialMedia,setInitialMedia]=useState<WebinarInitialMedia|undefined>(undefined);
 const [webinar,setWebinar]=useState<Webinar|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[edit,setEdit]=useState(false),[ticket,setTicket]=useState<JoinTicket|null>(null),[confirm,setConfirm]=useState<'cancel'|'end'|null>(null);
 const [registrationsLoading,setRegistrationsLoading]=useState(true),[registrationsError,setRegistrationsError]=useState('');
 const [registrations,setRegistrations]=useState<{items:Registration[];nextCursor:string|null}>({items:[],nextCursor:null});const [recording,setRecording]=useState<string|null>(null);
 const load=useCallback(async()=>{try{const [w,r]=await Promise.all([webinarApi<Webinar>(`webinars/${id}`),webinarApi<{recording:{status:string}|null}>(`webinars/${id}/recording`)]);setWebinar(w);setRecording(r.recording?.status||null);setError('');}catch(e){setError((e as Error).message);}},[id]);
 const loadRegistrations=useCallback(async(cursor?:string)=>{setRegistrationsLoading(true);setRegistrationsError('');try{const d=await webinarApi<typeof registrations>(`webinars/${id}/registrations${cursor?'?cursor='+cursor:''}`);setRegistrations(old=>({...d,items:cursor?[...old.items,...d.items]:d.items}));}catch(e){setRegistrationsError((e as Error).message);}finally{setRegistrationsLoading(false);}},[id]);
 useEffect(()=>{void load();void loadRegistrations();},[load,loadRegistrations]);
 const action=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setError('');try{await fn();await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 if(ticket&&webinar)return <BroadcastRoom webinar={webinar} initialTicket={ticket} initialMedia={initialMedia} host onLeave={()=>{setTicket(null);setInitialMedia(undefined);setLobby(false);void load();void loadRegistrations();}}/>;
 if(lobby&&webinar)return <WebinarHostLobby webinar={webinar} now={now} onBack={()=>setLobby(false)} onJoin={async media=>{const next=await webinarApi<JoinTicket>(`webinars/${id}/start`,'POST',{});setInitialMedia(media);setTicket(next);}}/>;
 const closed=!!webinar&&['ENDED','CANCELLED'].includes(webinar.status);
 const recordingLabel=recording?({READY:'Ready to publish',STARTING:'Starting recording',RECORDING:'Recording in progress',PROCESSING:'Preparing replay',FAILED:'Recording unavailable'}[recording]||'Not available'):webinar?.recordingEnabled?'Recording enabled':'Recording off';
 return <main id="main" className="wb-host wb-manage">
  <Link className="wb-back" href="/webinars"><ArrowLeft size={17}/> All webinars</Link>
  {error&&!confirm&&<ErrorNotice message={error} retry={()=>void load()}/>}
  {!webinar?<p className="wb-manage-loading" role="status">{error?'Webinar details are unavailable.':'Loading webinar…'}</p>:<>
   <header className="wb-manage-header">
    <div className="wb-manage-title"><span className="wb-status" data-status={webinar.status}>{webinar.status.toLowerCase()}</span><h1>{webinar.title}</h1>
     <p className="wb-manage-schedule"><CalendarDays size={16}/><span>{new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:webinar.timezone}).format(new Date(webinar.scheduledAt))}<span className="wb-schedule-detail">{webinar.timezone} · {webinar.durationMinutes} minutes</span></span></p>
    </div>
    {!closed&&<div className="wb-manage-header-actions"><button type="button" onClick={()=>setEdit(true)}>Edit details</button><button type="button" className="wb-primary" disabled={busy} onClick={()=>setLobby(true)}><Radio size={18}/>{webinar.startedAt?'Return to broadcast':'Open lobby'}</button></div>}
   </header>
   <dl className="wb-host-metrics" aria-label="Webinar attendance overview">
    {[['Registered',webinar.registeredCount],['Attended',webinar.attendedCount],['Peak attendance',webinar.peakAttendees],['Attendee limit',webinar.maxAttendees]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
   </dl>
   <div className="wb-manage-content">
    <section className="wb-manage-card wb-share-card" aria-labelledby="wb-share-title"><h2 id="wb-share-title">Share your webinar</h2><EventTools webinar={webinar} management/>
     {!closed&&<details className="wb-host-help"><summary>When can people join?</summary><p>The host lobby opens 30 minutes before the webinar. Attendees can join at the scheduled time once you start.</p></details>}
    </section>
    <section className="wb-manage-card wb-replay-card" aria-labelledby="wb-replay-title"><h2 id="wb-replay-title">Recording & replay</h2>
     <span className="wb-recording-status" data-status={recording||'OFF'}>{webinar.recapPublished?'Replay published':recordingLabel}</span>
     <p>{recording==='FAILED'?'The recording could not be saved. Check the recording service before your next event.':webinar.recapPublished?'Your replay is available on the registration page.':recording==='READY'?'Your recording is ready. Publish it after the webinar to share it with your audience.':recording==='RECORDING'?'The webinar is being recorded. Your replay will appear here once it is ready.':recording==='PROCESSING'?'Your recording is being prepared. Check back shortly.':webinar.recordingEnabled?'A replay will appear here once recording is complete.':'Cloud recording was not enabled for this webinar.'}</p>
     {webinar.endedAt&&<><p className="wb-muted">Published replays are available to anyone with the registration link.</p><button className={webinar.recapPublished?'':'wb-primary'} disabled={busy||(!webinar.recapPublished&&recording!=='READY')} onClick={()=>void action(()=>webinarApi(`webinars/${id}/recap/${webinar.recapPublished?'unpublish':'publish'}`,'POST',{}))}>{webinar.recapPublished?'Unpublish replay':'Publish replay'}</button></>}
    </section>
    <AiRecapPanel webinarId={id}/>
    <section className="wb-manage-card wb-registration-card" aria-labelledby="wb-registrations-title">
     <div className="wb-registration-heading"><div><h2 id="wb-registrations-title">Registrations</h2><p>Manage attendees and download your reports.</p></div>
      <div className="wb-report-actions">
       <button disabled={busy} onClick={()=>void action(async()=>{const {csv}=await webinarApi<{csv:string}>(`webinars/${id}/registrations/export`);saveFile(new Blob([csv],{type:'text/csv;charset=utf-8'}),'webinar-registrations.csv');})}><Download size={16}/> Registrations CSV</button>
       <button disabled={busy} onClick={()=>void action(async()=>{const {csv}=await webinarApi<{csv:string}>(`webinars/${id}/attendance/export`);saveFile(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),`${webinar.slug}-attendance.csv`);})}><Download size={16}/> Attendance CSV</button>
      </div>
     </div>
     {registrationsError&&<ErrorNotice message={registrationsError} retry={()=>void loadRegistrations(registrations.nextCursor||undefined)}/>}
     {registrationsLoading&&!registrations.items.length?<p className="wb-registration-empty" role="status">Loading registrations…</p>:registrations.items.length===0?(registrationsError?null:<div className="wb-registration-empty"><Users size={24} aria-hidden="true"/><strong>No registrations yet</strong><p>Share your registration link to invite your audience.</p></div>):<ul className="wb-registrations">{registrations.items.map(r=><li key={r.id}><div><strong>{r.displayName||'Attendee'}</strong><span>{r.email||'Personal data deleted'}</span><small>{r.status.toLowerCase().replaceAll('_',' ')}{r.firstJoinedAt?' · Attended':''}</small></div><button disabled={busy||!r.email} onClick={()=>{if(window.confirm('Delete this attendee’s personal details and revoke their access?'))void action(async()=>{await webinarApi(`webinars/${id}/registrations/${r.id}`,'DELETE');await loadRegistrations();});}}>Delete data</button></li>)}</ul>}
     {registrations.nextCursor&&<button disabled={registrationsLoading} onClick={()=>void loadRegistrations(registrations.nextCursor!)}>{registrationsLoading?'Loading…':'Load more registrations'}</button>}
     <details className="wb-host-help wb-report-help"><summary>About reports and privacy</summary><p>Reports are private to you. Attendance includes each person’s first and latest join times in UTC, not how long they watched. Live reports update as people join.</p><p>Personal details are anonymized after 90 days and deleted 120 days later.</p></details>
    </section>
   </div>
   {!closed&&<section className="wb-event-controls" aria-label="Event controls"><div><h2>{webinar.startedAt?'End this webinar':'Cancel this webinar'}</h2><p>{webinar.startedAt?'Disconnect everyone and close the event.':'Cancel the event and notify registered attendees.'}</p></div><button className="wb-danger-outline" disabled={busy} onClick={()=>{setError('');setConfirm(webinar.startedAt?'end':'cancel');}}>{webinar.startedAt?'End webinar':'Cancel webinar'}</button></section>}
  </>}
  {edit&&webinar&&<WebinarForm initial={webinar} onClose={()=>setEdit(false)} onSaved={()=>void load()}/>}
  {confirm&&<Dialog title={confirm==='end'?'End webinar for everyone?':'Cancel this webinar?'} className="wb-confirm-dialog" onClose={()=>{if(!busy)setConfirm(null);}}>
   <p className="wb-confirm-event">{webinar?.title}</p>
   <p className="dialog-description">{confirm==='end'?'Everyone will be disconnected and recording will stop. You won’t be able to restart this webinar.':'Registered attendees will receive a cancellation email. This cannot be undone.'}</p>
   {error&&<p className="wb-confirm-error" role="alert">{error}</p>}
   <div className="dialog-actions"><button type="button" disabled={busy} onClick={()=>setConfirm(null)}>Keep webinar</button><button type="button" className="wb-danger" disabled={busy} onClick={()=>void action(async()=>{await webinarApi(`webinars/${id}/${confirm}`,'POST',{});setConfirm(null);})}>{busy?(confirm==='end'?'Ending…':'Cancelling…'):(confirm==='end'?'End webinar':'Cancel webinar')}</button></div>
  </Dialog>}
 </main>;
}

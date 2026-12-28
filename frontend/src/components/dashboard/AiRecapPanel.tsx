'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { transcriptTime } from '@/lib/transcript';
import './ai-recap.css';

type Point = { text: string; source: number; start: number; quote: string };
export type SummaryContent = { overview: Point[]; decisions: Point[]; actions: Point[] };
type Recap = { owner: boolean; enabled: boolean; language: string; published: boolean; status: string; transcriptStatus: string; transcriptError: string | null; recordingError?: string | null; error: string | null; attempts: number; retryAt: string | null; canRetry: boolean; content: SummaryContent | null; partialCapture: boolean; configured: { transcription: boolean; summary: boolean } };
const labels: Record<string,string> = { DISABLED:'Automatic recap is off', WAITING_RECORDING:'Waiting for a ready recording', RECORDING_UNAVAILABLE:'Recording unavailable', WAITING_TRANSCRIPT:'Waiting for transcription', QUEUED:'Summary queued', PROCESSING:'Generating summary', RETRY_WAIT:'Waiting to retry', READY:'Summary ready', FAILED:'Recap needs attention' };

export function SummaryContentView({ content, onPlay }: { content: SummaryContent; onPlay?: (seconds:number)=>void }) {
  return <div className="ai-recap-content"><p className="ai-recap-help">AI-generated; review against the source passages. Owners, dates and decisions can be misinterpreted.</p>{(['overview','decisions','actions'] as const).map(section=><section key={section}><h4>{section==='overview'?'Overview':section==='decisions'?'Decisions':'Action items'}</h4>{content[section].length?<ul>{content[section].map((point,index)=><li key={index}><p>{point.text}</p><details><summary>Source · {transcriptTime(point.start)}</summary><blockquote>{point.quote}</blockquote>{onPlay&&<button type="button" onClick={()=>onPlay(point.start)}>Play this passage</button>}</details></li>)}</ul>:<p className="ai-recap-help">None identified in the transcript.</p>}</section>)}</div>;
}

export function AiRecapDisclosure(props: { meetingId: string; onPlay?: (seconds:number)=>void }) {
  const [open,setOpen]=useState(false);
  return <details className="ai-recap-disclosure" onToggle={event=>setOpen(event.currentTarget.open)}><summary>AI recap & processing status</summary>{open&&<AiRecapPanel {...props}/>}</details>;
}

export function AiRecapPanel({ meetingId, webinarId, onPlay }: { meetingId?: string; webinarId?: string; onPlay?: (seconds:number)=>void }) {
  const path = webinarId ? `/api/webinars/${webinarId}/ai-recap` : `/api/recordings/meetings/${meetingId}/recap`;
  const [data,setData]=useState<Recap|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[language,setLanguage]=useState('multi'),[revision,setRevision]=useState(0);
  const mutation=useRef(false), mounted=useRef(true), languageInitialized=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const request=useCallback(async(body?:unknown,signal?:AbortSignal)=>{
    const response=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('AI recap service returned an unexpected response. Please retry.');
    const result=await response.json();if(!response.ok)throw new Error(typeof result.message==='string'?result.message:'AI recap could not be loaded.');return result as Recap;
  },[path]);
  useEffect(()=>{
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,inFlight=false;
    async function load(){if(inFlight||mutation.current||controller.signal.aborted)return;inFlight=true;try{const result=await request(undefined,AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]));if(!controller.signal.aborted&&!mutation.current){setData(result);setError('');if(!languageInitialized.current){setLanguage(result.language);languageInitialized.current=true;}if(!['DISABLED','READY','RECORDING_UNAVAILABLE'].includes(result.status))timer=setTimeout(()=>{if(!document.hidden)void load();},5000);}}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'AI recap unavailable.');}finally{inFlight=false;}}
    const visible=()=>{if(!document.hidden){clearTimeout(timer);void load();}};void load();document.addEventListener('visibilitychange',visible);return()=>{controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
  },[request,revision]);
  async function update(body:unknown){if(mutation.current)return;mutation.current=true;setBusy(true);setError('');try{const result=await request(body,AbortSignal.timeout(20000));if(mounted.current){setData(result);setConsent(false);}}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'The change could not be saved.');}finally{mutation.current=false;if(mounted.current){setBusy(false);setRevision(v=>v+1);}}}
  return <section className="ai-recap-panel" aria-label="AI recap"><h3>AI recap</h3>{error&&<p role="alert">{error} <button type="button" disabled={busy} onClick={()=>setRevision(v=>v+1)}>Check again</button></p>}{!data&&!error&&<p role="status">Checking recap…</p>}{data&&<>
    <p role="status">{data.status==='WAITING_RECORDING'&&data.recordingError?'Recording needs attention':labels[data.status]||data.status}{data.status==='WAITING_TRANSCRIPT'&&data.transcriptStatus==='PROCESSING'?' · Transcribing audio':''}</p>
    {data.recordingError&&<p className="ai-recap-notice" role="alert">{data.recordingError}</p>}
    {data.enabled&&(!data.configured.transcription||!data.configured.summary)&&<p className="ai-recap-notice">Provider setup is incomplete: {!data.configured.transcription?'Deepgram ':''}{!data.configured.summary?'Gemini':''}. Processing resumes when configured.</p>}
    {data.error&&<p className="ai-recap-notice" role="alert">{data.error}</p>}{data.transcriptError&&<p className="ai-recap-notice">{data.transcriptError}</p>}
    {data.partialCapture&&<p className="ai-recap-notice">This recap covers a partial recording.</p>}
    {data.owner&&(!data.enabled||data.status==='FAILED')&&<div className="ai-recap-settings"><label>Spoken language<select disabled={busy} value={language} onChange={e=>setLanguage(e.target.value)}><option value="multi">Multilingual / Hindi + English</option><option value="en">English</option><option value="hi">Hindi</option></select></label>
      <label className="ai-recap-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/><span>I have permission to send this recording to Deepgram and its transcript to Gemini for this recap. Provider charges may apply.</span></label>
      <button type="button" disabled={busy||!consent||(data.status==='FAILED'&&!data.canRetry)} onClick={()=>void update({enabled:true,consent:true,language,retry:data.status==='FAILED'})}>{busy?'Saving…':data.status==='FAILED'?'Retry recap':'Enable automatic recap'}</button>
      {data.status==='FAILED'&&<p className="ai-recap-help">{data.attempts>=3?'Summary attempt limit reached.':data.retryAt?`Retry after ${new Date(data.retryAt).toLocaleTimeString()}; transcription limits also apply.`:'Check provider configuration before retrying.'}</p>}
    </div>}
    {data.owner&&data.enabled&&<button type="button" disabled={busy} onClick={()=>void update({enabled:false,language:data.language})}>Turn off and remove summary</button>}
    <p className="ai-recap-help">With host consent, processing starts after the recording is saved. Temporary transcription and summary failures retry up to three attempts; interrupted requests require an explicit retry. Turning off cannot recall data already sent to a provider.</p>
    {data.content&&<SummaryContentView content={data.content} onPlay={onPlay}/>}
    {webinarId&&data.owner&&data.status==='READY'&&<div className="ai-recap-publish"><p>Review before publishing. A published summary is visible to anyone with the event link while the replay is published.</p><button type="button" disabled={busy} onClick={()=>void update({published:!data.published})}>{data.published?'Unpublish summary':'Publish reviewed summary'}</button></div>}
  </>}</section>;
}

export function PublicAiSummary({slug}:{slug:string}) {
  const [data,setData]=useState<{content:SummaryContent|null;partialCapture:boolean}|null>(null);
  useEffect(()=>{const c=new AbortController();void fetch(`/api/public/webinars/${slug}/ai-summary`,{cache:'no-store',signal:c.signal}).then(async r=>{if(r.ok&&r.headers.get('content-type')?.includes('application/json'))return r.json();return null;}).then(r=>{if(!c.signal.aborted)setData(r);}).catch(()=>{});return()=>c.abort();},[slug]);
  return data?.content?<section className="ai-recap-panel"><h3>Webinar summary</h3>{data.partialCapture&&<p>Based on a partial recording.</p>}<SummaryContentView content={data.content}/></section>:null;
}

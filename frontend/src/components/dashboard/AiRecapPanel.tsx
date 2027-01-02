'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, CircleAlert, Clock3, Copy, Info, Quote, Radio } from 'lucide-react';
import { transcriptTime } from '@/lib/transcript';
import './ai-recap.css';

type Point = { text: string; source: number; start: number; quote: string };
export type SummaryContent = { headline?: string; overview: Point[]; decisions: Point[]; actions: Point[] };
export type Recap = { meetingActive?: boolean; automatic?: boolean; audioStatus?: string; owner: boolean; enabled: boolean; language: string; published: boolean; status: string; transcriptStatus: string; transcriptError: string | null; recordingError?: string | null; error: string | null; attempts: number; retryAt: string | null; canRetry: boolean; content: SummaryContent | null; partialCapture: boolean; configured: { transcription: boolean; summary: boolean } };
export type RecapPresentation = { kind: 'ready' | 'progress' | 'processing' | 'failed' | 'no-audio' | 'no-speech' | 'unavailable' | 'loading'; label: string; description: string };

// Recording readiness does not mean that its summary is ready.
export function recapPresentation(data: Recap | null, error = '', recordingStatus?: string): RecapPresentation {
  if (data?.meetingActive) return { kind: 'progress', label: 'In progress', description: 'Your recap will be prepared when the meeting ends.' };
  if (data?.status === 'READY' && data.content) return { kind: 'ready', label: 'Ready', description: 'Your meeting recap is ready.' };
  if (error) return { kind: 'unavailable', label: 'Unavailable', description: 'We couldn’t load this recap. Please try again.' };
  if (data?.recordingError || ['FAILED', 'RECORDING_UNAVAILABLE'].includes(data?.status || '') || ['FAILED', 'EXPIRED', 'DELETED', 'DELETING'].includes(recordingStatus || '')) return { kind: 'failed', label: 'Failed', description: 'We couldn’t prepare a recap for this meeting.' };
  if (data?.status === 'NO_AUDIO' || recordingStatus === 'NO_AUDIO') return { kind: 'no-audio', label: 'No audio captured', description: 'No microphone audio was captured.' };
  if (data?.status === 'NO_SPEECH' || data?.transcriptStatus === 'NO_SPEECH') return { kind: 'no-speech', label: 'No speech detected', description: 'No speech was found in the meeting audio.' };
  if (data?.meetingActive !== false && (['STARTING', 'RECORDING'].includes(recordingStatus || '') || ['STARTING', 'RECORDING'].includes(data?.audioStatus || ''))) return { kind: 'progress', label: 'In progress', description: 'Your recap will be prepared when the meeting ends.' };
  if (!data) return { kind: 'loading', label: 'Loading', description: 'Loading your meeting recap…' };
  if (data.status === 'DISABLED') return { kind: 'unavailable', label: 'Not available', description: 'A recap hasn’t been created for this meeting.' };
  if (data.configured && (!data.configured.summary || (data.transcriptStatus !== 'READY' && !data.configured.transcription))) return { kind: 'unavailable', label: 'Unavailable', description: 'Meeting recaps are temporarily unavailable. Please check back later.' };
  return { kind: 'processing', label: 'Processing', description: 'Preparing your meeting recap. You can check back shortly.' };
}

export function RecapStatus({ status }: { status: RecapPresentation }) {
  const Icon = status.kind === 'ready' ? CheckCircle2 : status.kind === 'progress' ? Radio : ['failed','unavailable'].includes(status.kind) ? CircleAlert : Clock3;
  return <span className={`recap-status is-${status.kind}`} role="status"><Icon size={15} aria-hidden="true" />{status.label}</span>;
}

function SummaryHeading({ title = 'AI recap' }: { title?: string }) {
  const [about, setAbout] = useState(false);
  return <><div className="ai-recap-heading"><h3>{title}</h3><button type="button" className="ai-recap-about" aria-expanded={about} onClick={() => setAbout(value => !value)}>AI-generated <Info size={14} aria-hidden="true" /></button></div>{about && <p className="ai-recap-help">AI can miss details. Check anything important against the transcript.</p>}</>;
}

export function SummaryContentView({ content, onPlay }: { content: SummaryContent; onPlay?: (seconds:number)=>void }) {
  const [quotes, setQuotes] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (copyState === 'idle') return;
    const timer = setTimeout(() => setCopyState('idle'), 3000);
    return () => clearTimeout(timer);
  }, [copyState]);
  async function copyRecap() {
    const sections = (['overview','decisions','actions'] as const).map(section => {
      const heading = section === 'overview' ? 'Overview' : section === 'decisions' ? 'Decisions' : 'Action items';
      const lines = content[section].map(point => `${section === 'actions' ? '☐' : '•'} ${point.text}`);
      return `${heading}\n${lines.length ? lines.join('\n') : section === 'overview' ? 'No key points were found.' : section === 'decisions' ? 'No decisions noted.' : 'No action items noted.'}`;
    });
    try { await navigator.clipboard.writeText([content.headline || 'AI recap', ...sections].join('\n\n')); setCopyState('copied'); }
    catch { setCopyState('failed'); }
  }
  const hasQuotes = [...content.overview, ...content.decisions, ...content.actions].some(point => point.quote);
  return <div className="ai-recap-content">
    {(['overview','decisions','actions'] as const).map(section => <section className={`ai-recap-${section}`} key={section}>
      <h4>{section === 'overview' ? 'Overview' : section === 'decisions' ? 'Decisions' : 'Action items'}</h4>
      {content[section].length ? <ul>{content[section].map((point,index) => <li key={index}><p>{point.text}</p>{quotes && point.quote && <details className="ai-recap-quote"><summary>View quote · {transcriptTime(point.start)}</summary><blockquote>{point.quote}</blockquote>{onPlay && <button type="button" onClick={() => onPlay(point.start)}>Play this passage</button>}</details>}</li>)}</ul> : <p className="ai-recap-empty">{section === 'overview' ? 'No key points were found.' : section === 'decisions' ? 'No decisions noted.' : 'No action items noted.'}</p>}
    </section>)}
    <div className="ai-recap-footer">
      {hasQuotes && <button type="button" className="ai-recap-quotes-toggle" aria-expanded={quotes} onClick={() => setQuotes(value => !value)}><Quote size={15} aria-hidden="true" />{quotes ? 'Hide transcript quotes' : 'Show transcript quotes'}</button>}
      <button type="button" className="ai-recap-copy" onClick={() => void copyRecap()}>{copyState === 'copied' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copyState === 'copied' ? 'Copied' : 'Copy recap'}</button>
      {copyState === 'failed' && <p className="ai-recap-copy-error" role="status">Couldn’t copy. Try again or select the text to copy it.</p>}
      <span className="sr-only" role="status">{copyState === 'copied' ? 'Recap copied to clipboard.' : ''}</span>
    </div>
  </div>;
}

export function useAiRecap({ meetingId, webinarId }: { meetingId?: string; webinarId?: string }) {
  const path = webinarId ? `/api/webinars/${webinarId}/ai-recap` : `/api/recordings/meetings/${meetingId}/recap`;
  const [data,setData]=useState<Recap|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[language,setLanguage]=useState('multi'),[revision,setRevision]=useState(0);
  const mutation=useRef(false), mounted=useRef(true), languageInitialized=useRef(false);
  const previousStatus = useRef<string | null>(null);
  useEffect(() => {
    const state = data ? `${data.status}:${data.transcriptStatus}:${data.meetingActive}` : null;
    if (data && previousStatus.current !== state) {
      if (previousStatus.current !== null) window.dispatchEvent(new Event('meetivox:recap-updated'));
      previousStatus.current = state;
    }
  }, [data]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const request=useCallback(async(body?:unknown,signal?:AbortSignal)=>{
    const response=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('We couldn’t load this recap. Please try again.');
    const result=await response.json();if(!response.ok)throw new Error('We couldn’t load this recap. Please try again.');return result as Recap;
  },[path]);
  useEffect(()=>{
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,inFlight=false;
    async function load(){if(inFlight||mutation.current||controller.signal.aborted)return;inFlight=true;try{const result=await request(undefined,AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]));if(!controller.signal.aborted&&!mutation.current){setData(result);setError('');if(!languageInitialized.current){setLanguage(result.language);languageInitialized.current=true;}if(result.meetingActive || !['DISABLED','READY','NO_AUDIO','NO_SPEECH','RECORDING_UNAVAILABLE'].includes(result.status))timer=setTimeout(()=>{if(!document.hidden)void load();},5000);}}catch(e){if(!controller.signal.aborted){setError('We couldn’t refresh this recap. Please try again.');timer=setTimeout(()=>{if(!document.hidden)void load();},10000);}}finally{inFlight=false;}}
    const visible=()=>{if(!document.hidden){clearTimeout(timer);void load();}};void load();document.addEventListener('visibilitychange',visible);return()=>{controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
  },[request,revision]);
  async function update(body:unknown){if(mutation.current)return;mutation.current=true;setBusy(true);setError('');try{const result=await request(body,AbortSignal.timeout(20000));if(mounted.current){setData(result);setConsent(false);}}catch(e){if(mounted.current)setError('Your change couldn’t be saved. Please try again.');}finally{mutation.current=false;if(mounted.current){setBusy(false);setRevision(v=>v+1);}}}
  return { data, error, busy, consent, setConsent, language, setLanguage, refresh: () => setRevision(value => value + 1), update };
}

export function AiRecapView({ recap, recordingStatus, webinarId, onPlay }: { recap: ReturnType<typeof useAiRecap>; recordingStatus?: string; webinarId?: string; onPlay?: (seconds:number)=>void }) {
  const { data, error, busy, consent, setConsent, language, setLanguage, refresh, update } = recap;
  const status = recapPresentation(data, error, recordingStatus);
  const description = webinarId ? status.description.replace(/\bmeeting\b/gi, word => word === 'Meeting' ? 'Webinar' : 'webinar') : status.description;
  return <section className="ai-recap-panel" aria-label="AI recap">
    <SummaryHeading />
    {error && <div className="ai-recap-notice" role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={refresh}>Try again</button></div>}
    {status.kind !== 'ready' && !error && <div className="ai-recap-state"><RecapStatus status={status} /><p>{description}</p>{status.kind === 'processing' && <p className="ai-recap-help">You can leave this page while we finish.</p>}</div>}
    {data && <>
      {data.partialCapture && <p className="ai-recap-notice">Some meeting audio is missing, so this recap may be incomplete.</p>}
      {data.content && <SummaryContentView content={data.content} onPlay={onPlay} />}
      {data.automatic && data.owner && data.canRetry && <button className="ai-recap-retry" type="button" disabled={busy} onClick={() => void update({enabled:true,consent:true,language:data.language,retry:true})}>{busy ? 'Retrying…' : 'Retry recap'}</button>}
      {status.kind === 'failed' && !data.owner && <p className="ai-recap-help">The meeting host can check this recap.</p>}
      {data.owner && !data.automatic && <details className="ai-recap-settings-disclosure"><summary>Recap settings</summary><div className="ai-recap-settings">
        {(!data.enabled || data.status === 'FAILED') && <>
          <label>Spoken language<select disabled={busy} value={language} onChange={event => setLanguage(event.target.value)}><option value="multi">Hindi + English / other languages</option><option value="en">English</option><option value="hi">Hindi</option></select></label>
          <label className="ai-recap-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} /><span>I have permission to send this recording to Deepgram and its transcript to Gemini for this recap. Provider charges may apply.</span></label>
          <button type="button" disabled={busy || !consent || (data.status === 'FAILED' && !data.canRetry)} onClick={() => void update({enabled:true,consent:true,language,retry:data.status === 'FAILED'})}>{busy ? 'Saving…' : data.status === 'FAILED' ? 'Retry recap' : 'Create recap'}</button>
          {data.status === 'FAILED' && !data.canRetry && <p className="ai-recap-help">A retry isn’t available right now. Please check with your workspace owner.</p>}
        </>}
        {data.enabled && <button type="button" disabled={busy} onClick={() => void update({enabled:false,language:data.language})}>Turn off and remove summary</button>}
      </div></details>}
      {webinarId && data.owner && data.status === 'READY' && <div className="ai-recap-publish"><p>A published summary is visible to anyone with the event link while the replay is published.</p><button type="button" disabled={busy} onClick={() => void update({published:!data.published})}>{data.published ? 'Unpublish summary' : 'Publish reviewed summary'}</button></div>}
    </>}
  </section>;
}

export function AiRecapPanel({ meetingId, webinarId, onPlay }: { meetingId?: string; webinarId?: string; onPlay?: (seconds:number)=>void }) {
  const recap = useAiRecap({ meetingId, webinarId });
  return <AiRecapView recap={recap} webinarId={webinarId} onPlay={onPlay} />;
}

export function PublicAiSummary({slug}:{slug:string}) {
  const [data,setData]=useState<{content:SummaryContent|null;partialCapture:boolean}|null>(null);
  useEffect(()=>{const c=new AbortController();void fetch(`/api/public/webinars/${slug}/ai-summary`,{cache:'no-store',signal:c.signal}).then(async r=>{if(r.ok&&r.headers.get('content-type')?.includes('application/json'))return r.json();return null;}).then(r=>{if(!c.signal.aborted)setData(r);}).catch(()=>{});return()=>c.abort();},[slug]);
  return data?.content ? <section className="ai-recap-panel"><SummaryHeading title="Webinar summary" />{data.partialCapture && <p className="ai-recap-notice">Some audio is missing, so this summary may be incomplete.</p>}<SummaryContentView content={data.content}/></section> : null;
}

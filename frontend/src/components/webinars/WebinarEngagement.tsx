'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, CheckCircle2, ChevronUp, Circle, ListChecks, MessageCircleQuestion, MessageSquareText, Pin, Plus, Send, Trash2, X, type LucideIcon } from 'lucide-react';
import { participantDisplay } from '../meeting/participant-display';
import { webinarApi, type Webinar } from './webinar-api';
import { startWebinarSync } from './webinar-sync';
import './webinar-engagement.css';

type Message = {id:string;kind:'CHAT'|'QUESTION';body:string;name:string;host:boolean;pinned:boolean;answered:boolean;createdAt:string;votes:number;voted:boolean};
type Poll = {id:string;question:string;options:string[];closed:boolean;showResults:boolean;choice:number|null;counts:number[]|null};
type Snapshot = {chatEnabled:boolean;messages:Message[];polls:Poll[]};
type Command = {action:string;id?:string;text?:string;value?:boolean;options?:string[];choice?:number};
export type WebinarEngagementPanel = 'chat' | 'questions' | 'polls';
const titles: Record<WebinarEngagementPanel,string> = {chat:'Chat',questions:'Q&A',polls:'Polls'};
const panelIcons = {chat:MessageSquareText,questions:MessageCircleQuestion,polls:ListChecks};

function EmptyPanel({icon:Icon,title,description}:{icon:LucideIcon;title:string;description:string}) {
  return <div className="wb-engagement-empty"><span className="wb-empty-icon"><Icon aria-hidden="true"/></span><h3>{title}</h3><p>{description}</p></div>;
}

function Person({message}:{message:Message}) {
  return <div className="wb-message-person"><span className="wb-message-avatar" data-host={message.host} aria-hidden="true">{participantDisplay(message.name).initials}</span><div><strong>{message.name}</strong>{message.host&&<span className="wb-person-role">Host</span>}</div></div>;
}

export function WebinarEngagement({webinar,host,accessToken,onClose,connected,panel,revision}:{webinar:Webinar;host:boolean;accessToken?:string;onClose:()=>void;connected:boolean;panel:WebinarEngagementPanel|null;revision:number}) {
  const [data,setData]=useState<Snapshot|null>(null),[errors,setErrors]=useState<Partial<Record<WebinarEngagementPanel,string>>>({}),[syncError,setSyncError]=useState(''),[busy,setBusy]=useState(false);
  const [chat,setChat]=useState(''),[question,setQuestion]=useState(''),[pollQuestion,setPollQuestion]=useState(''),[options,setOptions]=useState(['','']);
  const [pollEditor,setPollEditor]=useState<boolean|null>(null);
  const pollInput=useRef<HTMLInputElement>(null),pollToggle=useRef<HTMLButtonElement>(null);
  const mounted=useRef(false),working=useRef(false),epoch=useRef(0),closeButton=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null),follow=useRef(true);
  const drafts=useRef(new Map<string,{signature:string;id:string}>());
  const sync=useRef<ReturnType<typeof startWebinarSync>|null>(null),lastRevision=useRef(revision);
  const open=panel!==null;
  const showPollEditor=pollEditor??(data?.polls.length===0);
  const request=useCallback((command?:Command,signal?:AbortSignal)=>host
    ? webinarApi<Snapshot>(`webinars/${webinar.id}/engagement`,command?'POST':'GET',command,signal)
    : webinarApi<Snapshot>(`public/webinars/${webinar.slug}/engagement`,'POST',{token:accessToken,command},signal),[host,webinar.id,webinar.slug,accessToken]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!open||!connected)return;
    const current=startWebinarSync(async signal=>{
      if(working.current||document.hidden)return;
      const version=epoch.current;
      try{const next=await request(undefined,signal);if(!signal.aborted&&version===epoch.current){setData(next);setSyncError('');}}
      catch(e){if(!signal.aborted&&version===epoch.current)setSyncError(e instanceof Error?e.message:'Could not refresh webinar updates.');}
    });
    sync.current=current;
    const wake=()=>{if(!document.hidden)current.wake();};
    window.addEventListener('online',wake);window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
    return()=>{current.stop();sync.current=null;window.removeEventListener('online',wake);window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);};
  },[request,connected,open]);
  useEffect(()=>{if(lastRevision.current!==revision){lastRevision.current=revision;sync.current?.wake();}},[revision]);
  useEffect(()=>{if(panel==='chat'&&follow.current&&list.current)list.current.scrollTop=list.current.scrollHeight;},[data,panel]);
  useEffect(()=>{if(panel)closeButton.current?.focus({preventScroll:true});},[panel]);
  useEffect(()=>{if(panel==='polls'&&showPollEditor)pollInput.current?.focus();},[panel,showPollEditor]);
  async function send(command:Command,onSuccess?:()=>void){
    if(working.current||!connected||!panel)return;
    const source=panel;
    working.current=true;epoch.current++;setBusy(true);setErrors(previous=>({...previous,[source]:''}));
    // Preserve the request ID across retries after a lost response, but not across edited drafts.
    if(['chat','question','poll-create'].includes(command.action)){
      const signature=JSON.stringify(command),prior=drafts.current.get(command.action);
      const id=prior?.signature===signature?prior.id:crypto.randomUUID();drafts.current.set(command.action,{signature,id});command={...command,id};
    }
    try{const next=await request(command);if(mounted.current){setData(next);setSyncError('');drafts.current.delete(command.action);onSuccess?.();}}
    catch(e){if(mounted.current)setErrors(previous=>({...previous,[source]:e instanceof Error?e.message:'Action failed. Please retry.'}));}
    finally{working.current=false;if(mounted.current){setBusy(false);sync.current?.wake();}}
  }
  const disabled=busy||!connected||!data||!!syncError;
  const messages=data?.messages.filter(m=>m.kind==='CHAT')||[],questions=(data?.messages.filter(m=>m.kind==='QUESTION')||[]).sort((a,b)=>Number(a.answered)-Number(b.answered)||b.votes-a.votes),pinned=messages.find(m=>m.pinned);
  // Preserve each draft and request ID when another independent panel is opened.
  // Only the visible panel polls; separate entry points do not duplicate requests.
  if(!panel)return null;
  const title=titles[panel],error=errors[panel],PanelIcon=panelIcons[panel];
  const activePoll=data?.polls.some(p=>!p.closed);
  const chatDisabled=disabled||(!host&&!data?.chatEnabled);
  return <aside id={`webinar-${panel}-panel`} className="wb-engagement" aria-labelledby={`webinar-${panel}-heading`} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}}}>
    <header className="wb-engagement-heading">
      <span className="wb-panel-icon"><PanelIcon aria-hidden="true"/></span>
      <div><h2 id={`webinar-${panel}-heading`}>{title}</h2><p>{panel==='chat'?'Messages for everyone':panel==='questions'?'A space for your questions':host?'Hear from your audience':'Share your perspective'}</p></div>
      <button className="wb-icon-button" ref={closeButton} onClick={onClose} aria-label={`Close ${title}`} title={`Close ${title}`}><X aria-hidden="true"/></button>
    </header>
    {!connected&&<p className="wb-engagement-notice" role="status">Reconnect to participate.</p>}
    {syncError&&<p className="wb-engagement-error" role="status">{syncError} Updates will retry automatically.</p>}
    {error&&<p className="wb-engagement-error" role="alert">{error}</p>}
    {!data&&!syncError&&<p className="wb-engagement-notice" role="status">Loading {title}…</p>}
    {panel==='chat'&&<>
      {host&&data&&<label className="wb-chat-setting"><span>Let attendees send messages</span><input type="checkbox" role="switch" aria-label="Allow attendee chat" checked={data.chatEnabled} disabled={disabled} onChange={e=>void send({action:'chat-setting',value:e.target.checked})}/><span className="wb-switch-track" aria-hidden="true"/></label>}
      {data&&!data.chatEnabled&&<p className="wb-engagement-notice">Attendee chat is paused</p>}
      {pinned&&<div className="wb-pinned"><span><Pin aria-hidden="true"/> Pinned by host</span><p>{pinned.body}</p></div>}
      <div ref={list} className="wb-engagement-content wb-message-list" role="log" aria-label="Webinar messages" aria-live="polite" aria-relevant="additions" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<64;}}>
        {data&&!messages.length&&<EmptyPanel icon={MessageSquareText} title="Start the conversation" description="Say hello or share a thought with everyone in the webinar."/>}
        {messages.map(m=><article className="wb-message" key={m.id}>
          <div className="wb-message-meta"><Person message={m}/><time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div>
          <div className="wb-message-bubble"><p>{m.body}</p></div>
          {host&&<div className="wb-message-actions"><button className="wb-text-button" disabled={disabled} aria-pressed={m.pinned} onClick={()=>void send({action:'pin',id:m.id,value:!m.pinned})}><Pin aria-hidden="true"/>{m.pinned?'Unpin':'Pin'}</button><button className="wb-icon-button wb-delete-button" disabled={disabled} aria-label={`Delete message from ${m.name}`} title="Delete message" onClick={()=>void send({action:'delete',id:m.id})}><Trash2 aria-hidden="true"/></button></div>}
        </article>)}
        {messages.length>=100&&<small className="wb-engagement-hint">Showing recent messages and the pinned message</small>}
      </div>
      <form className="wb-composer wb-chat-composer" onSubmit={e=>{e.preventDefault();if(!chatDisabled&&chat.trim())void send({action:'chat',text:chat},()=>{setChat('');follow.current=true;});}}>
        <div className="wb-composer-field"><textarea id="wb-chat-draft" aria-label="Message everyone" rows={1} maxLength={2000} value={chat} onChange={e=>setChat(e.target.value)} disabled={!connected||(!host&&data?.chatEnabled===false)} placeholder="Message everyone"/><button className="wb-primary-button wb-send-button" type="submit" disabled={chatDisabled||!chat.trim()} aria-label="Send message" title="Send message"><Send aria-hidden="true"/></button></div>
        <p className="wb-composer-note">Messages are visible to everyone</p>
      </form>
    </>}
    {panel==='questions'&&<>
      {data&&questions.length>0&&<div className="wb-panel-context"><span>{questions.filter(m=>!m.answered).length} open · {questions.filter(m=>m.answered).length} answered</span><span>Most upvoted first</span></div>}
      <div className="wb-engagement-content wb-question-list">
        {data&&!questions.length&&<EmptyPanel icon={MessageCircleQuestion} title="No questions yet" description="Ask the host a question, or upvote one you’d like answered."/>}
        {questions.map(m=><article className="wb-question-card" data-answered={m.answered} key={m.id}>
          <Person message={m}/><p className="wb-question-body">{m.body}</p>
          <div className="wb-question-footer"><span className="wb-question-status" data-answered={m.answered}>{m.answered?<CheckCircle2 aria-hidden="true"/>:<MessageCircleQuestion aria-hidden="true"/>}{m.answered?'Answered':'Open question'}</span>{host?<span className="wb-vote-count"><ChevronUp aria-hidden="true"/>{m.votes} {m.votes===1?'upvote':'upvotes'}</span>:<button className="wb-vote-button" disabled={disabled} aria-pressed={m.voted} onClick={()=>void send({action:'upvote',id:m.id,value:!m.voted})}><ChevronUp aria-hidden="true"/>{m.votes}<span>{m.voted?'Upvoted':'Upvote'}</span></button>}</div>
          {host&&<div className="wb-question-moderation"><button className="wb-text-button" disabled={disabled} onClick={()=>void send({action:'answer',id:m.id,value:!m.answered})}><Check aria-hidden="true"/>{m.answered?'Reopen question':'Mark answered'}</button><button className="wb-icon-button wb-delete-button" disabled={disabled} aria-label={`Delete question from ${m.name}`} title="Delete question" onClick={()=>void send({action:'delete',id:m.id})}><Trash2 aria-hidden="true"/></button></div>}
        </article>)}
      </div>
      <form className="wb-composer wb-question-composer" onSubmit={e=>{e.preventDefault();if(!disabled&&question.trim())void send({action:'question',text:question},()=>setQuestion(''));}}>
        <label htmlFor="wb-question-draft">Your question</label><textarea id="wb-question-draft" rows={2} maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="What would you like to know?" disabled={!connected}/>
        <div className="wb-composer-actions"><span>Your name is visible</span><button className="wb-primary-button" type="submit" disabled={disabled||!question.trim()}>Ask question<ArrowUp aria-hidden="true"/></button></div>
      </form>
    </>}
    {panel==='polls'&&<>
      {host&&data&&<div className="wb-poll-tools"><span>{data.polls.length} {data.polls.length===1?'poll':'polls'}</span><button ref={pollToggle} className="wb-text-button" aria-expanded={showPollEditor} aria-controls="wb-poll-editor" onClick={()=>setPollEditor(!showPollEditor)}>{showPollEditor?<X aria-hidden="true"/>:<Plus aria-hidden="true"/>}{showPollEditor?'Close editor':'Create a poll'}</button></div>}
      <div className="wb-engagement-content wb-polls-list">
        {host&&showPollEditor&&<form id="wb-poll-editor" className="wb-poll-builder" onSubmit={e=>{e.preventDefault();if(!disabled&&!activePoll&&pollQuestion.trim()&&options.every(o=>o.trim()))void send({action:'poll-create',text:pollQuestion,options},()=>{setPollQuestion('');setOptions(['','']);setPollEditor(false);pollToggle.current?.focus({preventScroll:true});});}}>
          <label htmlFor="wb-poll-question">Poll question</label><input ref={pollInput} id="wb-poll-question" maxLength={240} value={pollQuestion} onChange={e=>setPollQuestion(e.target.value)} placeholder="What would you like to ask?"/>
          <fieldset><legend>Answer options</legend>{options.map((o,i)=><label className="wb-poll-option-input" key={i}><span aria-hidden="true">{i+1}</span><input aria-label={`Option ${i+1}`} maxLength={100} value={o} placeholder={`Option ${i+1}`} onChange={e=>setOptions(prev=>prev.map((value,j)=>j===i?e.target.value:value))}/></label>)}</fieldset>
          <div className="wb-poll-editor-actions"><button className="wb-text-button" type="button" disabled={options.length>=6} onClick={()=>setOptions([...options,''])}><Plus aria-hidden="true"/>Add option</button><button className="wb-icon-button" type="button" disabled={options.length<=2} title="Remove last option" aria-label="Remove last option" onClick={()=>setOptions(options.slice(0,-1))}><Trash2 aria-hidden="true"/></button></div>
          {activePoll&&<p className="wb-engagement-hint">Close the current poll to launch another</p>}
          <button className="wb-primary-button" type="submit" disabled={disabled||!pollQuestion.trim()||options.some(o=>!o.trim())||activePoll}><ListChecks aria-hidden="true"/>Launch poll</button>
        </form>}
        {data&&!data.polls.length&&!(host&&showPollEditor)&&<EmptyPanel icon={ListChecks} title="No polls yet" description={host?'Create a poll to hear what your audience thinks.':'Polls from your host will appear here. Pick an answer to take part.'}/>}
        {data?.polls.map(p=>{const total=p.counts?.reduce((a,b)=>a+b,0)||0;return <article className="wb-poll-card" key={p.id}>
          <div className="wb-poll-meta"><span className="wb-poll-status" data-open={!p.closed}><i aria-hidden="true"/>{p.closed?'Closed':'Open'} poll</span>{p.choice!==null&&<span className="wb-poll-voted"><CheckCircle2 aria-hidden="true"/>Voted</span>}</div>
          <h3>{p.question}</h3>
          <div className="wb-poll-options">{p.options.map((o,i)=>{const percent=total?Math.round((p.counts?.[i]||0)/total*100):0;return <div className="wb-poll-option" data-selected={p.choice===i} key={i}>
            {!host&&p.choice===null&&!p.closed?<button className="wb-poll-choice" disabled={disabled} onClick={()=>void send({action:'vote',id:p.id,choice:i})}><Circle aria-hidden="true"/><span>{o}</span></button>:<div className="wb-poll-option-label"><span>{o}{p.choice===i&&<Check aria-label="Your vote"/>}</span>{p.counts&&<strong>{percent}%</strong>}</div>}
            {p.counts&&<div className="wb-poll-result"><progress max={Math.max(total,1)} value={p.counts[i]} aria-label={`${o}: ${p.counts[i]} votes`}/><small>{p.counts[i]} {p.counts[i]===1?'vote':'votes'}</small></div>}
          </div>;})}</div>
          <p className="wb-poll-summary">{p.counts?`${total} ${total===1?'response':'responses'}${host?` · ${p.showResults?'Results shared':'Only you can see results'}`:''}`:'Results appear when the host shares them'}</p>
          {host&&<div className="wb-poll-actions">{!p.closed&&<button className="wb-text-button" disabled={disabled} onClick={()=>void send({action:'poll-close',id:p.id})}>Close poll</button>}<button className="wb-secondary-button" disabled={disabled} onClick={()=>void send({action:'poll-results',id:p.id,value:!p.showResults})}>{p.showResults?'Hide results':'Share results'}</button></div>}
        </article>;})}
      </div>
    </>}
  </aside>;
}

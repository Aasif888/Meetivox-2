'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { webinarApi, type Webinar } from './webinar-api';
import './webinar-engagement.css';

type Message = {id:string;kind:'CHAT'|'QUESTION';body:string;name:string;host:boolean;pinned:boolean;answered:boolean;createdAt:string;votes:number;voted:boolean};
type Poll = {id:string;question:string;options:string[];closed:boolean;showResults:boolean;choice:number|null;counts:number[]|null};
type Snapshot = {chatEnabled:boolean;messages:Message[];polls:Poll[]};
type Command = {action:string;id?:string;text?:string;value?:boolean;options?:string[];choice?:number};
const tabs=['Chat','Q&A','Polls'] as const;

export function WebinarEngagement({webinar,host,accessToken,onClose,connected}:{webinar:Webinar;host:boolean;accessToken?:string;onClose:()=>void;connected:boolean}) {
  const [tab,setTab]=useState(0),[data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(''),[syncError,setSyncError]=useState(''),[busy,setBusy]=useState(false);
  const [chat,setChat]=useState(''),[question,setQuestion]=useState(''),[pollQuestion,setPollQuestion]=useState(''),[options,setOptions]=useState(['','']);
  const mounted=useRef(false),working=useRef(false),epoch=useRef(0),buttons=useRef<(HTMLButtonElement|null)[]>([]),list=useRef<HTMLDivElement>(null),follow=useRef(true);
  const drafts=useRef(new Map<string,{signature:string;id:string}>());
  const request=useCallback((command?:Command)=>host
    ? webinarApi<Snapshot>(`webinars/${webinar.id}/engagement`,command?'POST':'GET',command)
    : webinarApi<Snapshot>(`public/webinars/${webinar.slug}/engagement`,'POST',{token:accessToken,command}),[host,webinar.id,webinar.slug,accessToken]);
  useEffect(()=>{
    mounted.current=true; let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function poll(){const version=epoch.current;try{if(connected&&!working.current){const next=await request();if(!stopped&&version===epoch.current){setData(next);setSyncError('');}}}catch(e){if(!stopped&&version===epoch.current)setSyncError(e instanceof Error?e.message:'Could not refresh the conversation.');}finally{if(!stopped)timer=setTimeout(poll,5000);}}
    void poll();return()=>{stopped=true;mounted.current=false;clearTimeout(timer);};
  },[request,connected]);
  useEffect(()=>{if(tab===0&&follow.current&&list.current)list.current.scrollTop=list.current.scrollHeight;},[data,tab]);
  async function send(command:Command,onSuccess?:()=>void){
    if(working.current||!connected)return;working.current=true;epoch.current++;setBusy(true);setError('');
    // Preserve the request ID across retries after a lost response, but not across edited drafts.
    if(['chat','question','poll-create'].includes(command.action)){
      const signature=JSON.stringify(command),prior=drafts.current.get(command.action);
      const id=prior?.signature===signature?prior.id:crypto.randomUUID();drafts.current.set(command.action,{signature,id});command={...command,id};
    }
    try{const next=await request(command);if(mounted.current){setData(next);setSyncError('');drafts.current.delete(command.action);onSuccess?.();}}
    catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Action failed. Please retry.');}
    finally{working.current=false;if(mounted.current)setBusy(false);}
  }
  const disabled=busy||!connected||!data||!!syncError;
  const messages=data?.messages.filter(m=>m.kind==='CHAT')||[],questions=(data?.messages.filter(m=>m.kind==='QUESTION')||[]).sort((a,b)=>Number(a.answered)-Number(b.answered)||b.votes-a.votes),pinned=messages.find(m=>m.pinned);
  return <aside className="wb-engagement" aria-label="Webinar conversation">
    <header><h2>Conversation</h2><button onClick={onClose} aria-label="Close conversation"><X size={20}/></button></header>
    <div className="wb-engagement-tabs" role="tablist" aria-label="Conversation sections">{tabs.map((label,i)=><button ref={el=>{buttons.current[i]=el;}} key={label} id={`wb-tab-${i}`} role="tab" aria-selected={tab===i} aria-controls="wb-engagement-content" tabIndex={tab===i?0:-1} onClick={()=>setTab(i)} onKeyDown={e=>{const n=e.key==='ArrowRight'?(i+1)%3:e.key==='ArrowLeft'?(i+2)%3:e.key==='Home'?0:e.key==='End'?2:null;if(n!==null){e.preventDefault();setTab(n);buttons.current[n]?.focus();}}}>{label}</button>)}</div>
    {!connected&&<p className="wb-engagement-notice" role="status">Reconnect to participate.</p>}
    {syncError&&<p className="wb-engagement-error" role="status">{syncError} Updates will retry automatically.</p>}
    {error&&<p className="wb-engagement-error" role="alert">{error}</p>}
    {!data&&!syncError&&<p className="wb-engagement-notice" role="status">Loading conversation…</p>}
    <div id="wb-engagement-content" role="tabpanel" aria-labelledby={`wb-tab-${tab}`} className="wb-engagement-content" tabIndex={0}>
      {tab===0&&<>
        {host&&data&&<label className="wb-chat-setting"><input type="checkbox" checked={data.chatEnabled} disabled={disabled} onChange={e=>void send({action:'chat-setting',value:e.target.checked})}/> Allow attendee chat</label>}
        {data&&!data.chatEnabled&&<p className="wb-engagement-notice">Attendee chat is paused. Q&A and polls are still available.</p>}
        {pinned&&<div className="wb-pinned"><strong>Pinned by host</strong><p>{pinned.body}</p></div>}
        <div ref={list} className="wb-message-list" role="log" aria-label="Webinar messages" aria-live="polite" aria-relevant="additions" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<64;}}>
          {data&&!messages.length&&<p className="wb-engagement-empty">Start the conversation. Messages are visible to everyone in this webinar.</p>}
          {messages.map(m=><article key={m.id}><div className="wb-message-meta"><strong>{m.name}{m.host?' · Host':''}</strong><time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div><p>{m.body}</p>{host&&<div className="wb-message-actions"><button disabled={disabled} onClick={()=>void send({action:'pin',id:m.id,value:!m.pinned})}>{m.pinned?'Unpin':'Pin'}</button><button disabled={disabled} onClick={()=>void send({action:'delete',id:m.id})}>Delete</button></div>}</article>)}
        </div>
        {messages.length>=100&&<small className="wb-engagement-notice">Showing recent messages and the pinned message.</small>}
        <form className="wb-engagement-form" onSubmit={e=>{e.preventDefault();void send({action:'chat',text:chat},()=>{setChat('');follow.current=true;});}}><label htmlFor="wb-chat-draft">Message everyone</label><textarea id="wb-chat-draft" rows={2} maxLength={2000} value={chat} onChange={e=>setChat(e.target.value)} disabled={!connected||(!host&&data?.chatEnabled===false)} placeholder="Write a message…"/><button type="submit" disabled={disabled||!chat.trim()||(!host&&!data?.chatEnabled)}>Send</button></form>
      </>}
      {tab===1&&<>
        <p className="wb-engagement-notice">Ask a question or upvote one. Your display name is visible to everyone.</p>
        <div className="wb-question-list">{data&&!questions.length&&<p className="wb-engagement-empty">No questions yet.</p>}{questions.map(m=><article key={m.id}><div className="wb-message-meta"><strong>{m.name}</strong><span>{m.answered?'Answered':'Open'}</span></div><p>{m.body}</p><div className="wb-message-actions">{host?<span>{m.votes} upvotes</span>:<button disabled={disabled} aria-pressed={m.voted} onClick={()=>void send({action:'upvote',id:m.id,value:!m.voted})}>↑ {m.votes} {m.voted?'Upvoted':'Upvote'}</button>}{host&&<><button disabled={disabled} onClick={()=>void send({action:'answer',id:m.id,value:!m.answered})}>{m.answered?'Reopen':'Mark answered'}</button><button disabled={disabled} onClick={()=>void send({action:'delete',id:m.id})}>Delete</button></>}</div></article>)}</div>
        <form className="wb-engagement-form" onSubmit={e=>{e.preventDefault();void send({action:'question',text:question},()=>setQuestion(''));}}><label htmlFor="wb-question-draft">Your question</label><textarea id="wb-question-draft" rows={2} maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)}/><button type="submit" disabled={disabled||!question.trim()}>Ask question</button></form>
      </>}
      {tab===2&&<>
        {host&&<form className="wb-engagement-form wb-poll-builder" onSubmit={e=>{e.preventDefault();void send({action:'poll-create',text:pollQuestion,options},()=>{setPollQuestion('');setOptions(['','']);});}}><label htmlFor="wb-poll-question">New poll</label><input id="wb-poll-question" maxLength={240} value={pollQuestion} onChange={e=>setPollQuestion(e.target.value)} placeholder="What would you like to ask?"/>{options.map((o,i)=><label key={i}>Option {i+1}<input maxLength={100} value={o} onChange={e=>setOptions(prev=>prev.map((value,j)=>j===i?e.target.value:value))}/></label>)}<div className="wb-message-actions"><button type="button" disabled={options.length>=6} onClick={()=>setOptions([...options,''])}>Add option</button><button type="button" disabled={options.length<=2} onClick={()=>setOptions(options.slice(0,-1))}>Remove last</button></div><button type="submit" disabled={disabled||!pollQuestion.trim()||options.some(o=>!o.trim())||data?.polls.some(p=>!p.closed)}>Launch poll</button>{data?.polls.some(p=>!p.closed)&&<small>Close the current poll to launch another.</small>}</form>}
        {data&&!data.polls.length&&<p className="wb-engagement-empty">No polls yet. The host can launch a poll during the session.</p>}
        {data?.polls.map(p=>{const total=p.counts?.reduce((a,b)=>a+b,0)||0;return <article className="wb-poll" key={p.id}><div className="wb-message-meta"><strong>{p.closed?'Closed':'Open'} poll</strong>{p.choice!==null&&<span>Vote submitted</span>}</div><h3>{p.question}</h3><div className="wb-poll-options">{p.options.map((o,i)=><div key={i}>{!host&&p.choice===null&&!p.closed?<button disabled={disabled} onClick={()=>void send({action:'vote',id:p.id,choice:i})}>{o}</button>:<span>{o}{p.choice===i?' · Your vote':''}</span>}{p.counts&&<><progress max={Math.max(total,1)} value={p.counts[i]} aria-label={`${o}: ${p.counts[i]} votes`}/><small>{p.counts[i]} votes · {total?Math.round(p.counts[i]/total*100):0}%</small></>}</div>)}</div>{p.counts?<p className="wb-engagement-notice">{total} {total===1?'vote':'votes'}</p>:<p className="wb-engagement-notice">Results will appear when the host shares them.</p>}{host&&<div className="wb-message-actions">{!p.closed&&<button disabled={disabled} onClick={()=>void send({action:'poll-close',id:p.id})}>Close poll</button>}<button disabled={disabled} onClick={()=>void send({action:'poll-results',id:p.id,value:!p.showResults})}>{p.showResults?'Hide results':'Share results'}</button></div>}</article>;})}
      </>}
    </div>
    <small className="wb-engagement-refresh">Updates every 5 seconds</small>
  </aside>;
}

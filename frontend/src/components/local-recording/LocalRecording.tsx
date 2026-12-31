'use client';
import { useEffect, useRef, useState } from 'react';
import { RoomEvent, type Room, type RemoteParticipant } from 'livekit-client';
import { LocalRecorder } from './recorder';
import { captureBlob, downloadCapture } from './storage';
import './local-recording.css';
const topic='meetivox.local-recording.v1';
export function useLocalRecording(room:Room|null|undefined,title:string,host:boolean) {
  const controller=useRef<LocalRecorder|null>(null),stateRef=useRef('idle'),mounted=useRef(true);
  const [state,setState]=useState('idle'),[error,setError]=useState(''),[emergency,setEmergency]=useState<Blob>();
  const [notices,setNotices]=useState<string[]>([]),[seconds,setSeconds]=useState(0);
  const started=useRef(0),peers=useRef(new Map<string,{name:string;at:number}>());
  const announce=async(active:boolean)=>{if(room)await room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({active})),{reliable:true,topic});};
  useEffect(()=>{
    mounted.current=true;
    if(!room)return;
    const receive=(payload:Uint8Array,person?:RemoteParticipant,_kind?:unknown,dataTopic?:string)=>{
      if(dataTopic!==topic||!person||payload.length>100)return;
      try{const data=JSON.parse(new TextDecoder().decode(payload));if(data.active===true)peers.current.set(person.identity,{name:person.name||'A participant',at:Date.now()});else if(data.active===false)peers.current.delete(person.identity);setNotices([...peers.current.values()].map(p=>`${p.name}: local recording ${Date.now()-p.at>20000?'status not recently refreshed':'reported active'}.`));}catch{}
    };
    const disconnected=()=>{void controller.current?.stop();peers.current.clear();setNotices([]);};
    room.on(RoomEvent.DataReceived,receive).on(RoomEvent.Disconnected,disconnected);
    const timer=setInterval(()=>{
      for(const [id] of peers.current)if(!room.remoteParticipants.has(id))peers.current.delete(id);
      setNotices([...peers.current.values()].map(p=>`${p.name}: local recording ${Date.now()-p.at>20000?'status not recently refreshed':'reported active'}.`));
      if(stateRef.current==='recording') {setSeconds(Math.floor((Date.now()-started.current)/1000));void announce(true).catch(()=>{setError('Recording notice could not be delivered. Capture is stopping.');void controller.current?.stop();});}
    },5000);
    const guard=(event:BeforeUnloadEvent)=>{if(['starting','recording','stopping'].includes(stateRef.current)||stateRef.current==='recovery'){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',guard);
    return()=>{mounted.current=false;clearInterval(timer);window.removeEventListener('beforeunload',guard);room.off(RoomEvent.DataReceived,receive).off(RoomEvent.Disconnected,disconnected);void controller.current?.stop();void announce(false).catch(()=>{});};
  },[room]);
  async function start() {
    if(!host||!room||['starting','recording','stopping','recovery'].includes(stateRef.current))return;
    if(!window.confirm('Record locally? Ask everyone for permission first. Select this meeting tab in the browser picker. Only the selected view and available meeting audio are captured. The file stays in this browser profile until you download or delete it.'))return;
    stateRef.current='starting';setState('starting');setError('');setEmergency(undefined);
    const recorder=new LocalRecorder(room,(next,message,recovery)=>{
      stateRef.current=recovery?'recovery':next;
      if(mounted.current){setState(stateRef.current);if(message)setError(message);if(recovery)setEmergency(recovery);}
      if(['saved','interrupted'].includes(next))void announce(false).catch(()=>{});
    });controller.current=recorder;started.current=Date.now();setSeconds(0);
    try{await recorder.start(title,()=>announce(true));}
    catch(cause){stateRef.current='idle';if(mounted.current){setState('idle');setError(cause instanceof DOMException&&cause.name==='NotAllowedError'?'Screen capture was cancelled or denied.':cause instanceof Error?cause.message:'Local capture could not start.');}void announce(false).catch(()=>{});}
  }
  async function download(){try{const capture=controller.current?.capture;if(!capture)return;const blob=emergency||await captureBlob(capture.id,capture.mime);if(!blob.size)throw Error('No recorded data is available.');downloadCapture(blob,capture.id);}catch(cause){setError(cause instanceof Error?cause.message:'Download failed.');}}
  const stop=()=>controller.current?.stop()||Promise.resolve();
  const prepareLeave=async()=>{await stop();return stateRef.current!=='recovery'||window.confirm('The recovery file includes unsaved data. Download it before leaving. Leave and discard that unsaved portion?');};
  return {state,error,notices,seconds,start,stop,prepareLeave,download,emergency,active:['starting','recording','stopping'].includes(state)};
}
export function LocalRecordingActions({control}:{control:ReturnType<typeof useLocalRecording>}) {
  return <div className="recording-controls local-recording-controls"><strong>Local recording</strong>
    <p>Capture the selected tab or window and available meeting audio. Hidden video tiles are not captured. This stays in your browser and does not create an automatic AI recap.</p>
    <span role="status">{control.state==='recording'?`Recording locally · ${Math.floor(control.seconds/60)}:${String(control.seconds%60).padStart(2,'0')}`:control.state==='saved'?'Saved in this browser':control.state==='idle'?'Ready to record locally':control.state}</span>
    {control.active?<button disabled={control.state!=='recording'} onClick={()=>void control.stop()}>Stop local recording</button>:control.state!=='recovery'&&<button onClick={()=>void control.start()}>Start local recording</button>}
    {['saved','interrupted','recovery'].includes(control.state)&&<button onClick={()=>void control.download()}>{control.emergency?'Download recovery file':'Download local recording'}</button>}
    {control.error&&<p role="alert">{control.error}</p>}
    <a href="/local-recordings" target="_blank" rel="noopener noreferrer">Local recordings & offline transcription</a>
  </div>;
}

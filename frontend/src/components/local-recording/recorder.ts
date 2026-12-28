import { Room } from 'livekit-client';
import { createCapture, writeChunk, finishCapture, captureBlob, type LocalCapture } from './storage';
export const recordingMime = (supported:(mime:string)=>boolean) => ['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(supported);
export class LocalRecorder {
  private recorder?:MediaRecorder;
  private display?:MediaStream;
  private context?:AudioContext;
  private output?:MediaStreamAudioDestinationNode;
  private sources=new Map<MediaStreamTrack,MediaStreamAudioSourceNode>();
  private timer?:ReturnType<typeof setInterval>;
  private pending=Promise.resolve();
  private failedChunks:Blob[]=[];
  private failed=false;
  private sequence=0;
  private finish?:()=>void;
  private finished=Promise.resolve();
  private cancelled=false;
  capture?:LocalCapture;
  constructor(private room:Room,private update:(status:string,error?:string,emergency?:Blob)=>void) {}
  async start(title:string,announce:()=>Promise<void>) {
    if(!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder==='undefined')throw Error('Local recording is not supported in this browser. Use a desktop browser with screen capture support.');
    const mime=recordingMime(type=>MediaRecorder.isTypeSupported(type));
    if(!mime)throw Error('This browser has no supported video recording format.');
    try {
      // Call from the click before awaiting storage or network: browser requires user activation.
      this.display=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:24},audio:false});
      if(this.cancelled)throw Error('Recording was cancelled.');
      this.context=new AudioContext();await this.context.resume();
      this.output=this.context.createMediaStreamDestination();
      const compressor=this.context.createDynamicsCompressor();compressor.connect(this.output);
      const sync=()=>{
        const tracks=new Set<MediaStreamTrack>();
        for(const person of [this.room.localParticipant,...this.room.remoteParticipants.values()])for(const pub of person.audioTrackPublications.values()) {
          if(pub.track&&!pub.isMuted&&pub.track.mediaStreamTrack.readyState==='live')tracks.add(pub.track.mediaStreamTrack);
        }
        for(const [track,node] of this.sources)if(!tracks.has(track)){node.disconnect();this.sources.delete(track);}
        for(const track of tracks)if(!this.sources.has(track)) {
          const node=this.context!.createMediaStreamSource(new MediaStream([track]));node.connect(compressor);this.sources.set(track,node);
        }
      };
      sync();this.timer=setInterval(()=>{try{sync();}catch{this.failed=true;this.update('stopping','Meeting audio could not be captured. Stopping local recording.');void this.stop();}},500);
      const input=new MediaStream([...this.display.getVideoTracks(),...this.output.stream.getAudioTracks()]);
      this.recorder=new MediaRecorder(input,{mimeType:mime,videoBitsPerSecond:2500000,audioBitsPerSecond:128000});
      this.capture={id:crypto.randomUUID(),title,createdAt:Date.now(),mime:this.recorder.mimeType,state:'recording',bytes:0};
      await createCapture(this.capture);
      await announce();
      if(this.cancelled||this.display.getVideoTracks()[0]?.readyState!=='live')throw Error('Screen sharing ended before recording started.');
      this.finished=new Promise(resolve=>{this.finish=resolve;});
      this.recorder.ondataavailable=event=>{
        if(!event.data.size)return;const sequence=this.sequence++;
        this.pending=this.pending.then(async()=>{
          if(this.failed){this.failedChunks.push(event.data);return;}
          try{await writeChunk(this.capture!.id,sequence,event.data);}catch{this.failed=true;this.failedChunks.push(event.data);this.update('stopping','Browser storage is full or unavailable. Recording stopped; download the recovery file before leaving.');void this.stop();}
        });
      };
      this.recorder.onerror=()=>{this.failed=true;this.update('stopping','Capture failed. Saved chunks may be incomplete.');void this.stop();};
      this.recorder.onstop=()=>{void this.finalize();};
      this.display.getVideoTracks()[0].onended=()=>{void this.stop();};
      this.recorder.start(2000);this.update('recording');
    }catch(error){this.cleanup();this.finish?.();if(this.capture)await finishCapture(this.capture.id,'interrupted').catch(()=>{});throw error;}
  }
  async stop() {
    this.cancelled=true;
    if(this.recorder&&this.recorder.state!=='inactive'){this.update('stopping');this.recorder.stop();}
    return this.finished;
  }
  private async finalize() {
    this.cleanup();
    try {
      await this.pending;
      if(this.failed){
        const saved=await captureBlob(this.capture!.id,this.capture!.mime);
        const recovery=new Blob([saved,...this.failedChunks],{type:this.capture!.mime});
        await finishCapture(this.capture!.id,'interrupted').catch(()=>{});
        this.update('interrupted','Download the recovery file now; the browser copy may be incomplete.',recovery);
      }else{await finishCapture(this.capture!.id,'saved');this.update('saved');}
    }catch{this.update('interrupted','Could not finalize the recording. Open local recordings to recover saved chunks.');}
    finally{this.finish?.();}
  }
  private cleanup() {
    clearInterval(this.timer);for(const node of this.sources.values())node.disconnect();this.sources.clear();
    this.display?.getTracks().forEach(track=>track.stop());this.output?.stream.getTracks().forEach(track=>track.stop());
    void this.context?.close().catch(()=>{});
  }
}

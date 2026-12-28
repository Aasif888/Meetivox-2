/** Replace an expired media source only after remembering the user's playback state. */
export function createRecordingPlayback(video: HTMLVideoElement, renew:()=>Promise<string>, notify:(busy:boolean,error:string|null)=>void) {
  let disposed=false,flight:Promise<void>|null=null,position=0,playing=!video.paused;
  let sourceIssued=Date.now(),fresh:{url:string;at:number}|null=null,recoveries=0;
  let restore:(()=>void)|null=null;
  const remember=()=>{if(!restore && video.currentTime>0)position=video.currentTime;};
  const replace=(url:string,issued:number)=>{
    remember();const resume=playing,rate=video.playbackRate;
    if(restore)video.removeEventListener('loadedmetadata',restore);
    restore=()=>{
      if(disposed)return;
      const target=Number.isFinite(video.duration)?Math.min(position,Math.max(0,video.duration-0.05)):position;
      video.currentTime=target;video.playbackRate=rate;restore=null;
      if(resume)void video.play().catch(()=>{notify(false,'Press Play to resume playback.');});
      else video.pause();
    };
    video.addEventListener('loadedmetadata',restore,{once:true});
    sourceIssued=issued;video.src=url;video.load();
  };
  const refresh=(apply:boolean,manual=false):Promise<void>=>{
    if(disposed)return Promise.resolve();
    if(flight)return flight.then(()=>apply&&!disposed?refresh(true,manual):undefined);
    if(manual)recoveries=0;
    if(apply&&++recoveries>2){notify(false,'This video could not be played. Retry the link, or download the recording if permitted.');return Promise.resolve();}
    notify(true,null);
    flight=(async()=>{
      try{
        if(!fresh||Date.now()-fresh.at>60000)fresh={url:await renew(),at:Date.now()};
        if(disposed)return;
        if(apply){replace(fresh.url,fresh.at);fresh=null;}
        notify(false,null);
      }catch{if(!disposed)notify(false,'The playback link could not be refreshed. Check your connection or access, then retry.');}
      finally{flight=null;}
    })();return flight;
  };
  const onPlay=()=>{playing=true;if(Date.now()-sourceIssued>100000)void refresh(true);};
  const onPause=()=>{if(!restore&&!video.error)playing=false;};
  const onSeek=()=>{remember();if(!restore&&Date.now()-sourceIssued>100000)void refresh(true);};
  const onError=()=>{remember();void refresh(true);};
  const onPlaying=()=>{recoveries=0;};
  video.addEventListener('timeupdate',remember);video.addEventListener('play',onPlay);video.addEventListener('pause',onPause);
  video.addEventListener('seeking',onSeek);video.addEventListener('error',onError);video.addEventListener('playing',onPlaying);
  // Fetch ahead without reloading a healthy video every 80 seconds.
  const timer=setInterval(()=>{if(!video.paused&&!video.ended&&Date.now()-sourceIssued>80000&&(!fresh||Date.now()-fresh.at>60000))void refresh(false);},10000);
  return {refresh:()=>refresh(true,true),dispose(){disposed=true;clearInterval(timer);if(restore)video.removeEventListener('loadedmetadata',restore);
    video.removeEventListener('timeupdate',remember);video.removeEventListener('play',onPlay);video.removeEventListener('pause',onPause);
    video.removeEventListener('seeking',onSeek);video.removeEventListener('error',onError);video.removeEventListener('playing',onPlaying);
  }};
}

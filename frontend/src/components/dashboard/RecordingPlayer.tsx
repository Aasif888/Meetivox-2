'use client';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, RotateCw } from 'lucide-react';
import { Dialog } from './Dialog';
import { createRecordingPlayback } from '@/lib/recording-playback';

export function RecordingPlayer({
  title,
  initialUrl,
  onClose,
  onRenew,
  startTime = 0,
}: {
  title: string;
  initialUrl: string;
  onClose: () => void;
  onRenew: () => Promise<string>;
  startTime?: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [renewing, setRenewing] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const renewRef=useRef(onRenew);renewRef.current=onRenew;
  const playback=useRef<ReturnType<typeof createRecordingPlayback>|null>(null);
  const initialSeek = useRef(false);
  useEffect(()=>{
    const video=videoRef.current;if(!video)return;
    initialSeek.current=false;
    // Restore the source after React's development effect cleanup, and reset
    // playback state when a different recording or source passage is opened.
    if(video.getAttribute('src')!==initialUrl){video.src=initialUrl;video.load();}
    playback.current=createRecordingPlayback(video,()=>renewRef.current(),(busy,error)=>{setRenewing(busy);setPlayerError(error);});
    return()=>{playback.current?.dispose();playback.current=null;video.pause();video.removeAttribute('src');video.load();};
  },[initialUrl,startTime]);

  return (
    <Dialog title={title} onClose={onClose}>
      <div className="relative">
        <video
          ref={videoRef}
          className="recording-player w-full rounded-lg bg-black"
          src={initialUrl}
          controls
          autoPlay
          onLoadedMetadata={event => {
            if (initialSeek.current) return;
            initialSeek.current = true;
            if (Number.isFinite(startTime) && startTime > 0) event.currentTarget.currentTime = Math.min(startTime, Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : startTime);
          }}
          controlsList="nodownload"
        />
        {renewing && (
          <div
            className="absolute top-3 right-3 flex items-center gap-1.5 rounded-md bg-slate-900/80 px-2.5 py-1 text-xs text-slate-200 backdrop-blur-sm"
            role="status"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
            <span>Securing link…</span>
          </div>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
        <p>Playback links refresh when needed. Your position and pause state are preserved.</p>
        <button
          type="button"
          onClick={() => void playback.current?.refresh()}
          disabled={renewing}
          className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
        >
          <RotateCw className={`h-3 w-3 ${renewing ? 'animate-spin' : ''}`} />
          <span>Refresh link</span>
        </button>
      </div>

      {playerError && (
        <div className="mt-2 flex items-center gap-2 rounded-md bg-rose-50 p-2 text-xs text-rose-700" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{playerError}</span>
        </div>
      )}
    </Dialog>
  );
}


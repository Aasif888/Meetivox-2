'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Camera, CameraOff, Mic, MicOff, Settings2 } from 'lucide-react';
import { DeviceSettings } from './DeviceSettings';
import type { usePreviewMedia } from './usePreviewMedia';

/** Shared, private device check for meeting and webinar hosts. */
export function PrejoinPreview({ media, identity, disabled = false, help = 'You can join with your mic and camera off.' }: {
  media: ReturnType<typeof usePreviewMedia>; identity: string; disabled?: boolean; help?: string;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const [settings, setSettings] = useState(false);
  const id = useId();
  const initials = identity.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'H';
  useEffect(() => {
    const video = preview.current;
    if (video) video.srcObject = media.tracks.video ? new MediaStream([media.tracks.video]) : null;
    return () => { if (video) video.srcObject = null; };
  }, [media.tracks.video]);

  return <section className="preview-column" aria-label="Camera and microphone preview">
    <div className="camera-preview">
      {media.tracks.video && <video ref={preview} autoPlay playsInline muted className={media.preferences.mirror ? 'mirrored' : ''} />}
      {!media.tracks.video && <div className="camera-off"><span aria-hidden="true">{initials}</span><p>{media.busy.video ? 'Opening camera…' : 'Camera is off'}</p></div>}
      <span className="preview-label">Only you can see this preview</span>
    </div>
    <div className="preview-controls">
      <button type="button" className="device-toggle" data-state={media.errors.audio ? 'error' : media.tracks.audio ? 'on' : 'off'}
        disabled={media.busy.audio || disabled} aria-pressed={!!media.tracks.audio}
        aria-label={media.tracks.audio ? 'Mute microphone' : 'Enable microphone'} aria-describedby={media.errors.audio ? `${id}-audio` : undefined}
        onClick={() => { if (media.tracks.audio) media.stop('audio'); else { media.updatePreferences({ computerAudio: true }); void media.start('audio', { ...media.preferences, computerAudio: true }); } }}>
        {media.tracks.audio ? <Mic /> : <MicOff />}<span>{media.busy.audio ? 'Opening…' : !media.preferences.computerAudio ? 'Audio off' : media.errors.audio ? 'Check mic' : media.tracks.audio ? 'Mic on' : 'Enable mic'}</span>
      </button>
      <button type="button" className="device-toggle" data-state={media.errors.video ? 'error' : media.tracks.video ? 'on' : 'off'}
        disabled={media.busy.video || disabled} aria-pressed={!!media.tracks.video}
        aria-label={media.tracks.video ? 'Turn camera off' : 'Enable camera'} aria-describedby={media.errors.video ? `${id}-video` : undefined}
        onClick={() => media.tracks.video ? media.stop('video') : void media.start('video')}>
        {media.tracks.video ? <Camera /> : <CameraOff />}<span>{media.busy.video ? 'Opening…' : media.errors.video ? 'Check camera' : media.tracks.video ? 'Camera on' : 'Enable camera'}</span>
      </button>
      <button type="button" className="device-toggle" disabled={disabled} onClick={() => setSettings(true)} aria-haspopup="dialog"><Settings2 /><span>Settings</span></button>
    </div>
    {media.tracks.audio && <div className="microphone-meter"><span>Microphone input</span><meter min="0" max="100" value={media.level} aria-label="Microphone input level" /></div>}
    <p className="preview-help">{help}</p>
    {(['video', 'audio'] as const).map(kind => media.errors[kind] && <p className="meeting-error" role="alert" id={`${id}-${kind}`} key={kind}>{kind === 'video' ? 'Camera: ' : 'Microphone: '}{media.errors[kind]}</p>)}
    {settings && <DeviceSettings media={media} onClose={() => setSettings(false)} />}
  </section>;
}

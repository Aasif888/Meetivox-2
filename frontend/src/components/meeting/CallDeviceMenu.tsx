'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Check, ChevronDown, Mic, MicOff, Volume2 } from 'lucide-react';
import { MeetingPopover } from './MeetingPopover';
import { deviceChoices, deviceLabel } from './media-devices';
import type { useCallDevices } from './useCallDevices';

type Controls = ReturnType<typeof useCallDevices>;
function CameraPreview({ track, enabled, mirror }: { track?: MediaStreamTrack; enabled: boolean; mirror: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    setUnavailable(false);
    if (!video || !enabled || !track) return;
    let disposed = false;
    video.srcObject = new MediaStream([track]);
    void video.play().catch(error => {
      if (!disposed && error?.name !== 'AbortError') setUnavailable(true);
    });
    // The preview borrows the call track. Closing settings must never stop it.
    return () => { disposed = true; video.srcObject = null; };
  }, [track, enabled]);
  return <div className="call-device-camera-preview" aria-label="Camera preview">
    {enabled && track ? <>
      <video ref={videoRef} autoPlay muted playsInline className={mirror ? 'is-mirrored' : undefined} aria-label="Live camera preview" />
      {unavailable && <div className="call-device-camera-placeholder" role="status"><CameraOff size={24} /><span>Preview unavailable. Try turning your camera off and on.</span></div>}
    </> : <div className="call-device-camera-placeholder"><CameraOff size={24} /><span>Camera is off</span><small>Turn it on above to check your picture.</small></div>}
  </div>;
}

function MicrophoneLevel({ track, enabled }: { track?: MediaStreamTrack; enabled: boolean }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!enabled || !track) { setLevel(0); return; }
    const context = new AudioContext(), analyser = context.createAnalyser();
    analyser.fftSize = 256;
    const source = context.createMediaStreamSource(new MediaStream([track])); source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      setLevel(Math.min(100, Math.sqrt(samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length) * 500));
    }, 100);
    void context.resume().catch(() => {});
    // This meter never owns or stops the call's microphone track.
    return () => { clearInterval(timer); source.disconnect(); void context.close(); };
  }, [track, enabled]);
  return <div className="call-device-meter"><Mic size={16} /><meter min={0} max={100} value={level} aria-label="Microphone input level" /><span>{enabled ? 'Input level' : 'Mic off'}</span></div>;
}

export function CallDeviceMenu({ anchor, initialTab, controls, onClose }: {
  anchor: HTMLElement; initialTab: MediaDeviceKind; controls: Controls; onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [testMessage, setTestMessage] = useState('');
  const { devices, selected, preferences, pending, error, microphoneOn, cameraOn } = controls;
  useEffect(() => { void controls.refresh(); }, [controls.refresh]);
  const id = selected(tab), choices = deviceChoices(devices, tab, id);
  const isCamera = tab === 'videoinput', isOutput = tab === 'audiooutput';
  const on = isCamera ? cameraOn : isOutput ? preferences.computerAudio : microphoneOn;
  const title = isCamera ? 'Camera' : isOutput ? 'Meeting sound' : 'Microphone';
  const knownNames = devices.some(device => device.kind === tab && device.label && device.deviceId);
  const unavailableOutput = isOutput && !controls.sinkSupported;
  const changeTab = (kind: MediaDeviceKind) => { setTab(kind); setTestMessage(''); controls.clearError(); };
  const toggle = () => isCamera ? controls.setCamera(!cameraOn) : isOutput ? controls.setComputerAudio(!preferences.computerAudio) : controls.setMicrophone(!microphoneOn);
  return <MeetingPopover anchor={anchor} title="Camera and audio" align="start" className="call-device-popover" onClose={onClose}>
    <div className="call-device-tabs" role="tablist" aria-label="Device type">
      {(['audioinput', 'audiooutput', 'videoinput'] as const).map(kind => <button key={kind} role="tab" id={`device-tab-${kind}`} aria-controls="call-device-panel" aria-selected={tab === kind} tabIndex={tab === kind ? 0 : -1} onClick={() => changeTab(kind)} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const kinds = ['audioinput', 'audiooutput', 'videoinput'] as const, index = kinds.indexOf(kind);
        const next = kinds[event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (event.key === 'ArrowLeft' ? 2 : 1)) % 3];
        changeTab(next); document.getElementById(`device-tab-${next}`)?.focus();
      }}>{kind === 'audioinput' ? <Mic size={16} /> : kind === 'audiooutput' ? <Volume2 size={16} /> : <Camera size={16} />}{deviceLabel[kind]}</button>)}
    </div>
    <div id="call-device-panel" role="tabpanel" aria-labelledby={`device-tab-${tab}`}>
      <div className="call-device-state"><div><strong>{title}</strong><span role="status">{pending === tab ? 'Connecting…' : on ? 'On' : 'Off'}</span></div><button className="call-device-toggle" disabled={!!pending} aria-label={`${on ? 'Turn off' : 'Turn on'} ${title.toLowerCase()}`} aria-pressed={on} onClick={() => void toggle()}>{isCamera ? on ? <Camera size={20} /> : <CameraOff size={20} /> : isOutput ? <Volume2 size={20} /> : on ? <Mic size={20} /> : <MicOff size={20} />}</button></div>
      {isCamera && <CameraPreview track={controls.cameraTrack} enabled={cameraOn} mirror={preferences.mirror} />}
      {!knownNames && !unavailableOutput && <p className="call-device-help">{isOutput ? 'Allow microphone access to see available speakers.' : `Turn on your ${isCamera ? 'camera' : 'microphone'} to allow access and see available devices.`}</p>}
      {unavailableOutput ? <p className="call-device-help">This browser uses your system speaker. Choose an output in your device’s sound settings.</p> : <div className="call-device-list" role="group" aria-label={`Choose ${deviceLabel[tab].toLowerCase()}`}>
        {choices.map(choice => <button className="call-device-choice" key={choice.id} disabled={!!pending || choice.unavailable} aria-pressed={choice.id === id} onClick={() => void controls.switchDevice(tab, choice.id)}><span className="call-device-check">{choice.id === id && <Check size={18} />}</span><span>{choice.label}</span></button>)}
      </div>}
      {error && <p className="call-device-error" role="alert">{error}</p>}
      {tab === 'audioinput' && <MicrophoneLevel track={controls.microphoneTrack} enabled={microphoneOn} />}
      {isOutput && <div className="call-device-test"><button disabled={!!pending} onClick={() => void controls.testSpeaker().then(ok => setTestMessage(ok ? 'Test sound played. Check your speaker volume if you did not hear it.' : ''))}><Volume2 size={17} />Test speaker</button>{testMessage && <p role="status">{testMessage}</p>}</div>}
      {isCamera && <label className="call-device-mirror"><span>Mirror my preview</span><button role="switch" aria-label="Mirror my preview" aria-checked={preferences.mirror} onClick={() => controls.savePreferences({ mirror: !preferences.mirror })}><i /></button></label>}
    </div>
    <div className="call-device-current"><span>{choices.find(choice => choice.id === id)?.label || 'System default'}</span><ChevronDown size={14} aria-hidden="true" /></div>
  </MeetingPopover>;
}

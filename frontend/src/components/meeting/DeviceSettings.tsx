'use client';
import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../dashboard/Dialog';
import { usePreviewMedia } from './usePreviewMedia';
import { deviceChoices } from './media-devices';

export function DeviceSettings({ media, onClose }: { media: ReturnType<typeof usePreviewMedia>; onClose: () => void }) {
  const [testMessage, setTestMessage] = useState('');
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);
  useEffect(() => { void media.refreshDevices(); }, [media.refreshDevices]);
  async function testSpeaker() {
    cleanup.current();
    const context = new AudioContext(); const oscillator = context.createOscillator(); const gain = context.createGain();
    const destination = context.createMediaStreamDestination();
    const audio = new Audio(); audio.srcObject = destination.stream;
    oscillator.connect(gain); gain.connect(destination); gain.gain.value = 0.08; oscillator.frequency.value = 440;
    cleanup.current = () => { audio.pause(); audio.srcObject = null; destination.stream.getTracks().forEach(track => track.stop()); void context.close(); };
    try {
      if (media.sinkSupported && media.preferences.speakerId) await (audio as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }).setSinkId(media.preferences.speakerId);
      await context.resume(); await audio.play(); oscillator.start(); oscillator.stop(context.currentTime + 0.7);
      oscillator.onended = () => cleanup.current(); setTestMessage('A short tone is playing. If you cannot hear it, check your system volume or choose another output.');
    } catch { cleanup.current(); setTestMessage('Audio output could not be opened. Try your system default output.'); }
  }
  return <Dialog title="Device settings" onClose={onClose} className="device-settings-dialog"><div className="meeting-form">
    {(['videoinput', 'audioinput', 'audiooutput'] as const).map((kind, index) => {
      const key = (['cameraId', 'microphoneId', 'speakerId'] as const)[index];
      const label = ['Camera', 'Microphone', 'Speaker'][index];
      return <label key={kind}>{label}<select disabled={kind === 'audiooutput' && !media.sinkSupported} value={media.preferences[key] === 'default' ? '' : media.preferences[key]} onChange={event => { const next = { ...media.preferences, [key]: event.target.value }; media.updatePreferences({ [key]: event.target.value }); const trackKind = kind === 'videoinput' ? 'video' : 'audio'; if (kind !== 'audiooutput' && media.tracks[trackKind]) void media.start(trackKind, next); }}>{deviceChoices(media.devices, kind, media.preferences[key]).map(device => <option key={device.id} value={device.id} disabled={device.unavailable}>{device.label}</option>)}</select></label>;
    })}
    {!media.sinkSupported && <p className="ws-help">This browser uses your system speaker. Change it in your device’s sound settings.</p>}
    <button className="ws-button secondary" type="button" onClick={testSpeaker}>Test speaker</button><p role="status" className="ws-help">{testMessage}</p>
    <label>Video quality<select value={media.preferences.quality} onChange={event => { const quality = event.target.value as '360' | '720'; media.updatePreferences({ quality }); if (media.tracks.video) void media.start('video', { ...media.preferences, quality }); }}><option value="720">720p · Standard</option><option value="360">360p · Lower bandwidth</option></select></label>
    <label>Camera direction<select value={media.preferences.facing} onChange={event => { const facing = event.target.value as 'user' | 'environment'; media.updatePreferences({ facing, cameraId: '' }); if (media.tracks.video) void media.start('video', { ...media.preferences, facing, cameraId: '' }); }}><option value="user">Front camera</option><option value="environment">Rear camera, if available</option></select></label>
    {(['mirror', 'noiseSuppression', 'echoCancellation'] as const).map((key, i) => <label className="meeting-check" key={key}><input type="checkbox" checked={media.preferences[key]} onChange={event => { const value = event.target.checked; media.updatePreferences({ [key]: value }); if (key !== 'mirror' && media.tracks.audio) void media.start('audio', { ...media.preferences, [key]: value }); }} />{['Mirror my preview only', 'Browser noise suppression', 'Echo cancellation'][i]}</label>)}
    <p className="ws-help">Audio processing depends on your browser. Background blur and virtual backgrounds are not available yet.</p>
  </div></Dialog>;
}

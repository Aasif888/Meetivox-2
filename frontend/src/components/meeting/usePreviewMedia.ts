'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export type MediaPreferences = { cameraId: string; microphoneId: string; speakerId: string; mirror: boolean; noiseSuppression: boolean; echoCancellation: boolean; quality: '360' | '720'; facing: 'user' | 'environment'; computerAudio: boolean };
const defaults: MediaPreferences = { cameraId: '', microphoneId: '', speakerId: '', mirror: true, noiseSuppression: true, echoCancellation: true, quality: '720', facing: 'user', computerAudio: true };
function mediaError(error: unknown) {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'Permission was denied. Allow access in your browser’s site settings, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'That device is unavailable. Connect a device or choose another in settings.';
  if (name === 'NotReadableError') return 'The device is busy. Close other apps using it, then try again.';
  return 'Could not open this device. Check your connection and browser permissions, then try again.';
}
export function usePreviewMedia() {
  const [preferences, setPreferences] = useState<MediaPreferences>(defaults);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [tracks, setTracks] = useState<{ video?: MediaStreamTrack; audio?: MediaStreamTrack }>({});
  const owned = useRef<typeof tracks>({});
  const generations = useRef({ video: 0, audio: 0 });
  const alive = useRef(false);
  const [errors, setErrors] = useState({ video: '', audio: '' });
  const [busy, setBusy] = useState({ video: false, audio: false });
  const [level, setLevel] = useState(0);
  const [sinkSupported, setSinkSupported] = useState(false);
  const refreshDevices = useCallback(async () => {
    try { const list = await navigator.mediaDevices?.enumerateDevices(); if (alive.current && list) setDevices(list); } catch { /* Joining with devices off remains available. */ }
  }, []);
  useEffect(() => {
    alive.current = true;
    setSinkSupported('setSinkId' in HTMLMediaElement.prototype);
    try {
      const saved = JSON.parse(localStorage.getItem('meetivox.media') || '{}');
      const next = { ...defaults };
      for (const key of ['cameraId', 'microphoneId', 'speakerId'] as const) if (typeof saved[key] === 'string') next[key] = saved[key];
      for (const key of ['mirror', 'noiseSuppression', 'echoCancellation', 'computerAudio'] as const) if (typeof saved[key] === 'boolean') next[key] = saved[key];
      if (['360', '720'].includes(saved.quality)) next.quality = saved.quality;
      if (['user', 'environment'].includes(saved.facing)) next.facing = saved.facing;
      setPreferences(next);
    } catch { /* Storage can be disabled. */ }
    void refreshDevices();
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => { alive.current = false; generations.current.video++; generations.current.audio++; Object.values(owned.current).forEach(track => track?.stop()); owned.current = {}; navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices); };
  }, [refreshDevices]);
  function updatePreferences(next: Partial<MediaPreferences>) {
    setPreferences(previous => { const value = { ...previous, ...next }; try { localStorage.setItem('meetivox.media', JSON.stringify(value)); } catch {} return value; });
  }
  function stop(kind: 'video' | 'audio') {
    generations.current[kind]++;
    owned.current[kind]?.stop(); delete owned.current[kind];
    setTracks({ ...owned.current }); setBusy(value => ({ ...value, [kind]: false }));
  }
  async function start(kind: 'video' | 'audio', settings = preferences) {
    stop(kind);
    const generation = ++generations.current[kind];
    setErrors(value => ({ ...value, [kind]: '' }));
    if (!navigator.mediaDevices?.getUserMedia) { setErrors(value => ({ ...value, [kind]: 'Device access needs a supported browser and a secure connection (HTTPS). You can still join with devices off.' })); return; }
    setBusy(value => ({ ...value, [kind]: true }));
    const deviceId = kind === 'video' ? settings.cameraId : settings.microphoneId;
    const known = devices.some(device => device.deviceId === deviceId);
    const selected = deviceId && known ? { deviceId: { exact: deviceId } } : {};
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'video' ? { video: { ...selected, width: { ideal: settings.quality === '720' ? 1280 : 640 }, height: { ideal: Number(settings.quality) }, facingMode: { ideal: settings.facing } }, audio: false } : { audio: { ...selected, echoCancellation: settings.echoCancellation, noiseSuppression: settings.noiseSuppression }, video: false });
      if (!alive.current || generations.current[kind] !== generation) { stream.getTracks().forEach(track => track.stop()); return; }
      const track = stream.getTracks()[0];
      owned.current[kind] = track;
      track.onended = () => { if (owned.current[kind] === track) { delete owned.current[kind]; setTracks({ ...owned.current }); setErrors(value => ({ ...value, [kind]: 'The device disconnected. Choose a device and enable it again.' })); } };
      setTracks({ ...owned.current }); void refreshDevices();
    } catch (error) { if (alive.current && generation === generations.current[kind]) setErrors(value => ({ ...value, [kind]: mediaError(error) })); }
    finally { if (alive.current && generation === generations.current[kind]) setBusy(value => ({ ...value, [kind]: false })); }
  }
  useEffect(() => {
    if (!tracks.audio) { setLevel(0); return; }
    const context = new AudioContext();
    const analyser = context.createAnalyser(); analyser.fftSize = 256;
    const source = context.createMediaStreamSource(new MediaStream([tracks.audio])); source.connect(analyser);
    const values = new Uint8Array(analyser.fftSize);
    const timer = window.setInterval(() => { analyser.getByteTimeDomainData(values); setLevel(Math.min(100, Math.sqrt(values.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / values.length) * 500)); }, 100);
    void context.resume().catch(() => {});
    return () => { clearInterval(timer); source.disconnect(); void context.close(); };
  }, [tracks.audio]);
  // Transfer ownership only after the user clicks Join. Unmount cleanup must
  // never stop tracks that now belong to the active room.
  function takeTracks() { generations.current.video++; generations.current.audio++; const result = owned.current; Object.values(result).forEach(track => { if (track) track.onended = null; }); owned.current = {}; setTracks({}); return result; }
  return { preferences, updatePreferences, devices, tracks, errors, busy, level, sinkSupported, start, stop, takeTracks };
}

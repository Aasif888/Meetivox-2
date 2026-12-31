'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LocalAudioTrack, LocalVideoTrack, Room, RoomEvent, Track, type LocalTrack } from 'livekit-client';
import type { MediaPreferences } from './usePreviewMedia';
import { devicePreference, isPermissionError, mediaDeviceError } from './media-devices';

export type DevicePermissionChoice = 'microphone' | 'camera' | 'both';

export function useCallDevices(room: Room, initial: MediaPreferences) {
  const [preferences, setPreferences] = useState(initial);
  const prefs = useRef(initial);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [pending, setPending] = useState<MediaDeviceKind | null>(null);
  const [error, setError] = useState('');
  const [permissionRequest, setPermissionRequest] = useState<'microphone' | 'camera' | null>(null);
  const [permissionStates, setPermissionStates] = useState<Partial<Record<'microphone' | 'camera', PermissionState>>>({});
  const permissionGeneration = useRef(0);
  const [, setRevision] = useState(0);
  const [sinkSupported, setSinkSupported] = useState(false);
  const alive = useRef(false), generation = useRef(0);
  const locked = useRef<{ cancelCapture?: () => void } | null>(null);
  const testCleanup = useRef<() => void>(() => {});
  const local = room.localParticipant;
  const savePreferences = useCallback((patch: Partial<MediaPreferences>) => {
    prefs.current = { ...prefs.current, ...patch };
    setPreferences(prefs.current);
    try { localStorage.setItem('meetivox.media', JSON.stringify(prefs.current)); } catch { /* Per-call choices still work. */ }
  }, []);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      // Opening settings never turns on hardware or prompts for permissions.
      const list = await navigator.mediaDevices?.enumerateDevices();
      if (alive.current && current === generation.current && list) setDevices(list);
    } catch { /* Explicit enable/switch actions report actionable errors. */ }
  }, []);
  useEffect(() => {
    alive.current = true;
    setSinkSupported('setSinkId' in HTMLMediaElement.prototype);
    const sync = () => { if (alive.current) { setRevision(value => value + 1); void refresh(); } };
    const active = (kind: MediaDeviceKind, id: string) => {
      // LiveKit also emits this when an unplugged device falls back to another one.
      savePreferences({ [devicePreference[kind]]: id === 'default' ? '' : id }); sync();
    };
    const events = [RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.MediaDevicesChanged];
    events.forEach(event => room.on(event, sync)); room.on(RoomEvent.ActiveDeviceChanged, active);
    navigator.mediaDevices?.addEventListener('devicechange', sync);
    window.addEventListener('focus', sync);
    const permissionCleanups: (() => void)[] = [];
    for (const name of ['microphone', 'camera'] as const) {
      void navigator.permissions?.query({ name: name as PermissionName }).then(permission => {
        if (!alive.current) return;
        const update = () => {
          if (alive.current) {
            setPermissionStates(states => ({ ...states, [name]: permission.state }));
            if (permission.state === 'granted') setError(previous => previous.startsWith('Access ') ? '' : previous);
            sync();
          }
        };
        update(); permission.addEventListener('change', update);
        permissionCleanups.push(() => permission.removeEventListener('change', update));
      }).catch(() => {});
    }
    sync();
    return () => {
      alive.current = false; generation.current++; permissionGeneration.current++; testCleanup.current();
      events.forEach(event => room.off(event, sync)); room.off(RoomEvent.ActiveDeviceChanged, active);
      navigator.mediaDevices?.removeEventListener('devicechange', sync); window.removeEventListener('focus', sync);
      permissionCleanups.forEach(cleanup => cleanup());
    };
  }, [room, refresh, savePreferences]);

  const microphone = local.getTrackPublication(Track.Source.Microphone)?.track;
  const camera = local.getTrackPublication(Track.Source.Camera)?.track;
  const microphoneTrack = microphone?.mediaStreamTrack;
  const cameraTrack = camera?.mediaStreamTrack;
  const microphoneOn = preferences.computerAudio && local.isMicrophoneEnabled && microphoneTrack?.readyState === 'live' && microphoneTrack.enabled && !microphoneTrack.muted;
  const cameraOn = local.isCameraEnabled && cameraTrack?.readyState === 'live' && cameraTrack.enabled && !cameraTrack.muted;
  useEffect(() => {
    const sync = () => { setRevision(value => value + 1); void refresh(); };
    const tracks = [microphoneTrack, cameraTrack].filter((track): track is MediaStreamTrack => !!track);
    for (const track of tracks) for (const event of ['ended', 'mute', 'unmute']) track.addEventListener(event, sync);
    // A newly granted device can become unmuted between render and effect setup.
    // Re-read after subscribing so the toolbar cannot remain stuck on Off.
    if (tracks.length) sync();
    return () => { for (const track of tracks) for (const event of ['ended', 'mute', 'unmute']) track.removeEventListener(event, sync); };
  }, [microphoneTrack, cameraTrack, refresh]);

  function selected(kind: MediaDeviceKind) {
    const track = kind === 'audioinput' ? microphone : kind === 'videoinput' ? camera : undefined;
    // A muted publication can still refer to the previous device until unmute.
    const liveId = track && !track.isMuted && track.mediaStreamTrack.readyState === 'live' ? track.mediaStreamTrack.getSettings().deviceId : undefined;
    const id = liveId || room.getActiveDevice(kind) || preferences[devicePreference[kind]];
    return id === 'default' ? '' : id || '';
  }
  async function reportPermissionError(cause: unknown, choice: DevicePermissionChoice, current?: () => boolean) {
    const version = permissionGeneration.current;
    const isCurrent = current || (() => alive.current && version === permissionGeneration.current);
    const names = choice === 'both' ? ['microphone', 'camera'] as const : [choice];
    const states = await Promise.all(names.map(async name => {
      try { return [name, (await navigator.permissions.query({ name: name as PermissionName })).state] as const; }
      catch { return [name, undefined] as const; }
    }));
    if (!isCurrent()) return;
    setPermissionStates(previous => ({ ...previous, ...Object.fromEntries(states) }));
    setError(mediaDeviceError(cause, states.some(([, state]) => state === 'denied') ? 'denied' : 'prompt'));
  }
  async function run(kind: MediaDeviceKind, operation: (lock: { cancelCapture?: () => void }) => Promise<void>, current = () => alive.current, choice?: DevicePermissionChoice) {
    if (locked.current) return false;
    const lock = {}; locked.current = lock; setPending(kind); setError('');
    try { await operation(lock); return true; }
    catch (cause) {
      if (alive.current && current()) {
        if (isPermissionError(cause) && kind !== 'audiooutput') await reportPermissionError(cause, choice || (kind === 'audioinput' ? 'microphone' : 'camera'), current);
        else setError(mediaDeviceError(cause));
      }
      return false;
    }
    finally {
      // An abandoned browser prompt may settle after a newer request starts.
      if (locked.current === lock) {
        locked.current = null;
        if (alive.current) { setPending(null); setRevision(value => value + 1); void refresh(); }
      }
    }
  }
  function needsPermission(kind: 'microphone' | 'camera') {
    const track = local.getTrackPublication(kind === 'microphone' ? Track.Source.Microphone : Track.Source.Camera)?.track;
    if (track?.mediaStreamTrack.readyState === 'live' || permissionStates[kind] === 'granted') return false;
    // Some browsers cannot query camera/mic permissions. Visible hardware names
    // are a fallback only when the permission state is unknown.
    return permissionStates[kind] !== undefined || !devices.some(device => device.kind === (kind === 'microphone' ? 'audioinput' : 'videoinput') && device.label && device.deviceId);
  }
  function showPermission(kind: 'microphone' | 'camera') {
    if (locked.current) return;
    permissionGeneration.current++; setError(''); setPermissionRequest(kind);
  }
  function dismissPermission() {
    permissionGeneration.current++;
    locked.current?.cancelCapture?.();
    setPermissionRequest(null); setError('');
  }
  async function allowDevices(choice: DevicePermissionChoice, stream?: MediaStream) {
    if (locked.current || !alive.current) { stream?.getTracks().forEach(track => track.stop()); return false; }
    const version = permissionGeneration.current;
    const current = () => alive.current && version === permissionGeneration.current;
    const wanted = [
      ...(choice !== 'camera' ? [Track.Source.Microphone] : []),
      ...(choice !== 'microphone' ? [Track.Source.Camera] : []),
    ];
    const existing = wanted.map(source => ({ source, track: local.getTrackPublication(source)?.track }));
    const missing = existing.filter(item => item.track?.mediaStreamTrack.readyState !== 'live');
    const reused = existing.filter(item => item.track?.mediaStreamTrack.readyState === 'live');
    const wasMuted = new Set(reused.filter(item => item.track?.isMuted).map(item => item.track));
    const created: LocalTrack[] = [], published: LocalTrack[] = [], unmuted: LocalTrack[] = [];
    const ok = await run(choice === 'camera' ? 'videoinput' : 'audioinput', async lock => {
      let complete = false;
      try {
        if (stream) {
          // The native control already acquired consent and media. Adopt that
          // capture rather than opening a second browser permission request.
          for (const mediaTrack of stream.getTracks()) {
            const source = mediaTrack.kind === 'audio' ? Track.Source.Microphone : Track.Source.Camera;
            if (!missing.some(item => item.source === source)) { mediaTrack.stop(); continue; }
            const constraints = { ...mediaTrack.getConstraints(), deviceId: mediaTrack.getSettings().deviceId };
            const track = mediaTrack.kind === 'audio' ? new LocalAudioTrack(mediaTrack, constraints, false) : new LocalVideoTrack(mediaTrack, constraints, false);
            track.source = source; track.mediaStream = stream; created.push(track);
          }
          if (missing.some(item => !created.some(track => track.source === item.source && track.mediaStreamTrack.readyState === 'live'))) throw new DOMException('Capture ended', 'NotReadableError');
        } else if (missing.length) {
          // getUserMedia has no abort signal. Release only its waiting lock on
          // Cancel; the stale result below still stops every late-granted track.
          lock.cancelCapture = () => {
            if (locked.current === lock) { locked.current = null; setPending(null); }
          };
          created.push(...await local.createTracks({
            audio: missing.some(item => item.source === Track.Source.Microphone) ? { deviceId: prefs.current.microphoneId || undefined, echoCancellation: prefs.current.echoCancellation, noiseSuppression: prefs.current.noiseSuppression } : false,
            video: missing.some(item => item.source === Track.Source.Camera) ? { deviceId: prefs.current.cameraId || undefined, resolution: { width: prefs.current.quality === '720' ? 1280 : 640, height: Number(prefs.current.quality) }, facingMode: prefs.current.facing } : false,
          }));
        }
        lock.cancelCapture = undefined;
        if (!current()) return;
        for (const item of missing) if (item.track) await local.unpublishTrack(item.track, true);
        for (const track of created) {
          if (!current()) return;
          await local.publishTrack(track); published.push(track);
        }
        for (const item of reused) { if (!current()) return; await item.track!.unmute(); unmuted.push(item.track!); }
        if (choice !== 'camera') await room.startAudio();
        if (!current()) return;
        if (choice !== 'camera') savePreferences({ computerAudio: true });
        complete = true;
      } finally {
        // Dismissing the card while the browser prompt is open must not enable
        // devices later. Release late grants and roll back partial publication.
        if (!complete) {
          await Promise.allSettled(published.map(track => local.unpublishTrack(track, true)));
          created.forEach(track => track.stop());
          stream?.getTracks().forEach(track => track.stop());
          await Promise.allSettled(unmuted.filter(track => wasMuted.has(track)).map(track => track.mute()));
        }
      }
    }, current, choice);
    if (ok && current()) { setPermissionRequest(null); void refresh(); }
    return ok && current();
  }
  async function setMicrophone(enabled: boolean) {
    if (enabled && needsPermission('microphone')) { showPermission('microphone'); return false; }
    return run('audioinput', async () => {
      if (enabled && !prefs.current.computerAudio) {
        await room.startAudio(); savePreferences({ computerAudio: true });
      }
      // Pre-join tracks are user-provided. A stopped track must be replaced, not unmuted.
      const existing = local.getTrackPublication(Track.Source.Microphone)?.track;
      if (enabled && existing?.mediaStreamTrack.readyState === 'ended') await local.unpublishTrack(existing, true);
      await local.setMicrophoneEnabled(enabled, { deviceId: prefs.current.microphoneId || undefined, echoCancellation: prefs.current.echoCancellation, noiseSuppression: prefs.current.noiseSuppression });
    });
  }
  async function setCamera(enabled: boolean) {
    if (enabled && needsPermission('camera')) { showPermission('camera'); return false; }
    return run('videoinput', async () => {
      const existing = local.getTrackPublication(Track.Source.Camera)?.track;
      if (enabled && existing?.mediaStreamTrack.readyState === 'ended') await local.unpublishTrack(existing, true);
      await local.setCameraEnabled(enabled, { deviceId: prefs.current.cameraId || undefined, resolution: { width: prefs.current.quality === '720' ? 1280 : 640, height: Number(prefs.current.quality) }, facingMode: prefs.current.facing });
    });
  }
  async function switchDevice(kind: MediaDeviceKind, id: string) {
    return run(kind, async () => {
      const success = await room.switchActiveDevice(kind, id || 'default');
      if (!success) throw new Error('Device selection failed');
      savePreferences({ [devicePreference[kind]]: id });
    });
  }
  async function setComputerAudio(enabled: boolean) {
    return run('audiooutput', async () => {
      if (enabled) await room.startAudio(); else await local.setMicrophoneEnabled(false);
      savePreferences({ computerAudio: enabled });
    });
  }
  async function testSpeaker() {
    return run('audiooutput', async () => {
      testCleanup.current();
      const context = new AudioContext(), destination = context.createMediaStreamDestination();
      const audio = new Audio(); audio.srcObject = destination.stream;
      const tone = context.createOscillator(), gain = context.createGain();
      tone.connect(gain); gain.connect(destination); gain.gain.value = .06; tone.frequency.value = 440;
      const cleanup = () => { audio.pause(); audio.srcObject = null; destination.stream.getTracks().forEach(track => track.stop()); if (context.state !== 'closed') void context.close(); };
      testCleanup.current = cleanup;
      try {
        if (sinkSupported) await audio.setSinkId(prefs.current.speakerId || 'default');
        await context.resume(); await audio.play(); tone.start(); tone.stop(context.currentTime + .6);
        tone.onended = cleanup;
      } catch (cause) { cleanup(); throw cause; }
    });
  }
  return { preferences, savePreferences, devices, pending, error, clearError: () => setError(''), refresh, sinkSupported, microphoneOn: !!microphoneOn, cameraOn: !!cameraOn, microphoneTrack, cameraTrack, selected, setMicrophone, setCamera, switchDevice, setComputerAudio, testSpeaker, permissionRequest, permissionStates, dismissPermission, allowDevices, reportPermissionError };
}

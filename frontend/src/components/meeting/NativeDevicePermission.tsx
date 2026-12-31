'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { MediaPreferences } from './usePreviewMedia';
import type { DevicePermissionChoice } from './useCallDevices';

type NativeMediaElement = HTMLElement & {
  setConstraints: (constraints: MediaTrackConstraints | { audio: MediaTrackConstraints; video: MediaTrackConstraints }) => void;
  stream?: MediaStream;
  track?: MediaStreamTrack;
  error?: DOMException;
};

export function supportsNativeDevicePermission(choice: DevicePermissionChoice) {
  if (typeof window === 'undefined' || !window.isSecureContext) return false;
  const tag = choice === 'both' ? 'usermedia' : choice;
  const constructor = choice === 'both' ? 'HTMLUserMediaElement' : choice === 'camera' ? 'HTMLCameraElement' : 'HTMLMicrophoneElement';
  return constructor in window && 'setConstraints' in document.createElement(tag);
}

// These are browser-owned capability controls, not imitations of browser UI.
// A trusted user click can reopen permission recovery even after a saved denial.
export function NativeDevicePermission({ choice, preferences, disabled, primary, onStream, onError, onCancel, onClick }: {
  choice: DevicePermissionChoice;
  preferences: MediaPreferences;
  disabled: boolean;
  primary?: boolean;
  onStream: (stream: MediaStream) => Promise<boolean>;
  onError: (error: unknown) => void;
  onCancel: () => void;
  onClick: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const element = useRef<NativeMediaElement | null>(null);
  const callbacks = useRef({ onStream, onError, onCancel, onClick, disabled });
  useLayoutEffect(() => { callbacks.current = { onStream, onError, onCancel, onClick, disabled }; });
  useLayoutEffect(() => {
    const control = document.createElement(choice === 'both' ? 'usermedia' : choice) as NativeMediaElement;
    control.className = `device-permission-native ${primary ? 'device-permission-native-primary' : ''}`;
    control.dataset.choice = choice;
    let disposed = false;
    const handedOff = new Set<MediaStreamTrack>();
    const receive = () => {
      const stream = control.stream || (control.track ? new MediaStream([control.track]) : undefined);
      if (!stream) return;
      const fresh = stream.getTracks().filter(track => !handedOff.has(track));
      if (!fresh.length) return;
      if (disposed || callbacks.current.disabled) { fresh.forEach(track => track.stop()); return; }
      fresh.forEach(track => handedOff.add(track));
      void callbacks.current.onStream(stream);
    };
    control.addEventListener(choice === 'both' ? 'stream' : 'track', receive);
    control.addEventListener('error', () => { if (!disposed) callbacks.current.onError(control.error); });
    control.addEventListener('cancel', () => { if (!disposed) callbacks.current.onCancel(); });
    control.addEventListener('click', () => { if (!disposed) callbacks.current.onClick(); });
    element.current = control; host.current?.append(control);
    return () => {
      disposed = true; control.remove(); element.current = null;
      // Keep the detached control's receive handler until any pending request
      // settles so a late grant is stopped. Published tracks belong to the call.
    };
  }, [choice, primary]);
  useLayoutEffect(() => {
    const audio: MediaTrackConstraints = { deviceId: preferences.microphoneId || undefined, echoCancellation: preferences.echoCancellation, noiseSuppression: preferences.noiseSuppression };
    const video: MediaTrackConstraints = { deviceId: preferences.cameraId || undefined, width: preferences.quality === '720' ? 1280 : 640, height: Number(preferences.quality), facingMode: preferences.facing };
    element.current?.setConstraints(choice === 'both' ? { audio, video } : choice === 'camera' ? video : audio);
  }, [choice, preferences]);
  useEffect(() => { if (element.current) element.current.inert = disabled; }, [disabled]);
  return <div className="device-permission-native-host" ref={host} />;
}

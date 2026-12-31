'use client';
import { useEffect, useState } from 'react';
import { Camera, Mic } from 'lucide-react';
import { Dialog } from '@/components/dashboard/Dialog';
import type { useCallDevices } from './useCallDevices';
import { NativeDevicePermission, supportsNativeDevicePermission } from './NativeDevicePermission';

export function DevicePermissionDialog({ controls }: { controls: ReturnType<typeof useCallDevices> }) {
  const kind = controls.permissionRequest;
  const [nativeSupport, setNativeSupport] = useState({ microphone: false, camera: false, both: false });
  useEffect(() => { setNativeSupport({ microphone: supportsNativeDevicePermission('microphone'), camera: supportsNativeDevicePermission('camera'), both: supportsNativeDevicePermission('both') }); }, []);
  useEffect(() => {
    if (!kind) return;
    const trigger = document.querySelector<HTMLButtonElement>(`[data-call-shortcut="${kind === 'camera' ? 'v' : 'm'}"]`);
    // Settings may have closed to open this card, so their original button no
    // longer exists. Restore focus to the matching call control instead.
    return () => { queueMicrotask(() => { if (!document.querySelector('dialog[open]') && trigger?.isConnected) trigger.focus(); }); };
  }, [kind]);
  if (!kind) return null;
  const camera = kind === 'camera';
  const blocked = controls.permissionStates[kind] === 'denied';
  const pending = !!controls.pending;
  const native = nativeSupport[kind];
  const nativeButton = (choice: 'microphone' | 'camera' | 'both', primary = false) => <NativeDevicePermission choice={choice} preferences={controls.preferences} disabled={pending} primary={primary}
    onStream={stream => controls.allowDevices(choice, stream)} onError={error => { void controls.reportPermissionError(error, choice); }}
    onCancel={controls.clearError} onClick={controls.clearError} />;
  return <Dialog title="Camera and microphone" onClose={controls.dismissPermission} className={`room-dialog device-permission-dialog ${native || nativeSupport.both ? 'device-permission-dialog-native' : ''}`}>
    <div className="device-permission-content">
      <div className="device-permission-symbols" aria-hidden="true"><span><Mic size={32} strokeWidth={1.5} /></span><span><Camera size={32} strokeWidth={1.5} /></span></div>
      <h3>{blocked ? `Allow ${camera ? 'camera' : 'microphone'} access` : camera ? 'Let people see you' : 'Be heard in your meeting'}</h3>
      <p>{blocked ? native ? `Your ${kind} is blocked. Select the button below to review access in your browser and allow it for this meeting.` : `Your browser has blocked your ${kind}. Open the site controls next to the address, allow access, then try again.` : `Choose how you’d like to join the conversation. You can turn your ${kind} off at any time.`}</p>
      <div className="device-permission-actions">
        {native ? nativeButton(kind, true) : <button className="device-permission-primary" disabled={pending} onClick={() => void controls.allowDevices(kind)}>{camera ? <Camera size={18} /> : <Mic size={18} />}{blocked ? `Try ${kind} again` : `Use ${kind}`}</button>}
        {!(camera ? controls.microphoneOn : controls.cameraOn) && (nativeSupport.both ? nativeButton('both') : <button className="device-permission-secondary" disabled={pending} onClick={() => void controls.allowDevices('both')}><Camera size={18} />Use microphone and camera</button>)}
      </div>
      <div className="device-permission-feedback">
        {controls.error && !(blocked && controls.error.startsWith('Access ')) && <p className="device-permission-error" role="alert">{controls.error}</p>}
        {(!native || !controls.error || blocked && controls.error.startsWith('Access ')) && <p className="device-permission-hint" role="status">{pending ? native ? 'Connecting your devices…' : 'Choose Allow in your browser’s prompt. We’ll connect your devices when access is granted.' : blocked && !native ? 'Once access is allowed, try again here.' : 'Choose Allow when your browser asks. Not ready? You can come back later.'}</p>}
      </div>
      <button className="device-permission-later" onClick={controls.dismissPermission}>{pending ? 'Cancel' : 'Not now'}</button>
    </div>
  </Dialog>;
}

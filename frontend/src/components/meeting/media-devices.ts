export const devicePreference = { audioinput: 'microphoneId', videoinput: 'cameraId', audiooutput: 'speakerId' } as const;
export const deviceLabel = { audioinput: 'Microphone', videoinput: 'Camera', audiooutput: 'Speaker' } as const;

export function isPermissionError(error: unknown) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  return name === 'NotAllowedError' || name === 'PermissionDeniedError';
}

export function mediaDeviceError(error: unknown, permission?: PermissionState) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (isPermissionError(error)) return permission === 'denied'
    ? 'Access is blocked. Allow this device in your browser’s site settings, then try again.'
    : 'Access wasn’t granted. You can try again when you’re ready.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'This device is no longer available. Connect it again or choose another device.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'This device could not start. Close other apps using it, then try again.';
  if (name === 'InvalidStateError') return 'The browser isn’t ready yet. Wait a moment, then try again.';
  return 'The device could not be opened. Check your browser permissions and try again.';
}

// Keep one default choice, with the actual hardware name when permission allows it.
// Empty IDs are permission placeholders, not selectable devices.
export function deviceChoices(devices: MediaDeviceInfo[], kind: MediaDeviceKind, selected = '') {
  const available = devices.filter(device => device.kind === kind && device.deviceId);
  const systemDefault = available.find(device => device.deviceId === 'default');
  const defaultName = systemDefault?.label.replace(/^default\s*[-–:]\s*/i, '').trim();
  const choices = [{ id: '', label: defaultName ? `System default · ${defaultName}` : 'System default', unavailable: false }];
  for (const device of available) {
    if (device.deviceId === 'default' || choices.some(choice => choice.id === device.deviceId)) continue;
    choices.push({ id: device.deviceId, label: device.label || `${deviceLabel[kind]} ${choices.length}`, unavailable: false });
  }
  if (selected && selected !== 'default' && !choices.some(choice => choice.id === selected)) {
    choices.push({ id: selected, label: 'Previously selected device · unavailable', unavailable: true });
  }
  return choices;
}

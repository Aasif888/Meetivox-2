'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { RoomEvent, type Room } from 'livekit-client';
import { Check, ChevronDown, Mic, Video } from 'lucide-react';
import { Dialog } from '../dashboard/Dialog';
import { deviceChoices, deviceLabel, mediaDeviceError } from '../meeting/media-devices';

type InputKind = 'audioinput' | 'videoinput';
const inputKinds = ['audioinput', 'videoinput'] as const;

// Keep this controller mounted while the room is open, including during a switch.
// Closing the dialog must not release its operation lock or stop any call tracks.
export function BroadcastDeviceSettings({ room, initialKind, disabled, onClose, onPendingChange }: {
  room: Room; initialKind: InputKind | null; disabled: boolean;
  onClose: () => void; onPendingChange: (pending: boolean) => void;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [expanded, setExpanded] = useState<InputKind | null>(null);
  const [pending, setPending] = useState<InputKind | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [, setRevision] = useState(0);
  const lock = useRef(false), alive = useRef(false);
  const restoreAfterSwitch = useRef<InputKind | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  const triggers = useRef<Partial<Record<InputKind, HTMLButtonElement | null>>>({});
  const id = useId();
  const open = initialKind !== null;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setExpanded(initialKind);
    if (initialKind) setError('');
  }, [initialKind]);
  useEffect(() => {
    if (!pending && restoreAfterSwitch.current) {
      if (open) triggers.current[restoreAfterSwitch.current]?.focus();
      restoreAfterSwitch.current = null;
    }
  }, [pending, open]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false, generation = 0;
    async function refresh() {
      const current = ++generation;
      setLoading(true);
      try {
        if (!navigator.mediaDevices?.enumerateDevices) throw new Error('Device enumeration unavailable');
        // Unlike Room.getLocalDevices(), this never starts capture to reveal names.
        const next = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled && current === generation) { setDevices(next); setListError(''); }
      } catch {
        if (!cancelled && current === generation) setListError('Could not refresh devices. Check browser permissions, then reopen settings.');
      } finally {
        if (!cancelled && current === generation) { setLoading(false); setRevision(value => value + 1); }
      }
    }
    const sync = () => { void refresh(); };
    const outside = (event: PointerEvent) => {
      if (!fields.current?.contains(event.target as Node)) setExpanded(null);
    };
    const events = [RoomEvent.ActiveDeviceChanged, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.MediaDevicesChanged];
    events.forEach(event => room.on(event, sync));
    navigator.mediaDevices?.addEventListener('devicechange', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('pointerdown', outside);
    void refresh();
    return () => {
      cancelled = true;
      events.forEach(event => room.off(event, sync));
      navigator.mediaDevices?.removeEventListener('devicechange', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('pointerdown', outside);
    };
  }, [room, open]);

  async function select(kind: InputKind, deviceId: string) {
    if (lock.current || disabled) return;
    lock.current = true; restoreAfterSwitch.current = kind;
    setPending(kind); setError(''); onPendingChange(true);
    try {
      const success = await room.switchActiveDevice(kind, deviceId || 'default');
      if (!success) throw new Error('Device selection failed');
      if (alive.current) setExpanded(null);
    } catch (cause) {
      if (alive.current) setError(mediaDeviceError(cause));
    } finally {
      lock.current = false;
      if (alive.current) { setPending(null); setRevision(value => value + 1); onPendingChange(false); }
    }
  }

  if (!open) return null;
  const namedDevices = inputKinds.every(kind => devices.some(device => device.kind === kind && device.label));
  return <Dialog title="Device settings" className="wb-live-dialog room-dialog wb-device-dialog" onClose={onClose}>
    <div className="wb-device-fields" ref={fields} onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        event.preventDefault(); event.stopPropagation();
        triggers.current[expanded]?.focus(); setExpanded(null);
      }
    }}>
      {inputKinds.map(kind => {
        const active = room.getActiveDevice(kind) || '';
        const selected = active === 'default' ? '' : active;
        const choices = deviceChoices(devices, kind, selected);
        const current = choices.find(choice => choice.id === selected);
        return <div className="wb-device-field" key={kind}>
          <span className="wb-device-label" id={`${id}-${kind}-label`}>{kind === 'audioinput' ? <Mic size={16}/> : <Video size={16}/>} {deviceLabel[kind]}</span>
          <button type="button" className="wb-device-trigger" ref={button => { triggers.current[kind] = button; }}
            aria-labelledby={`${id}-${kind}-label ${id}-${kind}-value`} aria-expanded={expanded === kind} aria-controls={`${id}-${kind}-choices`}
            disabled={disabled || !!pending} onClick={() => setExpanded(value => value === kind ? null : kind)}>
            <span id={`${id}-${kind}-value`} title={current?.label}>{current?.label || 'System default'}</span><ChevronDown size={18}/>
          </button>
          {expanded === kind && <div className="wb-device-options call-device-list" id={`${id}-${kind}-choices`} role="group" aria-labelledby={`${id}-${kind}-label`}>
            {choices.map(choice => <button type="button" className="call-device-choice" key={choice.id} aria-pressed={selected === choice.id}
              disabled={disabled || !!pending || choice.unavailable || (loading && !devices.length)} onClick={() => void select(kind, choice.id)}>
              <span className="call-device-check" aria-hidden="true">{selected === choice.id && <Check size={18}/>}</span><span>{choice.label}</span>
            </button>)}
          </div>}
        </div>;
      })}
      {(error || listError) && <p className="wb-device-error" role="alert">{error || listError}</p>}
      <p className="wb-device-help" role="status">{pending ? `Switching ${deviceLabel[pending].toLowerCase()}…` : loading ? 'Checking available devices…' : namedDevices ? 'Changes apply to this webinar.' : 'Device names appear after you allow access. Opening settings keeps your camera and microphone off if they were off.'}</p>
    </div>
  </Dialog>;
}

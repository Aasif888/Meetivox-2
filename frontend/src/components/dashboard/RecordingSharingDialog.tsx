'use client';
import { useEffect, useRef, useState } from 'react';
import { recordingRequest, type Recording } from '@/lib/recordings-api';
import { Dialog } from './Dialog';

type Sharing = { recapAudience: 'HOST' | 'JOINED'; allowDownloads: boolean };
export function RecordingSharingDialog({ item, token, onClose, onSaved }: {
  item: Recording; token: () => Promise<string>; onClose: () => void; onSaved: (settings: Sharing) => void;
}) {
  const [settings, setSettings] = useState<Sharing | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [attempt, setAttempt] = useState(0);
  const locked = useRef(false);
  const path = `/meetings/${item.meetingId}/sharing`;
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setSettings(null);
    void (async () => {
      try {
        const result = await recordingRequest<Sharing>(path, await token(), 'GET', AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
        if (!controller.signal.aborted) setSettings(result);
      } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Sharing settings could not be loaded.'); }
    })();
    return () => controller.abort();
  }, [path, token, attempt]);
  return <Dialog title="Share meeting content" onClose={() => { if (!locked.current) onClose(); }}>
    <p className="dialog-description">Choose who can see the AI recap, transcript, whiteboard notes and cloud recordings for “{item.title}”.</p>
    {!settings && !error && <p role="status">Loading sharing settings…</p>}
    {error && <p className="ws-field-error" role="alert">{error}</p>}
    {!settings && error && <button className="ws-button secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>}
    {settings && <form className="meeting-form" onSubmit={async event => {
      event.preventDefault(); if (locked.current) return;
      locked.current = true; setBusy(true); setError('');
      try {
        const result = await recordingRequest<Sharing>(path, await token(), 'POST', AbortSignal.timeout(20000), settings);
        onSaved(result);
      } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sharing could not be saved.'); }
      finally { locked.current = false; setBusy(false); }
    }}>
      <label>Who can access this meeting’s content?
        <select value={settings.recapAudience} disabled={busy} onChange={event => setSettings({ ...settings, recapAudience: event.target.value as Sharing['recapAudience'] })}>
          <option value="HOST">Only me</option><option value="JOINED">Participants who joined</option>
        </select>
      </label>
      <p className="ws-help">Participants must have joined with their signed-in account. Shared content appears after the meeting ends. Removed participants cannot access it.</p>
      <label className="meeting-check"><input type="checkbox" checked={settings.allowDownloads} disabled={busy || settings.recapAudience === 'HOST'} onChange={event => setSettings({ ...settings, allowDownloads: event.target.checked })} />Allow video and transcript downloads</label>
      <p className="ws-notice">Local recordings stay in the browser where they were saved. To share a local video, download it and send the file.</p>
      <div className="dialog-actions"><button type="button" className="ws-button secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="ws-button" disabled={busy}>{busy ? 'Saving…' : 'Save sharing'}</button></div>
    </form>}
  </Dialog>;
}

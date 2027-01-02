'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { meetingPath, meetingRequest, MeetingDetails } from '@/lib/meeting-api';
import { useMeetingShareUrl } from '@/components/auth/AppProviders';

export function CreateMeetingForm({ scheduled = false, onClose }: { scheduled?: boolean; onClose: () => void }) {
  const router = useRouter(); const creationKey = useRef(''); const locked = useRef(false);
  const shareUrl = useMeetingShareUrl();
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [created, setCreated] = useState<MeetingDetails | null>(null); const [copied, setCopied] = useState(false);
  if (created) return <div className="meeting-form"><p>Your meeting is scheduled. Share its link with your guests.</p><strong>{created.title}</strong><p>{created.scheduledAt && new Date(created.scheduledAt).toLocaleString()} · {created.timezone}</p><button className="ws-button" onClick={async () => { try { await navigator.clipboard.writeText(shareUrl(created.id)); setCopied(true); } catch { setError('Copy failed. Open the meeting and copy its address.'); } }}>{copied ? 'Link copied' : 'Copy meeting link'}</button><Link href={meetingPath(created.id)} className="ws-button secondary">Open Pre-Join</Link>{error && <p role="alert">{error}</p>}<button className="ws-button secondary" onClick={onClose}>Done</button></div>;
  return <form className="meeting-form" onSubmit={async event => {
    event.preventDefault(); if (locked.current) return; locked.current = true; setBusy(true); setError('');
    const values = new FormData(event.currentTarget);
    try {
      creationKey.current ||= crypto.randomUUID();
      const date = scheduled ? new Date(String(values.get('scheduledAt'))) : null;
      if (date && (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())) throw new Error('Choose a date and time in the future.');
      const result = await meetingRequest<MeetingDetails>('', { creationKey: creationKey.current, title: String(values.get('title')).trim(), scheduledAt: date?.toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, durationMinutes: Number(values.get('duration') || 60), allowGuests: values.get('allowGuests') === 'on', waitingRoom: values.get('waitingRoom') === 'on', passcode: values.get('passcode') || undefined, recapAudience: values.get('recapAudience') });
      if (scheduled) setCreated(result); else router.push(meetingPath(result.id));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create the meeting.'); }
    finally { locked.current = false; setBusy(false); }
  }}>
    <label>Meeting title<input name="title" required maxLength={120} placeholder="e.g. Weekly team catch-up" /></label>
    {scheduled && <><label>Date and time<input name="scheduledAt" type="datetime-local" required /></label><p className="ws-help">Uses your device timezone. The meeting opens 15 minutes before this time.</p><label>Duration<select name="duration" defaultValue="60"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option></select></label></>}
    <label className="meeting-check"><input name="allowGuests" type="checkbox" />Allow guests with the link</label>
    <label className="meeting-check"><input name="waitingRoom" type="checkbox" defaultChecked />Require host approval to join</label>
    <label>Passcode (optional)<input name="passcode" type="password" minLength={4} maxLength={64} autoComplete="new-password" /></label>
    <label>Recap and cloud recording access<select name="recapAudience" defaultValue="JOINED"><option value="JOINED">Participants who joined</option><option value="HOST">Only me</option></select></label>
    <p className="ws-help">By default, everyone who joins while signed in gets the recap and any cloud video in their account after the meeting ends.</p>
    <p className="ws-help">Meeting audio is processed automatically for your transcript and AI summary. Video recording stays off unless you select Record video in the meeting.</p>
    {error && <p className="ws-field-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button className="ws-button secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="ws-button" disabled={busy}>{busy ? 'Saving…' : scheduled ? 'Schedule meeting' : 'Create and continue'}</button></div>
  </form>;
}

'use client';
import { useId, useState } from 'react';
import { ArrowRight, Link as LinkIcon } from 'lucide-react';
import { parseMeetingIdentifier } from '@/lib/dashboard-api';
import { useRouter } from 'next/navigation';
import { meetingPath, validMeetingId } from '@/lib/meeting-api';

export function JoinMeetingPanel({ compact = false }: { compact?: boolean }) {
  const id = useId();
  const router = useRouter();
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  function validate() {
    if (!input.trim()) { setError(null); return; }
    try { parseMeetingIdentifier(input); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Enter a valid meeting code.'); }
  }
  return <section className={compact ? 'join-panel' : 'ws-card join-panel'}>
    {!compact && <div className="section-heading"><h2>Have an invite?</h2><LinkIcon aria-hidden="true" /></div>}
    {!compact && <p className="ws-muted">Join the conversation with a meeting link or code.</p>}
    <form onSubmit={event => { event.preventDefault(); try { const code = parseMeetingIdentifier(input); if (!validMeetingId(code)) throw new Error('Enter the full meeting code from your invitation.'); router.push(meetingPath(code)); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Enter a valid meeting code.'); } }}>
      <label htmlFor={id}>Meeting link or code</label>
      <div className="join-input-row"><input id={id} value={input} maxLength={2048} placeholder="Paste a link or enter a code" onChange={event => { setInput(event.target.value); setError(null); }} onBlur={validate} aria-invalid={!!error} aria-describedby={`${id}-help ${error ? `${id}-error` : ''}`} />
      <button type="submit" className="ws-button secondary join-button" aria-describedby={`${id}-help`}>Join<ArrowRight aria-hidden="true" /></button></div>
      {error && <p id={`${id}-error`} className="ws-field-error" role="alert">{error}</p>}
      <p className="ws-help" id={`${id}-help`}>Check your devices and meeting access before joining.</p>
    </form>
  </section>;
}

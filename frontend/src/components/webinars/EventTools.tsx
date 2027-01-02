'use client';
import { useEffect, useId, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, Copy } from 'lucide-react';
import { calendarFile, saveFile, type Webinar } from './webinar-api';
import { eventPageUrl } from './webinar-calendar';
import { usePublicOrigin } from '@/components/auth/AppProviders';
export function EventTools({webinar, management = false}: {webinar: Webinar; management?: boolean}) {
  const publicOrigin = usePublicOrigin();
  const linkId = useId();
  const [localTime, setLocalTime] = useState('');
  const [message, setMessage] = useState('');
  const [eventUrl, setEventUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setLocalTime(new Intl.DateTimeFormat(undefined, {dateStyle:'full',timeStyle:'short'}).format(new Date(webinar.scheduledAt)) + ' · ' + Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [webinar.scheduledAt]);
  useEffect(() => { setEventUrl(eventPageUrl(webinar, publicOrigin || location.origin)); }, [webinar.slug, publicOrigin]);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => { setCopied(false); setMessage(''); }, 3000); return () => clearTimeout(timer); }, [copied]);
  async function copyLink() {
    try { await navigator.clipboard.writeText(eventPageUrl(webinar, publicOrigin || location.origin)); setCopied(true); setMessage('Registration link copied.'); }
    catch { setCopied(false); setMessage('Could not copy. Select the link to copy it manually.'); }
  }
  if (management) return <div className="wb-share-tools">
    <label htmlFor={linkId}>Registration link</label>
    <div className="wb-share-link"><input id={linkId} readOnly value={eventUrl} onFocus={event => event.currentTarget.select()}/><button type="button" disabled={!eventUrl} onClick={() => void copyLink()}>{copied ? <Check size={17}/> : <Copy size={17}/>}<span>{copied ? 'Copied' : 'Copy link'}</span></button></div>
    <p className="wb-share-help">Share this page with your audience. Each attendee receives a private join link by email.</p>
    <div className="wb-share-actions">
      <a className="wb-inline-link" href={`/webinar/${webinar.slug}`} target="_blank" rel="noopener noreferrer">View registration page <ArrowUpRight size={16}/></a>
      {!['ENDED','CANCELLED','MISSED'].includes(webinar.status) && <button type="button" className="wb-calendar-action" onClick={() => saveFile(calendarFile(webinar, publicOrigin || location.origin), webinar.slug + '.ics')}><CalendarDays size={17}/> Add to calendar</button>}
    </div>
    {message && <p className="wb-copy-message" role="status">{message}</p>}
  </div>;
  return <div className="wb-event-tools">
    {localTime && <p><strong>In your time zone</strong><br/>{localTime}</p>}
    <div className="wb-actions">
      {!['ENDED','CANCELLED','MISSED'].includes(webinar.status) && <button onClick={() => saveFile(calendarFile(webinar, publicOrigin || location.origin), webinar.slug + '.ics')}><CalendarDays size={17}/> Download calendar (.ics)</button>}
      <button onClick={async () => {try {await navigator.clipboard.writeText(eventPageUrl(webinar, publicOrigin || location.origin)); setMessage('Public event link copied.');} catch {setMessage('Could not copy. Open the public event page and copy its address.');}}}><Copy size={17}/> Copy event link</button>
    </div>
    <small>Import this .ics file into your calendar app. Use your email for the private join link. Download again if the schedule changes.</small>
    <p role="status">{message}</p>
  </div>;
}

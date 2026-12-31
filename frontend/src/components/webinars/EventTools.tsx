'use client';
import { useEffect, useState } from 'react';
import { CalendarDays, Copy } from 'lucide-react';
import { calendarFile, saveFile, type Webinar } from './webinar-api';
import { eventPageUrl } from './webinar-calendar';
import { usePublicOrigin } from '@/components/auth/AppProviders';
export function EventTools({webinar}: {webinar: Webinar}) {
  const publicOrigin = usePublicOrigin();
  const [localTime, setLocalTime] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    setLocalTime(new Intl.DateTimeFormat(undefined, {dateStyle:'full',timeStyle:'short'}).format(new Date(webinar.scheduledAt)) + ' · ' + Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [webinar.scheduledAt]);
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

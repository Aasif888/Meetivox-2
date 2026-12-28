import type { Webinar } from './webinar-api';
export type CalendarEvent = Pick<Webinar, 'slug' | 'title' | 'description' | 'scheduledAt' | 'durationMinutes' | 'status'> & {calendarUid?:string;id?:string};
const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// RFC 5545 folds at 75 UTF-8 octets without splitting a Unicode code point.
export function foldCalendarLine(line: string) {
  let result = '', bytes = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > 75) { result += '\r\n '; bytes = 1; }
    result += character; bytes += size;
  }
  return result;
}
export function eventPageUrl(w: Pick<Webinar, 'slug'>, origin: string) {
  return new URL('/webinar/' + encodeURIComponent(w.slug), new URL(origin).origin).href;
}
export function calendarFile(w: CalendarEvent, origin?: string) {
  const url = origin ? eventPageUrl(w, origin) : '';
  const start = new Date(w.scheduledAt);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meetivox//Webinars//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${w.calendarUid || `${w.id || w.slug}@meetivox`}`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(new Date(start.getTime() + w.durationMinutes * 60000))}`,
    `SUMMARY:${escapeText(w.title)}`,
    `DESCRIPTION:${escapeText([w.description, 'Join using the private access link in your email.', url].filter(Boolean).join('\n\n'))}`,
    ...(url ? [`URL:${url}`] : []), `STATUS:${w.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT', 'END:VCALENDAR', ''];
  return new Blob([lines.map(foldCalendarLine).join('\r\n')], {type:'text/calendar;charset=utf-8'});
}

'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { MeetingDetails, meetingPath, meetingRequest } from '@/lib/meeting-api';
import { EmptyState, SectionHeader, Skeleton } from './Shared';
export function UpcomingMeetings({ full = false, filter = 'Upcoming' }: { full?: boolean; filter?: string }) {
  const [items, setItems] = useState<(MeetingDetails & { status: string })[]>([]);
  const [cursor, setCursor] = useState<string | null>(null); const [moreBusy, setMoreBusy] = useState(false); const [moreError, setMoreError] = useState('');
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  useEffect(() => { const controller = new AbortController(); setLoading(true); setError('');
    setCursor(null); setMoreError('');
    meetingRequest<{ items: typeof items; nextCursor: string | null }>(`?view=${encodeURIComponent(filter)}`, undefined, controller.signal).then(result => { if (!controller.signal.aborted) { setItems(result.items); setCursor(result.nextCursor); } }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filter, retry]);
  return <section className="list-section upcoming-card">{!full && <SectionHeader title="Upcoming meetings" href="/meetings" link="View all" />}
    {loading ? <Skeleton label="Loading meetings" /> : error ? <div className="ws-notice" role="alert">{error}<button className="ws-button secondary" onClick={() => setRetry(value => value + 1)}>Retry</button></div> : !items.length ? <EmptyState icon={CalendarDays} title={`No ${filter.toLowerCase()} meetings`}>{filter === 'Upcoming' ? 'Schedule your next conversation or start a new meeting.' : 'Meetings will appear here when their status changes.'}</EmptyState> : <ul className="meeting-list">{items.slice(0, full ? undefined : 5).map(item => <li key={item.id}><div><strong>{item.title}</strong><p>{item.scheduledAt ? new Date(item.scheduledAt).toLocaleString() : 'Instant meeting'} · {item.status.toLowerCase()}</p></div><Link className="ws-button secondary" href={meetingPath(item.id)}>{filter === 'Past' ? 'Details' : 'Join'}</Link>{filter === 'Past' && <Link className="ws-button secondary" href={meetingPath(item.id) + '/notes'}>Whiteboard / Notes</Link>}</li>)}</ul>}
    {full && cursor && <button disabled={moreBusy} className="ws-button secondary" onClick={async () => { setMoreBusy(true); setMoreError(''); try { const result = await meetingRequest<{ items: typeof items; nextCursor: string | null }>(`?view=${filter}&cursor=${cursor}`); setItems(previous => [...previous, ...result.items]); setCursor(result.nextCursor); } catch { setMoreError('More meetings could not be loaded. Try again.'); } finally { setMoreBusy(false); } }}>{moreBusy ? 'Loading…' : 'Load more'}</button>}
    {moreError && <p role="alert">{moreError}</p>}
  </section>;
}



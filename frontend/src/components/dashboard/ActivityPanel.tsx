'use client';
import { useDashboard } from './DashboardData';

// Period values come from the API; request failures must never become zeroes.
export function ActivityPanel({ days = '30', analytics = false }: { days?: string; analytics?: boolean }) {
  const { loading, error, data } = useDashboard();
  const metrics = !error ? data?.periods?.[days] : undefined;
  const values = [metrics?.completedMeetings, metrics?.meetingHours, metrics?.readySummaries];
  return <section className={`activity-panel ${analytics ? 'analytics-panel' : ''}`} aria-label={analytics ? 'Meeting activity' : 'Last 30 days activity'} aria-busy={loading}>
    <div className="activity-panel-heading"><h2>{analytics ? 'Meeting activity' : 'Last 30 days'}</h2>{analytics && <span>Last {days} days</span>}</div>
    {!analytics && <div className="activity-metrics">{['Completed meetings', 'Meeting hours', 'AI summaries ready'].map((label, index) => <div key={label}><span className="activity-value" aria-label={loading ? 'Loading' : values[index] == null ? 'Unavailable' : undefined}>{loading ? '…' : values[index]?.toLocaleString() ?? '—'}</span><span>{label}</span></div>)}</div>}
    <div className="activity-panel-message" role="status"><h3>{loading ? 'Loading activity…' : error || data?.state === 'unavailable' ? 'Activity could not be loaded' : metrics?.completedMeetings ? 'Time spent together' : 'Your meeting activity starts here'}</h3><p>{loading ? 'Connecting to your workspace.' : error ? 'Retry the connection to load your workspace.' : data?.availability.activity}</p></div>
    <div className="activity-panel-footer"><span>Hosted meetings · elapsed duration</span><span>{loading ? 'Loading' : error || data?.state === 'unavailable' ? 'Connection interrupted' : `Last ${days} days`}</span></div>
  </section>;
}

'use client';
import { Clock3 } from 'lucide-react';
import { useDashboard } from './DashboardData';
import { DataError, SectionHeader, Skeleton } from './Shared';

export function RecentActivity() {
  const { loading, error, data } = useDashboard();
  // There is no event source yet. Avoid another empty card on the overview.
  if (!loading && !error && data?.availability.activity) return null;
  if (error) return null;
  return <section className="list-section"><SectionHeader title="Recent activity" />
    {loading ? <Skeleton label="Loading activity" /> : error ? <DataError /> : <div className="activity-empty"><Clock3 aria-hidden="true" /><div><h3>A place to catch up</h3><p>Meeting updates and recap notifications will appear here.</p><p className="ws-help">{data?.availability.activity}</p></div></div>}
  </section>;
}

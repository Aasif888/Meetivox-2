'use client';
import { ChartNoAxesCombined, Radio, Settings } from 'lucide-react';
import { WorkspaceAccountButton } from './WorkspaceAccountButton';
import { EmptyState, StatusBadge } from './Shared';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { SegmentedFilter } from './SegmentedFilter';
import { ActivityPanel } from './ActivityPanel';
import { useDashboard } from './DashboardData';
import { formatBytes } from '@/lib/dashboard-api';

const content = {
  analytics: { title: 'Analytics', description: 'Understand the time you spend together.', heading: 'Insights start with real meetings', detail: 'Meeting duration, attendance, and participation insights will appear once meeting events are connected. There is no analytics data source yet.', icon: ChartNoAxesCombined },
  webinars: { title: 'Webinars', description: 'A space for conversations with a wider audience.', heading: 'Webinars are not connected yet', detail: 'Webinar scheduling, registration, and audience management still need backend support. No registration or broadcasting service is active.', icon: Radio },
  settings: { title: 'Settings', description: 'Your account and workspace preferences.', heading: 'Workspace preferences', detail: 'Recording defaults, recap sharing, and download permissions will be available when meeting settings are connected. Sidebar width is saved on this device.', icon: Settings },
};
export function DestinationPage({ page }: { page: keyof typeof content }) {
  const [period, setPeriod] = useState('30 days');
  const [filter, setFilter] = useState('Upcoming');
  const { data, loading, error, retry } = useDashboard();
  const bytes = error ? undefined : data?.metrics.recordingBytes;
  const periodMetrics = error ? undefined : data?.periods?.[period.split(' ')[0]];
  const metricValues = [periodMetrics?.completedMeetings, periodMetrics?.readySummaries, periodMetrics?.meetingHours, bytes];
  if (page === 'analytics') return <div className="ws-page-stack">
    <div className="welcome-section"><div className="page-intro"><h1>Analytics.</h1><p>Understand your meeting activity and storage usage.</p></div><SegmentedFilter label="Analytics period" options={['7 days', '30 days', '90 days']} value={period} onChange={setPeriod} /></div>
    {error && <div className="ws-error-banner" role="alert"><p>Analytics are unavailable. {error}</p><button className="ws-text-link" onClick={retry}>Retry</button></div>}
    <section className="analytics-stats" aria-label="Analytics metrics">{['Completed meetings', 'AI summaries ready', 'Meeting hours', 'Current recording storage'].map((label, index) => <article className="analytics-stat" key={label}><p>{label}</p><strong>{loading ? '…' : metricValues[index] != null ? index === 3 ? formatBytes(metricValues[index]!) : metricValues[index]!.toLocaleString() : '—'}</strong><span>{index === 3 ? 'Current usage · owned by you' : `Last ${period} · ${index === 1 ? 'available to you' : 'hosted meetings'}`}</span>{!loading && metricValues[index] == null && <span>Unavailable</span>}</article>)}</section>
    <ActivityPanel analytics days={period.split(' ')[0]} />
    <section id="storage" className="list-section"><h2>Recording storage</h2><div className="storage-breakdown"><div><h3>{typeof bytes === 'number' ? `${formatBytes(bytes)} used` : 'Storage breakdown is not available yet'}</h3><p>Only recordings you own count toward your storage. Shared access does not create another copy.</p></div><StatusBadge>{typeof bytes === 'number' ? 'Current usage' : 'Not connected'}</StatusBadge></div></section>
    <section className="list-section"><h2>Recent meeting activity</h2><div className="plain-empty">Meeting events are not connected yet. No activity has been measured.</div></section>
  </div>;
  if (page === 'webinars') return <div className="ws-page-stack"><div className="welcome-section"><div className="page-intro"><h1>Webinars.</h1><p>Schedule events, manage registrations, and share approved recaps.</p></div><button className="ws-button" disabled aria-describedby="webinar-unavailable"><Plus aria-hidden="true" />New webinar</button></div>
    <SegmentedFilter label="Webinar status" options={['Upcoming', 'Live', 'Past']} value={filter} onChange={setFilter} />
    <section className="list-section"><div className="plain-empty" id="webinar-unavailable"><h3>Webinars are not connected yet</h3><p>{filter} events will appear here when scheduling and registration are available.</p></div><p className="filter-note">Recording and recap sharing remain under the host’s control.</p></section>
  </div>;
  const item = content[page];
  return <div className="ws-page-stack"><div className="page-intro"><h1>{item.title}.</h1><p>{item.description}</p></div>
    {page === 'settings' && <section className="ws-card account-settings"><div><h2>Account</h2><p className="ws-muted">Manage your profile and security through Clerk.</p></div><span className="ws-account-control"><WorkspaceAccountButton /></span></section>}
    <section className="ws-card"><StatusBadge>Not connected</StatusBadge><EmptyState icon={item.icon} title={item.heading}>{item.detail}</EmptyState></section>
  </div>;
}

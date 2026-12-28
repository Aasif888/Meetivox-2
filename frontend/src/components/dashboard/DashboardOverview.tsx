'use client';
import { AlertCircle, ChevronDown, Link as LinkIcon } from 'lucide-react';
import { useDashboard } from './DashboardData';
import { ActivityPanel } from './ActivityPanel';
import { MeetingActions } from './MeetingActions';
import { UpcomingMeetings } from './UpcomingMeetings';
import { JoinMeetingPanel } from './JoinMeetingPanel';
import { RecentRecaps } from './RecentRecaps';
import { RecentActivity } from './RecentActivity';

export function DashboardOverview() {
  const { error, retry, loading } = useDashboard();
  return <div className="ws-page-stack">
    <section className="page-intro"><h1>Welcome back.</h1><p>Your meetings, recaps, and activity at a glance.</p></section>
    {error && <div className="ws-error-banner" id="dashboard-connection" role="alert"><AlertCircle aria-hidden="true" /><p><strong>We couldn’t connect</strong><span>{error}</span></p><button className="ws-text-link" onClick={retry} disabled={loading}>Retry connection</button></div>}
    <div className="overview-feature-grid">
      <section className="meeting-space-card"><p className="feature-label">Your meeting space</p><h2>Ready for your next conversation?</h2><p className="feature-description">Meet now, or make time for your next catch-up.</p><MeetingActions variant="overview" />
        <details className="quick-join"><summary><LinkIcon aria-hidden="true" /><span>Join with a link or code</span><ChevronDown aria-hidden="true" /></summary><JoinMeetingPanel compact /></details>
      </section>
      <ActivityPanel />
    </div>
    <UpcomingMeetings />
    <RecentRecaps />
    <RecentActivity />
  </div>;
}

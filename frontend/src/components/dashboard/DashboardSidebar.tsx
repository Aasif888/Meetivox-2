'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { WorkspaceAccountButton } from './WorkspaceAccountButton';
import { PanelLeft, HardDrive } from 'lucide-react';
import { dashboardNavigation } from './navigation';
import { useDashboard } from './DashboardData';
import { formatBytes } from '@/lib/dashboard-api';

export function DashboardSidebar({ collapsed = false, onToggle, onNavigate }: {
  collapsed?: boolean; onToggle?: () => void; onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { firstName, data, loading, error } = useDashboard();
  const bytes = data?.metrics.recordingBytes;
  return <div className="sidebar-content">
    <div className="sidebar-brand-row" data-collapsed={collapsed}>
    {(!collapsed || !onToggle) && <Link href="/dashboard" className="ws-brand" aria-label="Meetivox dashboard" onClick={onNavigate}>
      <Image src="/logo.svg" alt="" width={20} height={20} priority />{!collapsed && <span>Meetivox</span>}
    </Link>}
    {onToggle && <button type="button" className="sidebar-collapse" data-logo={collapsed} aria-expanded={!collapsed} onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
      {collapsed && <Image className="sidebar-toggle-logo" src="/logo.svg" alt="" width={20} height={20} />}
      <span className="sidebar-toggle-icon" aria-hidden="true"><PanelLeft /></span>
    </button>}</div>
    <nav aria-label="Workspace navigation" className="ws-navigation">
      {[{ label: 'Workspace', items: dashboardNavigation.slice(0, 4) }, { label: 'Events', items: dashboardNavigation.slice(4, 5) }, { label: 'Account', items: dashboardNavigation.slice(5) }].map(group => <div className="nav-group" key={group.label}>
      {!collapsed && <p className="nav-group-label">{group.label}</p>}
      {group.items.map(({ href, label, icon: Icon }) => <Link key={href} href={href}
        aria-current={pathname === href || pathname.startsWith(`${href}/`) ? 'page' : undefined}
        title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined} onClick={onNavigate}>
        <Icon aria-hidden="true" />{!collapsed && <span>{label}</span>}
      </Link>)}
      </div>)}
    </nav>
    <div className="sidebar-bottom">
      <Link href="/analytics#storage" onClick={onNavigate} className="sidebar-storage" title="Recording storage details" aria-label="Recording storage details"><HardDrive />{!collapsed && <div><span>Recording storage</span><strong>{loading ? 'Loading…' : error ? 'Unavailable' : typeof bytes === 'number' ? `${formatBytes(bytes)} used` : 'Not connected'}</strong><span className="storage-details">View storage details →</span></div>}</Link>
      <div className="sidebar-account"><span className="ws-account-control"><WorkspaceAccountButton compact /></span>{!collapsed && <div><strong title={firstName === 'there' ? 'Your account' : firstName}>{firstName === 'there' ? 'Your account' : firstName}</strong><span>Personal workspace</span></div>}</div>
    </div>
  </div>;
}

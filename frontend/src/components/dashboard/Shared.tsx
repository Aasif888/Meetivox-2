import { ArrowUpRight, CloudOff, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useDashboard } from './DashboardData';

export function StatusBadge({ children }: { children: React.ReactNode }) { return <span className="ws-badge">{children}</span>; }
export function SectionHeader({ title, href, link }: { title: string; href?: string; link?: string }) {
  return <div className="section-heading"><h2>{title}</h2>{href && <Link className="ws-text-link" href={href}>{link}<ArrowUpRight aria-hidden="true" /></Link>}</div>;
}
export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
  return <div className="ws-empty"><span className="empty-icon"><Icon aria-hidden="true" /></span><h3>{title}</h3><p>{children}</p></div>;
}
export function Skeleton({ label = 'Loading dashboard' }: { label?: string }) {
  return <div className="ws-skeleton" role="status" aria-label={label}><span /><span /><span /><span className="sr-only">{label}</span></div>;
}
export function DataError() {
  const { retry } = useDashboard();
  return <div className="ws-section-error"><CloudOff aria-hidden="true" /><div><h3>Unable to load right now</h3><p>Your data will appear when the connection is restored.</p></div><button className="ws-text-link" onClick={retry} aria-label="Retry loading this section">Retry</button></div>;
}

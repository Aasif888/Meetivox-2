'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { DashboardDataProvider } from './DashboardData';
import { DashboardSidebar } from './DashboardSidebar';
import { DashboardHeader } from './DashboardHeader';
import { Dialog } from './Dialog';
import { workspaceFont } from './workspace-font';

export function DashboardShell({ firstName, children }: { firstName: string; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  useEffect(() => {
    try { setCollapsed(localStorage.getItem('meetivox.sidebar.collapsed') === 'true'); } catch { /* Storage may be blocked. */ }
  }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (media.matches) setDrawer(false); };
    media.addEventListener('change', closeOnDesktop);
    return () => media.removeEventListener('change', closeOnDesktop);
  }, []);
  function toggle() {
    setCollapsed(value => {
      try { localStorage.setItem('meetivox.sidebar.collapsed', String(!value)); } catch { /* Still works for this session. */ }
      return !value;
    });
  }
  return <DashboardDataProvider firstName={firstName}>
    <div className={`workspace ${workspaceFont.variable}`} data-collapsed={collapsed}>
      <aside className="ws-sidebar"><DashboardSidebar collapsed={collapsed} onToggle={toggle} /></aside>
      <div className="ws-body"><DashboardHeader onMenu={() => setDrawer(true)} /><main id="main" tabIndex={-1} className="ws-main">{children}</main></div>
      {drawer && <Dialog title="Navigation" drawer onClose={() => setDrawer(false)}><DashboardSidebar onNavigate={() => setDrawer(false)} /></Dialog>}
    </div>
  </DashboardDataProvider>;
}

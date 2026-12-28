'use client';
import Image from 'next/image';
import { WorkspaceAccountButton } from './WorkspaceAccountButton';
import { Menu } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { dashboardNavigation } from './navigation';

export function DashboardHeader({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const title = dashboardNavigation.find(item => pathname === item.href)?.label || 'Meeting workspace';
  return <header className="ws-header">
    <div className="ws-header-title"><button className="ws-icon-button mobile-menu" type="button" aria-label="Open navigation" aria-haspopup="dialog" onClick={onMenu}><Menu /></button>
      <Image className="mobile-logo" src="/logo.svg" alt="Meetivox" width={28} height={28} />
      <span>{title}</span>
    </div>
    <div className="ws-header-account"><span className="workspace-caption">Your workspace</span><span className="ws-account-control"><WorkspaceAccountButton /></span></div>
  </header>;
}

import { LayoutDashboard, Video, Film, FileText, ChartNoAxesCombined, Radio, Settings } from 'lucide-react';

export const dashboardNavigation = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { href: '/meetings', label: 'Meetings', icon: Video, group: 'Workspace' },
  { href: '/recaps', label: 'AI Recap', icon: FileText, group: 'Workspace' },
  { href: '/recordings', label: 'Recordings', icon: Film, group: 'Workspace' },
  { href: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined, group: 'Workspace' },
  { href: '/webinars', label: 'Webinars', icon: Radio, group: 'Events' },
  { href: '/settings', label: 'Settings', icon: Settings, group: 'Account' },
];

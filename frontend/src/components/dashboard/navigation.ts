import { LayoutDashboard, Video, FileText, ChartNoAxesCombined, Radio, Settings } from 'lucide-react';

export const dashboardNavigation = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/meetings', label: 'Meetings', icon: Video },
  { href: '/recaps', label: 'AI Recap', icon: FileText },
  { href: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
  { href: '/webinars', label: 'Webinars', icon: Radio },
  { href: '/settings', label: 'Settings', icon: Settings },
];

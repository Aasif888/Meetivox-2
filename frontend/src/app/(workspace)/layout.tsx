import { auth, currentUser } from '@clerk/nextjs/server';
import { DashboardShell } from '@/components/dashboard/DashboardShell';
import '@/components/dashboard/dashboard.css';
import '@/components/dashboard/workspace-typography.css';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  await auth.protect();
  const user = await currentUser();
  // Resolve identity on the server; there is no signed-out placeholder flash.
  const firstName = user?.firstName?.trim() || user?.username || 'there';
  return <DashboardShell firstName={firstName}>{children}</DashboardShell>;
}

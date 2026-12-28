import { MeetingEntry } from '@/components/meeting/MeetingEntry';
import { workspaceFont } from '@/components/dashboard/workspace-font';
import '@/components/dashboard/dashboard.css';
import '@/components/dashboard/workspace-typography.css';
import '@/components/meeting/meeting.css';

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className={`meeting-app ${workspaceFont.variable}`}><MeetingEntry key={id} meetingId={id} /></div>;
}

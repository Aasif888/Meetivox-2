import { workspaceFont } from '@/components/dashboard/workspace-font';
import { MeetingNotes } from '@/components/meeting/MeetingNotes';
import { validMeetingId } from '@/lib/meeting-api';
import { notFound } from 'next/navigation';
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; if (!validMeetingId(id)) notFound(); return <div className={workspaceFont.variable}><MeetingNotes meetingId={id} /></div>; }


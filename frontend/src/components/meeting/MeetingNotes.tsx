'use client';
import Link from 'next/link';
import { useCollaboration } from './useCollaboration';
import { Whiteboard } from './Whiteboard';
import './live-meeting.css';
import './whiteboard.css';
export function MeetingNotes({ meetingId }: { meetingId: string }) {
  const collaboration = useCollaboration(meetingId);
  return <main className="meeting-notes"><header><img src="/logo.svg" width={26} height={26} alt="Meetivox" /><h1>Whiteboard & notes</h1><Link href={`/meeting/${encodeURIComponent(meetingId)}`}>Back to meeting</Link></header>{collaboration.error ? <div role="alert"><p>{collaboration.error}</p><button onClick={() => collaboration.refresh()}>Retry</button></div> : <Whiteboard meetingId={meetingId} collaboration={collaboration} visible />}</main>;
}

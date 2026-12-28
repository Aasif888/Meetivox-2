'use client';
import { useState } from 'react';
import { CalendarPlus, Plus, ArrowRight } from 'lucide-react';
import { NewMeetingDialog } from './NewMeetingDialog';
import { ScheduleMeetingDialog } from './ScheduleMeetingDialog';
import { JoinMeetingPanel } from './JoinMeetingPanel';
import { Dialog } from './Dialog';

export function MeetingActions({ variant = 'all' }: { variant?: 'all' | 'overview' | 'create' }) {
  const [dialog, setDialog] = useState<'new' | 'schedule' | 'join' | null>(null);
  return <>
    <div className="meeting-actions">
      <button className="ws-button" onClick={() => setDialog('new')}><Plus aria-hidden="true" />New meeting</button>
      {variant !== 'create' && <button className="ws-button secondary" onClick={() => setDialog('schedule')}><CalendarPlus aria-hidden="true" />Schedule</button>}
      {variant === 'all' && <button className="ws-button secondary" onClick={() => setDialog('join')}><ArrowRight aria-hidden="true" />Join meeting</button>}
    </div>
    {dialog === 'new' && <NewMeetingDialog onClose={() => setDialog(null)} />}
    {dialog === 'schedule' && <ScheduleMeetingDialog onClose={() => setDialog(null)} />}
    {dialog === 'join' && <Dialog title="Join a meeting" onClose={() => setDialog(null)}><JoinMeetingPanel compact /></Dialog>}
  </>;
}

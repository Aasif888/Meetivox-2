'use client';
import { Dialog } from './Dialog';
import { CreateMeetingForm } from './CreateMeetingForm';
export function ScheduleMeetingDialog({ onClose }: { onClose: () => void }) {
  return <Dialog title="Schedule a meeting" onClose={onClose}><CreateMeetingForm scheduled onClose={onClose} /></Dialog>;
}

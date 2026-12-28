'use client';
import { Dialog } from './Dialog';
import { CreateMeetingForm } from './CreateMeetingForm';
export function NewMeetingDialog({ onClose }: { onClose: () => void }) {
  return <Dialog title="New meeting" onClose={onClose}><p className="dialog-description">Give your conversation a name. You’ll check your devices before joining.</p><CreateMeetingForm onClose={onClose} /></Dialog>;
}

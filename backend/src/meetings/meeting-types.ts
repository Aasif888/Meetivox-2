export type Principal = { id: string; name: string | null; guest: boolean };
export type Meeting = {
  id: string; title: string; ownerId: string; hostName: string | null; roomName: string;
  scheduledAt: Date | null; timezone: string; durationMinutes: number; expiresAt: Date | null;
  startedAt: Date | null; endedAt: Date | null; cancelledAt: Date | null; roomClosedAt: Date | null;
  accessMode: 'SIGNED_IN' | 'ANYONE' | 'INVITE_ONLY'; waitingRoom: boolean; joinBeforeHost: boolean;
  locked: boolean; passcodeHash: string | null; maxParticipants: number; recordingEnabled: boolean; recordingNoticeAt?: Date | null;
};
export type EntryState = 'READY' | 'SIGN_IN_REQUIRED' | 'IDENTITY_REQUIRED' | 'ACCESS_DENIED' | 'PASSCODE_REQUIRED'
  | 'LOCKED' | 'FULL' | 'NOT_OPEN' | 'WAITING_FOR_HOST' | 'WAITING_FOR_ADMISSION' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'ENDED';
export function closedState(meeting: Meeting, now = Date.now()): EntryState | null {
  if (meeting.cancelledAt) return 'CANCELLED';
  if (meeting.endedAt) return 'ENDED';
  if (meeting.expiresAt && meeting.expiresAt.getTime() <= now) return 'EXPIRED';
  if (meeting.scheduledAt && meeting.scheduledAt.getTime() > now + 15 * 60000) return 'NOT_OPEN';
  return null;
}
export function publicMeeting(meeting: Meeting, principal: Principal) {
  return { id: meeting.id, title: meeting.title, hostName: meeting.hostName, scheduledAt: meeting.scheduledAt,
    timezone: meeting.timezone, durationMinutes: meeting.durationMinutes, startedAt: meeting.startedAt,
    recordingNoticeAt: meeting.recordingNoticeAt ?? null,
    isHost: meeting.ownerId === principal.id, displayName: principal.name, guest: principal.guest,
    waitingRoom: meeting.waitingRoom, recordingEnabled: meeting.recordingEnabled };
}

export type MeetingDetails = { id: string; title: string; hostName: string | null; scheduledAt: string | null; timezone: string; durationMinutes: number; startedAt: string | null; isHost: boolean; displayName: string | null; guest: boolean; recordingEnabled: boolean; recordingNoticeAt: string | null };
export type MeetingEntryData = { state: string; meeting?: MeetingDetails; requiresApproval?: boolean; passcodeRequired?: boolean; message?: string; token?: string; serverUrl?: string };
export const meetingPath = (id: string) => `/meeting/${encodeURIComponent(id)}`;
export const meetingSharePath = (id: string) => `/meet/${encodeURIComponent(id)}`;
export const validMeetingId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export class MeetingRequestError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = 'MeetingRequestError'; }
}
export async function meetingRequest<T = MeetingEntryData>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/meetings${path}`, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(25000), headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const invalidResponse = response.status === 401 ? 'Your meeting session has expired. Sign in again to continue.' : 'The meeting service returned an unexpected response. Please try again.';
  if (!response.headers.get('content-type')?.includes('application/json')) throw new MeetingRequestError(invalidResponse, response.status);
  const data = await response.json().catch(() => { throw new MeetingRequestError(invalidResponse, response.status); });
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new MeetingRequestError(invalidResponse, response.status);
  if (!response.ok) throw new MeetingRequestError(typeof data.message === 'string' ? data.message : 'The meeting could not be reached. Please try again.', response.status);
  return data;
}
export const entryMessages: Record<string, string> = {
  SIGN_IN_REQUIRED: 'Sign in with an invited account to continue.', IDENTITY_REQUIRED: 'Enter your name to continue as a guest.',
  ACCESS_DENIED: 'This meeting is unavailable to this account. Check the link or contact the host.', PASSCODE_REQUIRED: 'Enter the meeting passcode from your host.',
  LOCKED: 'The host has locked this meeting. Ask the host to unlock it.', FULL: 'This meeting is at capacity. Try again when a place is available.',
  NOT_OPEN: 'This meeting opens 15 minutes before its scheduled start.', WAITING_FOR_HOST: 'Waiting for the host to start the meeting.',
  WAITING_FOR_ADMISSION: 'Your request has been sent. Waiting for the host to let you in.', REJECTED: 'The host declined your request to join.',
  CANCELLED: 'This meeting was cancelled.', EXPIRED: 'This meeting link has expired.', ENDED: 'This meeting has ended.',
};

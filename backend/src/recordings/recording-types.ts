export type RecordingStatus = 'STARTING' | 'RECORDING' | 'PROCESSING' | 'READY' | 'NO_AUDIO' | 'FAILED' | 'DELETING' | 'DELETED';
export interface RecordingRow {
  captureKind: 'VIDEO' | 'AUDIO'; requestKey: string | null; automaticRecap: boolean;
  id: string; meetingId: string; ownerId: string; objectKey: string; versionId: string | null;
  status: RecordingStatus; egressId: string | null; sizeBytes: string; durationSeconds: number | null;
  errorCode: string | null; partialCapture: boolean; expiresAt: Date | null; createdAt: Date;
  title: string; roomName: string; recapAudience: string; allowDownloads: boolean; endedAt: Date | null;
}
export const recordingSelect = `SELECT r.*, m.title, m."roomName", m."recapAudience", m."allowDownloads", m."endedAt",
  EXISTS(SELECT 1 FROM "MeetingAiRecap" p WHERE p."meetingId"=m.id AND p.automatic) AS "automaticRecap"
  FROM "Recording" r JOIN "Meeting" m ON m.id = r."meetingId"`;
// Participant membership is written only by the trusted meeting admission flow.
// An invitation alone never grants access to a recording.
export const recordingAccess = `(r."ownerId" = $1 OR (m."recapAudience" = 'JOINED' AND m."endedAt" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "MeetingParticipant" p WHERE p."meetingId" = m.id AND p."userId" = $1 AND p."joinedAt" IS NOT NULL AND p."removedAt" IS NULL)))`;
export function recordingError(code: string | null) {
  const errors: Record<string, string> = {
    CAPTURE_SETUP_FAILED: 'Meeting audio could not start. The workspace owner needs to check the recording service and storage.',
    STORAGE_VERIFICATION_FAILED: 'The captured audio could not be verified in storage. Please ask the workspace owner to check recording storage.',
    CAPTURE_NO_AUDIO: 'No meeting audio reached the recorder, so no transcript or summary could be created. In your next meeting, turn on a microphone and speak before ending the call. Video recording can stay off.',
    CAPTURE_FAILED: 'Recording failed. Check the Egress session in LiveKit for the capture or upload failure.',
    CAPTURE_REJECTED: 'The recording service rejected the start request. Check Egress availability, room state and API permissions, then retry.',
    START_UNCONFIRMED: 'The recording service has not confirmed a capture. It is still being checked; another recorder will not be started while the result is uncertain.',
    CAPTURE_STATUS_UNCONFIRMED: 'LiveKit is not returning this recording job, so completion cannot be confirmed. The workspace owner should check LiveKit Egress history and B2 output. Automatic checks continue; transcription and summary wait for a verified ready recording.',
  };
  return code ? errors[code] || 'Recording needs attention. Please check its status again.' : null;
}
export function recordingDto(row: RecordingRow, userId: string) {
  const expired = row.expiresAt && row.expiresAt.getTime() <= Date.now();
  return { id: row.id, meetingId: row.meetingId, title: row.title, owner: row.ownerId === userId, captureKind: row.captureKind, automaticRecap: row.automaticRecap,
    meetingActive: !row.endedAt, recapAudience: row.recapAudience, allowDownloads: row.allowDownloads,
    status: expired && row.status === 'READY' ? 'EXPIRED' : row.status,
    sizeBytes: Number(row.sizeBytes), durationSeconds: row.durationSeconds, createdAt: row.createdAt,
    expiresAt: row.expiresAt, partialCapture: row.partialCapture,
    canDownload: row.ownerId === userId || row.allowDownloads,
    canRetry: row.status === 'FAILED' && row.errorCode === 'CAPTURE_REJECTED' && !row.egressId,
    error: recordingError(row.errorCode) };
}

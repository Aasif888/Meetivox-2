BEGIN;
-- Aggregate observations only; no audio levels, voiceprints or new participant data.
ALTER TABLE "Meeting" ADD COLUMN "microphoneActiveAt" timestamptz;
ALTER TABLE "MeetingParticipant" ADD COLUMN "microphoneActiveAt" timestamptz;
ALTER TABLE "Recording" DROP CONSTRAINT "Recording_status_check";
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_status_check" CHECK (status IN
  ('STARTING','RECORDING','PROCESSING','READY','NO_AUDIO','FAILED','DELETING','DELETED'));
ALTER TABLE "RecordingTranscript" ADD COLUMN "speechDetected" boolean;
ALTER TABLE "RecordingTranscript" ADD COLUMN "vadCheckedAt" timestamptz;
ALTER TABLE "RecordingTranscript" DROP CONSTRAINT "RecordingTranscript_status_check";
ALTER TABLE "RecordingTranscript" ADD CONSTRAINT "RecordingTranscript_status_check" CHECK (status IN
  ('QUEUED','PROCESSING','READY','NO_SPEECH','FAILED'));
ALTER TABLE "RecordingSummary" DROP CONSTRAINT "RecordingSummary_status_check";
ALTER TABLE "RecordingSummary" ADD CONSTRAINT "RecordingSummary_status_check" CHECK (status IN
  ('WAITING_TRANSCRIPT','QUEUED','PROCESSING','RETRY_WAIT','READY','NO_SPEECH','FAILED'));
-- Historical empty transcripts are successful empty results, not service failures.
-- Unknown capture failures are deliberately NOT reclassified without new evidence.
UPDATE "RecordingSummary" SET status='NO_SPEECH',"errorCode"=NULL,"completedAt"=now()
  WHERE status='FAILED' AND "errorCode"='NO_SPEECH';
COMMIT;

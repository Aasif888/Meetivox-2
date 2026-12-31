BEGIN;
-- Existing recordings remain videos. No stored media or recap is removed.
ALTER TABLE "Recording" ADD COLUMN "captureKind" text NOT NULL DEFAULT 'VIDEO'
  CHECK ("captureKind" IN ('VIDEO','AUDIO'));
ALTER TABLE "Recording" ADD COLUMN "requestKey" uuid;
ALTER TABLE "MeetingAiRecap" ADD COLUMN automatic boolean NOT NULL DEFAULT false;
ALTER TABLE "Recording" DROP CONSTRAINT IF EXISTS "Recording_meetingId_key";
DROP INDEX IF EXISTS "Recording_meetingId_key";
CREATE UNIQUE INDEX "Recording_meetingId_requestKey_key" ON "Recording" ("meetingId","requestKey");
CREATE UNIQUE INDEX "Recording_one_audio_source" ON "Recording" ("meetingId") WHERE "captureKind"='AUDIO';
CREATE UNIQUE INDEX "Recording_one_pending_capture" ON "Recording" ("meetingId","captureKind")
  WHERE status IN ('STARTING','RECORDING','PROCESSING');
CREATE INDEX "Recording_meetingId_captureKind_createdAt_idx" ON "Recording" ("meetingId","captureKind","createdAt");

-- Deleting a video must not turn off the independent meeting audio recap.
CREATE OR REPLACE FUNCTION public.purge_recording_summary() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NEW.status IN ('DELETING','DELETED') OR NEW."expiresAt"<=now() THEN
    DELETE FROM public."RecordingSummary" WHERE "recordingId"=NEW.id;
    UPDATE public."MeetingAiRecap" SET enabled=false,published=false,"updatedAt"=now()
      WHERE "meetingId"=NEW."meetingId" AND NOT automatic;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purge_recording_summary() FROM PUBLIC,anon,authenticated;
COMMIT;

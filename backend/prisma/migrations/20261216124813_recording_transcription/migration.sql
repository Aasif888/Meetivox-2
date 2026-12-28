BEGIN;
-- CreateTable
CREATE TABLE "RecordingTranscript" (
    "recordingId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "language" TEXT NOT NULL DEFAULT 'multi',
    "model" TEXT NOT NULL DEFAULT 'nova-3',
    "requestedBy" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runId" UUID,
    "text" TEXT,
    "segments" JSONB,
    "errorCode" TEXT,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordingTranscript_pkey" PRIMARY KEY ("recordingId")
);

-- CreateIndex
CREATE INDEX "RecordingTranscript_status_createdAt_idx" ON "RecordingTranscript"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "RecordingTranscript" ADD CONSTRAINT "RecordingTranscript_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "Recording"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecordingTranscript" ADD CONSTRAINT "RecordingTranscript_status_check" CHECK (status IN ('QUEUED','PROCESSING','READY','FAILED'));
ALTER TABLE "RecordingTranscript" ADD CONSTRAINT "RecordingTranscript_attempts_check" CHECK (attempts BETWEEN 0 AND 5);
ALTER TABLE "RecordingTranscript" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "RecordingTranscript" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON "RecordingTranscript" FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON "RecordingTranscript" FROM authenticated; END IF;
END $$;

-- Soft deletion removes the transcript in the same transaction as the recording.
-- SECURITY INVOKER preserves the existing private backend/table-owner model.
CREATE FUNCTION public.purge_recording_transcript() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.status IN ('DELETING','DELETED') OR NEW."expiresAt" <= now() THEN
    DELETE FROM public."RecordingTranscript" WHERE "recordingId"=NEW.id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purge_recording_transcript() FROM PUBLIC;
CREATE TRIGGER recording_transcript_retention AFTER UPDATE OF status, "expiresAt" ON "Recording"
FOR EACH ROW EXECUTE FUNCTION public.purge_recording_transcript();
COMMIT;

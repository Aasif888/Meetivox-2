BEGIN;
CREATE TABLE "MeetingAiRecap" (
  "meetingId" uuid PRIMARY KEY REFERENCES "Meeting"(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  language text NOT NULL DEFAULT 'multi' CHECK (language IN ('multi','en','hi')),
  "requestedBy" text NOT NULL,
  "consentedAt" timestamptz NOT NULL DEFAULT now(),
  published boolean NOT NULL DEFAULT false,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "RecordingSummary" (
  "recordingId" uuid PRIMARY KEY REFERENCES "Recording"(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'WAITING_TRANSCRIPT' CHECK (status IN ('WAITING_TRANSCRIPT','QUEUED','PROCESSING','RETRY_WAIT','READY','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  "runId" uuid,
  model text,
  content jsonb,
  "errorCode" text,
  "startedAt" timestamptz,
  "completedAt" timestamptz,
  "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "RecordingSummary_status_nextAttemptAt_idx" ON "RecordingSummary"(status,"nextAttemptAt");
ALTER TABLE "MeetingAiRecap" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecordingSummary" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "MeetingAiRecap","RecordingSummary" FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.purge_recording_summary() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NEW.status IN ('DELETING','DELETED') OR NEW."expiresAt"<=now() THEN
    DELETE FROM public."RecordingSummary" WHERE "recordingId"=NEW.id;
    UPDATE public."MeetingAiRecap" SET enabled=false,published=false,"updatedAt"=now() WHERE "meetingId"=NEW."meetingId";
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purge_recording_summary() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER recording_summary_retention AFTER UPDATE OF status,"expiresAt" ON "Recording" FOR EACH ROW EXECUTE FUNCTION public.purge_recording_summary();
COMMIT;

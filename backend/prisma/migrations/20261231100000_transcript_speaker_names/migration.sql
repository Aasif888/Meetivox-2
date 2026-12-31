BEGIN;
-- Private transcript metadata inherits the existing transcript RLS, access and
-- deletion policies. Participant names are snapshots from the trusted join flow.
ALTER TABLE "RecordingTranscript" ADD COLUMN "speakerAssignments" jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof("speakerAssignments") = 'object');
COMMIT;

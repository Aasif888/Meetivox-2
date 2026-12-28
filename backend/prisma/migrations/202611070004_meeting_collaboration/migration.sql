BEGIN;
CREATE TABLE "MeetingCollaboration" (
  "meetingId" UUID PRIMARY KEY REFERENCES "Meeting"(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 0,
  state JSONB NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE "MeetingBoardAsset" (
  "meetingId" UUID NOT NULL REFERENCES "Meeting"(id) ON DELETE CASCADE,
  id TEXT NOT NULL, "dataUrl" TEXT NOT NULL, bytes INTEGER NOT NULL,
  PRIMARY KEY ("meetingId",id)
);
CREATE TABLE "MeetingOperation" (
  "meetingId" UUID NOT NULL REFERENCES "Meeting"(id) ON DELETE CASCADE,
  id UUID NOT NULL, "actorId" TEXT NOT NULL, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY ("meetingId",id)
);
ALTER TABLE "MeetingCollaboration" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingBoardAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeetingOperation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "MeetingCollaboration", "MeetingBoardAsset", "MeetingOperation" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON "MeetingCollaboration", "MeetingBoardAsset", "MeetingOperation" FROM anon;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON "MeetingCollaboration", "MeetingBoardAsset", "MeetingOperation" FROM authenticated;
  END IF;
END $$;
COMMIT;

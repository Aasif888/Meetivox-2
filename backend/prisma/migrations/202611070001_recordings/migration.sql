-- Additive only. Inspect/baseline your existing database before applying.
-- AppUser is deliberately untouched; no reset or destructive migration.
CREATE TABLE "Meeting" (
  "id" UUID PRIMARY KEY, "ownerId" TEXT NOT NULL, "title" TEXT NOT NULL,
  "roomName" TEXT NOT NULL UNIQUE, "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
  "recordingNoticeAt" TIMESTAMPTZ, "startedAt" TIMESTAMPTZ, "endedAt" TIMESTAMPTZ,
  "recapAudience" TEXT NOT NULL DEFAULT 'HOST' CHECK ("recapAudience" IN ('HOST','JOINED')),
  "allowDownloads" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "Meeting_ownerId_idx" ON "Meeting" ("ownerId");
CREATE TABLE "MeetingParticipant" (
  "meetingId" UUID NOT NULL REFERENCES "Meeting"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL, "joinedAt" TIMESTAMPTZ,
  PRIMARY KEY ("meetingId", "userId")
);
CREATE INDEX "MeetingParticipant_userId_idx" ON "MeetingParticipant" ("userId");
CREATE TABLE "Recording" (
  "id" UUID PRIMARY KEY, "meetingId" UUID NOT NULL UNIQUE REFERENCES "Meeting"("id"),
  "ownerId" TEXT NOT NULL, "objectKey" TEXT NOT NULL UNIQUE, "versionId" TEXT, "egressId" TEXT UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'STARTING' CHECK ("status" IN ('STARTING','RECORDING','PROCESSING','READY','FAILED','DELETING','DELETED')),
  "sizeBytes" BIGINT NOT NULL DEFAULT 0 CHECK ("sizeBytes" >= 0), "durationSeconds" DOUBLE PRECISION,
  "errorCode" TEXT, "partialCapture" BOOLEAN NOT NULL DEFAULT false, "expiresAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "Recording_ownerId_createdAt_idx" ON "Recording" ("ownerId", "createdAt");
CREATE INDEX "Recording_status_idx" ON "Recording" ("status");
CREATE TABLE "RecordingWebhook" ("id" TEXT PRIMARY KEY, "processedAt" TIMESTAMPTZ NOT NULL DEFAULT now());

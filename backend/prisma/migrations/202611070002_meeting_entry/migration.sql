-- Additive migration after 202611070001_recordings. No existing data is deleted.
ALTER TABLE "Meeting"
 ADD COLUMN "hostName" TEXT,
 ADD COLUMN "scheduledAt" TIMESTAMPTZ,
 ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'UTC',
 ADD COLUMN "durationMinutes" INTEGER NOT NULL DEFAULT 60 CHECK ("durationMinutes" BETWEEN 15 AND 480),
 ADD COLUMN "expiresAt" TIMESTAMPTZ,
 ADD COLUMN "cancelledAt" TIMESTAMPTZ,
 ADD COLUMN "locked" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "accessMode" TEXT NOT NULL DEFAULT 'SIGNED_IN' CHECK ("accessMode" IN ('SIGNED_IN','ANYONE','INVITE_ONLY')),
 ADD COLUMN "waitingRoom" BOOLEAN NOT NULL DEFAULT true,
 ADD COLUMN "joinBeforeHost" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "maxParticipants" INTEGER NOT NULL DEFAULT 6 CHECK ("maxParticipants" BETWEEN 2 AND 100),
 ADD COLUMN "passcodeHash" TEXT,
 ADD COLUMN "creationKey" UUID,
 ADD COLUMN "roomClosedAt" TIMESTAMPTZ;
CREATE UNIQUE INDEX "Meeting_ownerId_creationKey_key" ON "Meeting" ("ownerId","creationKey");
ALTER TABLE "MeetingParticipant"
 ADD COLUMN "displayName" TEXT,
 ADD COLUMN "reservedUntil" TIMESTAMPTZ,
 ADD COLUMN "leftAt" TIMESTAMPTZ,
 ADD COLUMN "removedAt" TIMESTAMPTZ,
 ADD COLUMN "participantSid" TEXT;
CREATE TABLE "MeetingGuest" (
 "id" UUID PRIMARY KEY, "meetingId" UUID NOT NULL REFERENCES "Meeting"("id") ON DELETE CASCADE,
 "tokenHash" TEXT NOT NULL UNIQUE, "displayName" TEXT NOT NULL, "expiresAt" TIMESTAMPTZ NOT NULL
);
CREATE TABLE "MeetingAccess" (
 "meetingId" UUID NOT NULL REFERENCES "Meeting"("id") ON DELETE CASCADE, "principalId" TEXT NOT NULL,
 "expiresAt" TIMESTAMPTZ NOT NULL, PRIMARY KEY ("meetingId","principalId")
);
CREATE TABLE "MeetingAdmission" (
 "meetingId" UUID NOT NULL REFERENCES "Meeting"("id") ON DELETE CASCADE, "principalId" TEXT NOT NULL,
 "displayName" TEXT NOT NULL, "status" TEXT NOT NULL CHECK ("status" IN ('PENDING','ADMITTED','REJECTED','CANCELLED')),
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY ("meetingId","principalId")
);
CREATE TABLE "MeetingRateLimit" ("key" TEXT PRIMARY KEY, "count" INTEGER NOT NULL, "expiresAt" TIMESTAMPTZ NOT NULL);
CREATE INDEX "MeetingAdmission_status_lastSeenAt_idx" ON "MeetingAdmission" ("status","lastSeenAt");

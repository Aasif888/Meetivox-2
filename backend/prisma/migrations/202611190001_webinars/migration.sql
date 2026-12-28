BEGIN;
-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING_EMAIL', 'REGISTERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PresenceState" AS ENUM ('RESERVED', 'ACTIVE', 'LEFT');

-- CreateEnum
CREATE TYPE "EmailKind" AS ENUM ('ACCESS', 'REMINDER', 'RESCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED', 'SUPPRESSED');

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "meetingType" TEXT NOT NULL DEFAULT 'MEETING';

-- CreateTable
CREATE TABLE "Webinar" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "meetingId" UUID NOT NULL,
    "creationKey" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "hostName" TEXT,
    "scheduledAt" TIMESTAMPTZ(6) NOT NULL,
    "timezone" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "maxAttendees" INTEGER NOT NULL DEFAULT 100,
    "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "speakers" JSONB,
    "startedAt" TIMESTAMPTZ(6),
    "endedAt" TIMESTAMPTZ(6),
    "endingAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "roomEmptySince" TIMESTAMPTZ(6),
    "hostAbsentSince" TIMESTAMPTZ(6),
    "recordingStartedAt" TIMESTAMPTZ(6),
    "registeredCount" INTEGER NOT NULL DEFAULT 0,
    "attendedCount" INTEGER NOT NULL DEFAULT 0,
    "peakAttendees" INTEGER NOT NULL DEFAULT 0,
    "recapPublished" BOOLEAN NOT NULL DEFAULT false,
    "recapRecordingId" UUID,
    "recapPublishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Webinar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebinarRegistration" (
    "id" UUID NOT NULL,
    "webinarId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "displayName" TEXT,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING_EMAIL',
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "emailVerifiedAt" TIMESTAMPTZ(6),
    "emailBouncedAt" TIMESTAMPTZ(6),
    "firstJoinedAt" TIMESTAMPTZ(6),
    "lastJoinedAt" TIMESTAMPTZ(6),
    "anonymizedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebinarRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebinarPresence" (
    "id" UUID NOT NULL,
    "webinarId" UUID NOT NULL,
    "registrationId" UUID NOT NULL,
    "state" "PresenceState" NOT NULL DEFAULT 'RESERVED',
    "reservedUntil" TIMESTAMPTZ(6) NOT NULL,
    "activeAt" TIMESTAMPTZ(6),
    "leftAt" TIMESTAMPTZ(6),
    "participantSid" TEXT,
    "eventAt" TIMESTAMPTZ(6),
    "lastSeenAt" TIMESTAMPTZ(6),

    CONSTRAINT "WebinarPresence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebinarEmailOutbox" (
    "id" UUID NOT NULL,
    "registrationId" UUID NOT NULL,
    "kind" "EmailKind" NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(6),
    "lastError" TEXT,
    "providerId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebinarEmailOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebinarWebhookEvent" (
    "eventId" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebinarWebhookEvent_pkey" PRIMARY KEY ("eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Webinar_meetingId_key" ON "Webinar"("meetingId");

-- CreateIndex
CREATE UNIQUE INDEX "Webinar_slug_key" ON "Webinar"("slug");

-- CreateIndex
CREATE INDEX "Webinar_ownerId_scheduledAt_idx" ON "Webinar"("ownerId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Webinar_ownerId_startedAt_endedAt_idx" ON "Webinar"("ownerId", "startedAt", "endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Webinar_ownerId_creationKey_key" ON "Webinar"("ownerId", "creationKey");

-- CreateIndex
CREATE INDEX "WebinarRegistration_webinarId_status_idx" ON "WebinarRegistration"("webinarId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WebinarRegistration_webinarId_emailNormalized_key" ON "WebinarRegistration"("webinarId", "emailNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "WebinarPresence_registrationId_key" ON "WebinarPresence"("registrationId");

-- CreateIndex
CREATE INDEX "WebinarPresence_webinarId_state_idx" ON "WebinarPresence"("webinarId", "state");

-- CreateIndex
CREATE INDEX "WebinarPresence_webinarId_reservedUntil_idx" ON "WebinarPresence"("webinarId", "reservedUntil");

-- CreateIndex
CREATE INDEX "WebinarEmailOutbox_status_nextAttemptAt_idx" ON "WebinarEmailOutbox"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WebinarEmailOutbox_registrationId_createdAt_idx" ON "WebinarEmailOutbox"("registrationId", "createdAt");

-- CreateIndex
CREATE INDEX "WebinarEmailOutbox_providerId_idx" ON "WebinarEmailOutbox"("providerId");

-- CreateIndex
CREATE INDEX "WebinarWebhookEvent_receivedAt_idx" ON "WebinarWebhookEvent"("receivedAt");

-- AddForeignKey
ALTER TABLE "Webinar" ADD CONSTRAINT "Webinar_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebinarRegistration" ADD CONSTRAINT "WebinarRegistration_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "Webinar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebinarPresence" ADD CONSTRAINT "WebinarPresence_webinarId_fkey" FOREIGN KEY ("webinarId") REFERENCES "Webinar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebinarPresence" ADD CONSTRAINT "WebinarPresence_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "WebinarRegistration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebinarEmailOutbox" ADD CONSTRAINT "WebinarEmailOutbox_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "WebinarRegistration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Application-level invariants and private backend-only access.
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_meetingType_check" CHECK ("meetingType" IN ('MEETING','WEBINAR'));
CREATE INDEX "Meeting_meetingType_ownerId_idx" ON "Meeting"("meetingType","ownerId");
ALTER TABLE "Webinar" ADD CONSTRAINT "Webinar_capacity_check" CHECK ("maxAttendees" BETWEEN 1 AND 100), ADD CONSTRAINT "Webinar_duration_check" CHECK ("durationMinutes" BETWEEN 15 AND 480), ADD CONSTRAINT "Webinar_slug_check" CHECK (slug ~ '^webinar-[a-z0-9]{8}$');
CREATE UNIQUE INDEX "Webinar_reminder_once" ON "WebinarEmailOutbox"("registrationId",kind) WHERE kind='REMINDER';
DO $webinar_private$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['Webinar','WebinarRegistration','WebinarPresence','WebinarEmailOutbox','WebinarWebhookEvent'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',t,r); END IF;
  END LOOP;
 END LOOP;
END $webinar_private$;

COMMIT;

ALTER TABLE "Webinar" ADD COLUMN "chatEnabled" boolean NOT NULL DEFAULT true;
CREATE TABLE "WebinarMessage" (
 id uuid PRIMARY KEY, "webinarId" uuid NOT NULL REFERENCES "Webinar"(id) ON DELETE CASCADE,
 "registrationId" uuid REFERENCES "WebinarRegistration"(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('CHAT','QUESTION')), body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
 pinned boolean NOT NULL DEFAULT false, answered boolean NOT NULL DEFAULT false,
 "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "WebinarMessage_webinarId_kind_createdAt_idx" ON "WebinarMessage"("webinarId",kind,"createdAt");
CREATE INDEX "WebinarMessage_registrationId_idx" ON "WebinarMessage"("registrationId");
CREATE TABLE "WebinarQuestionVote" (
 "messageId" uuid NOT NULL REFERENCES "WebinarMessage"(id) ON DELETE CASCADE,
 "registrationId" uuid NOT NULL REFERENCES "WebinarRegistration"(id) ON DELETE CASCADE,
 PRIMARY KEY ("messageId","registrationId")
);
CREATE INDEX "WebinarQuestionVote_registrationId_idx" ON "WebinarQuestionVote"("registrationId");
CREATE TABLE "WebinarPoll" (
 id uuid PRIMARY KEY, "webinarId" uuid NOT NULL REFERENCES "Webinar"(id) ON DELETE CASCADE,
 question text NOT NULL CHECK(length(question) BETWEEN 1 AND 240),
 options jsonb NOT NULL CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
 closed boolean NOT NULL DEFAULT false, "showResults" boolean NOT NULL DEFAULT false,
 "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX "WebinarPoll_webinarId_createdAt_idx" ON "WebinarPoll"("webinarId","createdAt");
CREATE UNIQUE INDEX "WebinarPoll_one_open" ON "WebinarPoll"("webinarId") WHERE NOT closed;
CREATE TABLE "WebinarPollVote" (
 "pollId" uuid NOT NULL REFERENCES "WebinarPoll"(id) ON DELETE CASCADE,
 "registrationId" uuid NOT NULL REFERENCES "WebinarRegistration"(id) ON DELETE CASCADE,
 choice integer NOT NULL CHECK(choice BETWEEN 0 AND 5),
 PRIMARY KEY ("pollId","registrationId")
);
CREATE INDEX "WebinarPollVote_registrationId_idx" ON "WebinarPollVote"("registrationId");
-- Private backend-only data: Clerk/access-link authorization is enforced by Nest.
ALTER TABLE "WebinarMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebinarQuestionVote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebinarPoll" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebinarPollVote" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "WebinarMessage","WebinarQuestionVote","WebinarPoll","WebinarPollVote" FROM PUBLIC,anon,authenticated;
-- Registration erasure also removes authored content and votes, including scheduled anonymization.
CREATE FUNCTION webinar_engagement_erase() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW."anonymizedAt" IS NOT NULL AND OLD."anonymizedAt" IS NULL THEN
  DELETE FROM "WebinarMessage" WHERE "registrationId"=NEW.id;
  DELETE FROM "WebinarQuestionVote" WHERE "registrationId"=NEW.id;
  DELETE FROM "WebinarPollVote" WHERE "registrationId"=NEW.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION webinar_engagement_erase() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER webinar_engagement_erase AFTER UPDATE OF "anonymizedAt" ON "WebinarRegistration" FOR EACH ROW EXECUTE FUNCTION webinar_engagement_erase();

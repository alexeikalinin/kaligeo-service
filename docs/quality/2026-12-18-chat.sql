BEGIN;
SET LOCAL lock_timeout='3s';
CREATE TABLE IF NOT EXISTS "ReportChatTurn" (
 "jobId" text NOT NULL REFERENCES "AuditJob"(id) ON DELETE CASCADE,
 viewer text NOT NULL, id text NOT NULL, question text NOT NULL, answer text,
 "createdAt" timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY ("jobId",viewer,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS "ReportChatTurn_pending" ON "ReportChatTurn" ("jobId") WHERE answer IS NULL;
ALTER TABLE "ReportChatTurn" ENABLE ROW LEVEL SECURITY;
COMMIT;

-- Additive rollout migration. Apply before enabling MEASUREMENT_JOURNAL_ENABLED.
-- Intentionally does not adopt Prisma migration history for an existing database.
BEGIN;
CREATE TABLE "MeasurementObservation" (
  "id" TEXT PRIMARY KEY,
  "jobId" TEXT NOT NULL REFERENCES "AuditJob"("id") ON DELETE CASCADE,
  "platform" TEXT NOT NULL,
  "query" TEXT NOT NULL,
  "runKey" TEXT NOT NULL DEFAULT 'audit',
  "trial" INTEGER NOT NULL DEFAULT 0 CHECK ("trial" >= 0),
  "contract" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','RUNNING','FAILED','COMPLETED')),
  "response" TEXT,
  "sourceEvidence" JSONB,
  "observedAt" TIMESTAMP(3),
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MeasurementObservation_jobId_platform_idx" ON "MeasurementObservation"("jobId", "platform");
CREATE TABLE "MeasurementAttempt" (
  "id" TEXT PRIMARY KEY,
  "observationId" TEXT NOT NULL REFERENCES "MeasurementObservation"("id") ON DELETE CASCADE,
  "status" TEXT NOT NULL DEFAULT 'RUNNING' CHECK ("status" IN ('RUNNING','FAILED','COMPLETED','ABANDONED')),
  "errorCode" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3)
);
CREATE INDEX "MeasurementAttempt_observationId_startedAt_idx" ON "MeasurementAttempt"("observationId", "startedAt");
COMMIT;

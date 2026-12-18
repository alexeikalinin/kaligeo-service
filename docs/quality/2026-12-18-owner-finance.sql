-- Apply before deploying either web or billing worker. Historical amounts remain unknown until reconciled.
ALTER TABLE "AuditJob"
  ADD COLUMN IF NOT EXISTS "quotedMinor" INTEGER,
  ADD COLUMN IF NOT EXISTS "ownerCosts" JSONB;

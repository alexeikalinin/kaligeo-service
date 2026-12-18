BEGIN;
SET LOCAL lock_timeout='3s';
ALTER TABLE "AuditJob" ADD COLUMN IF NOT EXISTS "initialPeriods" integer NOT NULL DEFAULT 1 CHECK ("initialPeriods" IN (1,3));
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "prepaidRemaining" integer NOT NULL DEFAULT 0 CHECK ("prepaidRemaining" BETWEEN 0 AND 2),
 ADD COLUMN IF NOT EXISTS "renewalDisabled" boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS "SearchConnection" (
 "clientId" text NOT NULL REFERENCES "Client"(id) ON DELETE CASCADE,
 market text NOT NULL, site text NOT NULL, provider text NOT NULL,
 credential text NOT NULL, property text NOT NULL, snapshot jsonb NOT NULL, "syncedAt" timestamp(3) NOT NULL,
 PRIMARY KEY ("clientId",market,site,provider));
ALTER TABLE "SearchConnection" ENABLE ROW LEVEL SECURITY;
COMMIT;

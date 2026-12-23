CREATE TABLE IF NOT EXISTS "KaliGeoExperiment" (
  slot text PRIMARY KEY CHECK (slot IN ('2026-12-23','2027-01-22','2027-02-22','2027-03-22')),
  summary jsonb NOT NULL
);
ALTER TABLE "KaliGeoExperiment" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "KaliGeoExperiment" FROM anon, authenticated;

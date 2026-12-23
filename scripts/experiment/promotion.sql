CREATE TABLE IF NOT EXISTS "KaliGeoPromotion" (
  id text PRIMARY KEY,
  page_key text UNIQUE,
  payload jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  history jsonb NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE "KaliGeoPromotion" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "KaliGeoPromotion" FROM PUBLIC, anon, authenticated;

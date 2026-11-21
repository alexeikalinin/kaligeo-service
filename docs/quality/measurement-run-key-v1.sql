-- Only for a DB where the earlier measurement-journal migration already ran.
-- Fresh databases use the updated cumulative measurement-journal-v1.sql instead.
ALTER TABLE "MeasurementObservation" ADD COLUMN "runKey" TEXT NOT NULL DEFAULT 'audit';

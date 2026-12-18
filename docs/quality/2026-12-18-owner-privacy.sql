-- Server-side Prisma connections use the table owner. No browser reads these tables directly.
ALTER TABLE "AuditJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServiceInquiry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeasurementObservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MeasurementAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ImplementationJournal" ENABLE ROW LEVEL SECURITY;

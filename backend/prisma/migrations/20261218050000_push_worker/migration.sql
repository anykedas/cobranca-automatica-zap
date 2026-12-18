DROP INDEX "push_jobs_status_createdAt_idx";
ALTER TABLE "push_jobs" ADD COLUMN "leaseUntil" TIMESTAMP(3), ADD COLUMN "nextAttemptAt" TIMESTAMP(3);
CREATE INDEX "push_jobs_status_nextAttemptAt_leaseUntil_idx" ON "push_jobs"("status", "nextAttemptAt", "leaseUntil");

CREATE TABLE "customer_audits" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "changedFields" JSONB NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'WEB',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_audits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_audits_customerId_createdAt_idx" ON "customer_audits"("customerId", "createdAt");
CREATE INDEX "customer_audits_actorUserId_createdAt_idx" ON "customer_audits"("actorUserId", "createdAt");

ALTER TABLE "customer_audits"
ADD CONSTRAINT "customer_audits_actorUserId_fkey"
FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

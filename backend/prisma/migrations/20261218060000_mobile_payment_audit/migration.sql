ALTER TABLE "payments" ADD COLUMN "recordedByUserId" TEXT;

CREATE INDEX "payments_recordedByUserId_idx" ON "payments"("recordedByUserId");

ALTER TABLE "payments"
ADD CONSTRAINT "payments_recordedByUserId_fkey"
FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

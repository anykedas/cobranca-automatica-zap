BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContactProgressStatus') THEN
    CREATE TYPE "ContactProgressStatus" AS ENUM ('PENDING', 'OPENED', 'COMPLETED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "contact_progress" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" "ContactProgressStatus" NOT NULL DEFAULT 'PENDING',
    "openedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contact_progress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "contact_progress_customerId_key" ON "contact_progress"("customerId");
CREATE INDEX IF NOT EXISTS "contact_progress_status_idx" ON "contact_progress"("status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contact_progress_customerId_fkey') THEN
    ALTER TABLE "contact_progress"
    ADD CONSTRAINT "contact_progress_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "customers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

-- Todos os clientes existentes entram pendentes, inclusive os inativos.
INSERT INTO "contact_progress" ("id", "customerId", "status", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."id", 'PENDING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "customers" c
ON CONFLICT ("customerId") DO NOTHING;

COMMIT;
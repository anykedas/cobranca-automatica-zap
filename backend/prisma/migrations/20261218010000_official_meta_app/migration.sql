-- CreateEnum
CREATE TYPE "CustomerOriginNumber" AS ENUM ('ONE', 'TWO', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CustomerChannel" AS ENUM ('MANUAL', 'OFFICIAL');

-- CreateEnum
CREATE TYPE "CustomerMigrationStatus" AS ENUM ('NOT_MIGRATED', 'PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "OfficialMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "OfficialMessageKind" AS ENUM ('TEXT', 'MEDIA', 'TEMPLATE');

-- CreateEnum
CREATE TYPE "OfficialMessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'RECEIVED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DispatchType" AS ENUM ('D_MINUS_1', 'D_PLUS_1', 'MIGRATION', 'HUMAN_TEMPLATE');

-- CreateEnum
CREATE TYPE "DispatchStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED_PAID', 'CANCELLED_OPTOUT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SchedulerMode" AS ENUM ('OFF', 'SIMULATION', 'ACTIVE');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('ANDROID', 'IOS', 'WEB');

-- CreateEnum
CREATE TYPE "PushJobStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "MetaSecretType" AS ENUM ('ACCESS_TOKEN', 'APP_SECRET', 'VERIFY_TOKEN');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "channel" "CustomerChannel" NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "migratedAt" TIMESTAMP(3),
ADD COLUMN     "migrationStatus" "CustomerMigrationStatus" NOT NULL DEFAULT 'NOT_MIGRATED',
ADD COLUMN     "normalizedPhone" TEXT,
ADD COLUMN     "optInAt" TIMESTAMP(3),
ADD COLUMN     "optInSource" TEXT,
ADD COLUMN     "optOutAt" TIMESTAMP(3),
ADD COLUMN     "optOutSource" TEXT,
ADD COLUMN     "originNumber" "CustomerOriginNumber" NOT NULL DEFAULT 'UNKNOWN';

-- CreateTable
CREATE TABLE "whatsapp_accounts" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'ONE',
    "instanceId" TEXT,
    "phoneNumberId" TEXT,
    "wabaId" TEXT,
    "displayNumber" TEXT,
    "alias" TEXT NOT NULL DEFAULT 'Número oficial',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "pilotAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "customerId" TEXT,
    "peerWaId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "lastMessageAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "windowExpiresAt" TIMESTAMP(3),
    "lastReadMessageId" TEXT,
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "pendingReply" BOOLEAN NOT NULL DEFAULT false,
    "status" "ConversationStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "direction" "OfficialMessageDirection" NOT NULL,
    "kind" "OfficialMessageKind" NOT NULL,
    "status" "OfficialMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "body" TEXT,
    "mediaId" TEXT,
    "mediaPath" TEXT,
    "mediaMimeType" TEXT,
    "mediaSize" INTEGER,
    "templateName" TEXT,
    "wamid" TEXT,
    "clientRequestId" TEXT,
    "dispatchId" TEXT,
    "authorUserId" TEXT,
    "providerTimestamp" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_dispatches" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "dueDateReference" TIMESTAMP(3) NOT NULL,
    "type" "DispatchType" NOT NULL,
    "status" "DispatchStatus" NOT NULL DEFAULT 'QUEUED',
    "templateName" TEXT NOT NULL,
    "wamid" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "attemptId" TEXT,
    "lastErrorCode" TEXT,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_simulations" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "customerId" TEXT,
    "dueDateReference" TIMESTAMP(3),
    "type" "DispatchType",
    "eligible" BOOLEAN NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_simulations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "accountId" TEXT,
    "payloadHash" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_event_items" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "webhook_event_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_jobs" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "status" "PushJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_config" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "mode" "SchedulerMode" NOT NULL DEFAULT 'SIMULATION',
    "templates" JSONB NOT NULL,
    "testedVersion" INTEGER,
    "testedAt" TIMESTAMP(3),
    "webhookVerifiedAt" TIMESTAMP(3),
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_secrets" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "type" "MetaSecretType" NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meta_secrets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meta_audit" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fields" TEXT[],
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_migrations" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "messageId" TEXT,
    "status" "CustomerMigrationStatus" NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "customer_migrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_scope_key" ON "whatsapp_accounts"("scope");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_instanceId_key" ON "whatsapp_accounts"("instanceId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_phoneNumberId_key" ON "whatsapp_accounts"("phoneNumberId");

-- CreateIndex
CREATE INDEX "whatsapp_accounts_wabaId_idx" ON "whatsapp_accounts"("wabaId");

-- CreateIndex
CREATE INDEX "conversations_accountId_updatedAt_idx" ON "conversations"("accountId", "updatedAt");

-- CreateIndex
CREATE INDEX "conversations_customerId_idx" ON "conversations"("customerId");

-- CreateIndex
CREATE INDEX "conversations_pendingReply_lastMessageAt_idx" ON "conversations"("pendingReply", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_accountId_peerWaId_key" ON "conversations"("accountId", "peerWaId");

-- CreateIndex
CREATE UNIQUE INDEX "messages_wamid_key" ON "messages"("wamid");

-- CreateIndex
CREATE UNIQUE INDEX "messages_dispatchId_key" ON "messages"("dispatchId");

-- CreateIndex
CREATE INDEX "messages_conversationId_createdAt_id_idx" ON "messages"("conversationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "messages_status_createdAt_idx" ON "messages"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "messages_accountId_clientRequestId_key" ON "messages"("accountId", "clientRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "billing_dispatches_wamid_key" ON "billing_dispatches"("wamid");

-- CreateIndex
CREATE INDEX "billing_dispatches_status_nextAttemptAt_idx" ON "billing_dispatches"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "billing_dispatches_accountId_createdAt_idx" ON "billing_dispatches"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "billing_dispatches_customerId_dueDateReference_type_key" ON "billing_dispatches"("customerId", "dueDateReference", "type");

-- CreateIndex
CREATE INDEX "billing_simulations_runId_createdAt_idx" ON "billing_simulations"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "webhook_events_payloadHash_idx" ON "webhook_events"("payloadHash");

-- CreateIndex
CREATE INDEX "webhook_events_status_receivedAt_idx" ON "webhook_events"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "webhook_event_items_itemType_idx" ON "webhook_event_items"("itemType");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_event_items_eventId_itemKey_key" ON "webhook_event_items"("eventId", "itemKey");

-- CreateIndex
CREATE UNIQUE INDEX "devices_token_key" ON "devices"("token");

-- CreateIndex
CREATE INDEX "devices_userId_disabledAt_idx" ON "devices"("userId", "disabledAt");

-- CreateIndex
CREATE INDEX "push_jobs_status_createdAt_idx" ON "push_jobs"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "push_jobs_messageId_deviceId_key" ON "push_jobs"("messageId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refreshHash_key" ON "auth_sessions"("refreshHash");

-- CreateIndex
CREATE INDEX "auth_sessions_userId_expiresAt_idx" ON "auth_sessions"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "auth_sessions_familyId_idx" ON "auth_sessions"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "meta_config_accountId_key" ON "meta_config"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "meta_secrets_accountId_type_key" ON "meta_secrets"("accountId", "type");

-- CreateIndex
CREATE INDEX "meta_audit_accountId_createdAt_idx" ON "meta_audit"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "customer_migrations_customerId_key" ON "customer_migrations"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_migrations_messageId_key" ON "customer_migrations"("messageId");

-- CreateIndex
CREATE INDEX "customer_migrations_status_requestedAt_idx" ON "customer_migrations"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "customers_normalizedPhone_idx" ON "customers"("normalizedPhone");

-- CreateIndex
CREATE INDEX "customers_originNumber_channel_idx" ON "customers"("originNumber", "channel");

-- CreateIndex
CREATE INDEX "payments_customerId_dueDateReference_idx" ON "payments"("customerId", "dueDateReference");

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "whatsapp_instances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_dispatchId_fkey" FOREIGN KEY ("dispatchId") REFERENCES "billing_dispatches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_dispatches" ADD CONSTRAINT "billing_dispatches_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_dispatches" ADD CONSTRAINT "billing_dispatches_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_event_items" ADD CONSTRAINT "webhook_event_items_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "webhook_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_jobs" ADD CONSTRAINT "push_jobs_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_jobs" ADD CONSTRAINT "push_jobs_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_config" ADD CONSTRAINT "meta_config_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_secrets" ADD CONSTRAINT "meta_secrets_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_audit" ADD CONSTRAINT "meta_audit_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meta_audit" ADD CONSTRAINT "meta_audit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_migrations" ADD CONSTRAINT "customer_migrations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_migrations" ADD CONSTRAINT "customer_migrations_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "whatsapp_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_migrations" ADD CONSTRAINT "customer_migrations_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Origem inferida somente quando a distribuição por instância é inequívoca.
-- Nenhum consentimento é criado por este backfill.
WITH instance_counts AS (
  SELECT wi."id", count(c."id")::BIGINT AS customer_count
  FROM "whatsapp_instances" wi
  LEFT JOIN "customers" c ON c."whatsappId" = wi."id"
  GROUP BY wi."id"
), ranked AS (
  SELECT "id", customer_count,
         row_number() OVER (ORDER BY customer_count DESC, "id") AS position,
         count(*) OVER () AS instance_count,
         max(customer_count) OVER () AS largest_count,
         lead(customer_count) OVER (ORDER BY customer_count DESC, "id") AS next_count
  FROM instance_counts
), phone_digits AS (
  SELECT "id", "whatsappId", regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g') AS digits
  FROM "customers"
)
UPDATE "customers" c
SET "originNumber" = CASE
      WHEN r.position = 1 AND r.customer_count > coalesce(r.next_count, 0) THEN 'ONE'::"CustomerOriginNumber"
      WHEN r.position = 2 AND r.instance_count = 2 AND r.customer_count < r.largest_count THEN 'TWO'::"CustomerOriginNumber"
      ELSE 'UNKNOWN'::"CustomerOriginNumber"
    END,
    "normalizedPhone" = CASE
      WHEN length(p.digits) = 13 AND left(p.digits, 3) = '551' AND substring(p.digits, 5, 1) <> '9' THEN substring(p.digits, 3)
      WHEN length(p.digits) = 11 AND left(p.digits, 1) = '1' AND substring(p.digits, 3, 1) <> '9' THEN p.digits
      WHEN length(p.digits) = 11 AND substring(p.digits, 3, 1) = '9' AND left(p.digits, 2) <> '55' THEN '55' || p.digits
      WHEN length(p.digits) = 10 AND left(p.digits, 2) <> '55' THEN '55' || p.digits
      ELSE p.digits
    END
FROM phone_digits p
LEFT JOIN ranked r ON r."id" = p."whatsappId"
WHERE p."id" = c."id";
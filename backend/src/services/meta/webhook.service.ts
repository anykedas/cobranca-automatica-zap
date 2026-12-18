import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MetaSecretType, Prisma, PrismaClient } from '@prisma/client';
import { config, prisma } from '../../config/index.js';
import type { EncryptedSecretRecord } from './encryption.service.js';
import { decryptMetaSecret } from './encryption.service.js';
import { createMetaCloudClient, MetaApiError } from './cloud-api.client.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_ORDER: Record<string, number> = {
  QUEUED: 0, SENDING: 1, SENT: 2, DELIVERED: 3, READ: 4, FAILED: 5,
  UNKNOWN: -1, RECEIVED: -1, CANCELLED_PAID: 6, CANCELLED_OPTOUT: 6
};

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function string(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function secondsToDate(value: unknown): Date | null {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : null;
}

function isNewUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function timingSafeStringEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function verifyWebhookSignature(rawBody: Uint8Array, signature: string | undefined, appSecret: string): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature) || !appSecret) return false;
  const supplied = Buffer.from(signature.slice(7), 'hex');
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function webhookItemKey(messageId: string): string {
  return `message:${messageId}`;
}

export function shouldAdvanceMessageStatus(current: string, next: string): boolean {
  const currentOrder = STATUS_ORDER[current] ?? -1;
  const nextOrder = STATUS_ORDER[next] ?? -1;
  return nextOrder >= 0 && nextOrder > currentOrder;
}

async function readSecret(type: MetaSecretType, db: PrismaClient = prisma): Promise<{ account: { id: string; phoneNumberId: string | null; wabaId: string | null }; value: string } | null> {
  const account = await db.whatsAppAccount.findUnique({ where: { scope: 'ONE' } });
  if (!account) return null;
  const secret = await db.metaSecret.findUnique({ where: { accountId_type: { accountId: account.id, type } } });
  if (!secret) return null;
  return { account, value: decryptMetaSecret(secret as EncryptedSecretRecord) };
}

export async function verifyWebhookChallenge(mode: unknown, token: unknown, challenge: unknown): Promise<string | null> {
  if (mode !== 'subscribe' || typeof token !== 'string' || typeof challenge !== 'string') return null;
  const configured = await readSecret(MetaSecretType.VERIFY_TOKEN);
  if (!configured || !timingSafeStringEqual(token, configured.value)) return null;
  await prisma.metaConfig.updateMany({ where: { accountId: configured.account.id }, data: { webhookVerifiedAt: new Date() } });
  return challenge;
}

function getMessageText(message: JsonRecord): string | null {
  const text = record(message.text);
  if (text) return string(text.body);
  const button = record(message.button);
  if (button) return string(button.text);
  const interactive = record(message.interactive);
  const buttonReply = record(interactive?.button_reply);
  if (buttonReply) return string(buttonReply.title);
  const listReply = record(interactive?.list_reply);
  return listReply ? string(listReply.title) : null;
}

function getMedia(message: JsonRecord): { id: string | null; mimeType: string | null } {
  for (const key of ['image', 'video', 'audio', 'document', 'sticker']) {
    const value = record(message[key]);
    if (value) return { id: string(value.id), mimeType: string(value.mime_type) };
  }
  return { id: null, mimeType: null };
}

async function createInboundMessage(
  db: Prisma.TransactionClient,
  eventId: string,
  accountId: string,
  rawMessage: unknown,
  createdAt: Date
): Promise<void> {
  const message = record(rawMessage);
  const wamid = string(message?.id);
  const peerWaId = string(message?.from);
  if (!message || !wamid || !peerWaId) return;

  await db.webhookEventItem.create({
    data: { eventId, itemKey: webhookItemKey(wamid), itemType: 'message' }
  });

  const providerTimestamp = secondsToDate(message.timestamp) ?? createdAt;
  const body = getMessageText(message);
  const media = getMedia(message);
  const kind = body !== null ? 'TEXT' : 'MEDIA';
  const matchingCustomers = await db.customer.findMany({
    where: { OR: [{ normalizedPhone: peerWaId }, { phone: peerWaId }] },
    select: { id: true },
    take: 2
  });
  const customer = matchingCustomers.length === 1 ? matchingCustomers[0] : null;
  const existing = await db.conversation.findUnique({
    where: { accountId_peerWaId: { accountId, peerWaId } },
    select: { id: true, lastMessageAt: true, lastInboundAt: true, unreadCount: true }
  });
  const newest = existing?.lastMessageAt && existing.lastMessageAt > providerTimestamp ? existing.lastMessageAt : providerTimestamp;
  const latestInbound = existing?.lastInboundAt && existing.lastInboundAt > providerTimestamp ? existing.lastInboundAt : providerTimestamp;
  const conversation = existing
    ? await db.conversation.update({
        where: { id: existing.id },
        data: {
          customerId: customer?.id ?? undefined,
          phone: peerWaId,
          lastMessageAt: newest,
          lastInboundAt: latestInbound,
          windowExpiresAt: new Date(latestInbound.getTime() + DAY_MS),
          unreadCount: { increment: 1 },
          pendingReply: true,
          status: 'OPEN'
        }
      })
    : await db.conversation.create({
        data: {
          accountId, customerId: customer?.id, peerWaId, phone: peerWaId,
          lastMessageAt: providerTimestamp, lastInboundAt: providerTimestamp,
          windowExpiresAt: new Date(providerTimestamp.getTime() + DAY_MS), unreadCount: 1,
          pendingReply: true, status: 'OPEN'
        }
      });

  const savedMessage = await db.officialMessage.create({
    data: {
      accountId, conversationId: conversation.id, direction: 'INBOUND', kind,
      status: 'RECEIVED', body, mediaId: media.id, mediaMimeType: media.mimeType,
      wamid, providerTimestamp, sentAt: providerTimestamp, createdAt: providerTimestamp
    }
  });

  if (media.id) {
    await db.mediaJob.create({ data: { messageId: savedMessage.id, accountId } });
  }

  const devices = await db.device.findMany({ where: { disabledAt: null }, select: { id: true } });
  if (devices.length) {
    await db.pushJob.createMany({
      data: devices.map((device) => ({ messageId: savedMessage.id, deviceId: device.id })),
      skipDuplicates: true
    });
  }
}

function mapProviderStatus(status: unknown): 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | null {
  switch (status) {
    case 'sent': return 'SENT';
    case 'delivered': return 'DELIVERED';
    case 'read': return 'READ';
    case 'failed': return 'FAILED';
    default: return null;
  }
}

async function applyMessageStatus(db: Prisma.TransactionClient, eventId: string, rawStatus: unknown): Promise<void> {
  const statusEvent = record(rawStatus);
  const wamid = string(statusEvent?.id);
  const status = mapProviderStatus(statusEvent?.status);
  if (!statusEvent || !wamid || !status) return;
  const time = secondsToDate(statusEvent.timestamp) ?? new Date();
  const key = `status:${wamid}:${status}:${time.toISOString()}`;
  await db.webhookEventItem.create({ data: { eventId, itemKey: key, itemType: 'status' } });

  const message = await db.officialMessage.findUnique({ where: { wamid } });
  if (message && shouldAdvanceMessageStatus(message.status, status)) {
    const errors = list(statusEvent.errors).map(record).filter((item): item is JsonRecord => item !== null);
    const error = errors[0];
    await db.officialMessage.update({
      where: { id: message.id },
      data: {
        status,
        ...(status === 'SENT' ? { sentAt: time } : {}),
        ...(status === 'DELIVERED' ? { deliveredAt: time } : {}),
        ...(status === 'READ' ? { readAt: time } : {}),
        ...(status === 'FAILED' ? { errorCode: error ? String(error.code ?? '') : null, errorMessage: 'A Meta marcou a mensagem como falha.' } : {})
      }
    });
    if (status === 'SENT' || status === 'DELIVERED' || status === 'READ') {
      const conversation = await db.conversation.findUnique({ where: { id: message.conversationId }, select: { lastMessageAt: true } });
      if (!conversation?.lastMessageAt || conversation.lastMessageAt < time) {
        await db.conversation.update({ where: { id: message.conversationId }, data: { lastMessageAt: time } });
      }
    }
    const migration = await db.customerMigration.findUnique({ where: { messageId: message.id }, select: { id: true, customerId: true, status: true } });
    if (migration && (status === 'DELIVERED' || status === 'READ')) {
      await db.customerMigration.update({ where: { id: migration.id }, data: { status: 'SENT', completedAt: time, lastError: null } });
      await db.customer.update({ where: { id: migration.customerId }, data: { channel: 'OFFICIAL', migrationStatus: 'SENT', migratedAt: time } });
    } else if (migration && status === 'FAILED') {
      await db.customerMigration.update({ where: { id: migration.id }, data: { status: 'FAILED', completedAt: time, lastError: 'A Meta informou falha na entrega da apresentação.' } });
      await db.customer.update({ where: { id: migration.customerId }, data: { channel: 'MANUAL', migrationStatus: 'FAILED', migratedAt: null } });
    }
  }

  const dispatch = await db.billingDispatch.findUnique({ where: { wamid } });
  if (dispatch && shouldAdvanceMessageStatus(dispatch.status, status)) {
    await db.billingDispatch.update({
      where: { id: dispatch.id },
      data: {
        status,
        ...(status === 'SENT' ? { sentAt: time } : {}),
        ...(status === 'DELIVERED' ? { deliveredAt: time } : {}),
        ...(status === 'READ' ? { readAt: time } : {}),
        ...(status === 'FAILED' ? {
          lastErrorCode: String(record(list(statusEvent.errors)[0])?.code ?? ''),
          lastError: 'A Meta marcou o disparo como falha.'
        } : {})
      }
    });
  }
}

export async function processWebhookEvent(eventId: string, db: PrismaClient = prisma, alreadyClaimed = false): Promise<void> {
  const event = await db.webhookEvent.findUnique({ where: { id: eventId } });
  if (!event || event.status === 'PROCESSED') return;
  const account = event.accountId ? await db.whatsAppAccount.findUnique({ where: { id: event.accountId } }) : null;
  if (!account) throw new Error('Conta Meta do evento não encontrada.');
  if (!alreadyClaimed) {
    await db.webhookEvent.update({
      where: { id: eventId },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, leaseUntil: new Date(Date.now() + 60_000), nextAttemptAt: null, error: null }
    });
  }

  try {
    const payload = record(JSON.parse(event.payload));
    if (!payload || payload.object !== 'whatsapp_business_account') throw new Error('Formato de evento Meta inválido.');
    for (const rawEntry of list(payload.entry)) {
      const entry = record(rawEntry);
      if (!entry || entry.id !== account.wabaId) continue;
      for (const rawChange of list(entry.changes)) {
        const change = record(rawChange);
        const value = record(change?.value);
        const metadata = record(value?.metadata);
        if (!change || change.field !== 'messages' || metadata?.phone_number_id !== account.phoneNumberId) continue;

        for (const rawMessage of list(value?.messages)) {
          const message = record(rawMessage);
          const wamid = string(message?.id);
          if (!wamid) continue;
          try {
            await db.$transaction((tx) => createInboundMessage(tx, eventId, account.id, rawMessage, event.receivedAt));
          } catch (error) {
            if (!isNewUniqueConflict(error)) throw error;
          }
        }

        for (const rawStatus of list(value?.statuses)) {
          try {
            await db.$transaction((tx) => applyMessageStatus(tx, eventId, rawStatus));
          } catch (error) {
            if (!isNewUniqueConflict(error)) throw error;
          }
        }
      }
    }
    await db.webhookEvent.update({ where: { id: eventId }, data: { status: 'PROCESSED', processedAt: new Date(), leaseUntil: null, nextAttemptAt: null, error: null } });
  } catch (error) {
    const attempts = event.attempts + (alreadyClaimed ? 0 : 1);
    await db.webhookEvent.update({
      where: { id: eventId },
      data: {
        status: 'FAILED', leaseUntil: null,
        nextAttemptAt: attempts < 5 ? new Date(Date.now() + Math.min(attempts * 30_000, 5 * 60_000)) : null,
        error: error instanceof Error ? error.message.slice(0, 500) : 'Erro ao processar evento.'
      }
    });
    throw error;
  }
}

export async function processPendingWebhookEvents(maxEvents = 5, db: PrismaClient = prisma): Promise<number> {
  let processed = 0;
  while (processed < maxEvents) {
    const now = new Date();
    const candidate = await db.webhookEvent.findFirst({
      where: {
        attempts: { lt: 5 },
        OR: [
          { status: 'RECEIVED' },
          { status: 'FAILED', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
          { status: 'PROCESSING', leaseUntil: { lte: now } }
        ]
      },
      orderBy: { receivedAt: 'asc' },
      select: { id: true, status: true, leaseUntil: true, nextAttemptAt: true }
    });
    if (!candidate) break;
    const claimed = await db.webhookEvent.updateMany({
      where: {
        id: candidate.id,
        status: candidate.status,
        ...(candidate.status === 'PROCESSING' ? { leaseUntil: candidate.leaseUntil } : {}),
        ...(candidate.status === 'FAILED' ? { nextAttemptAt: candidate.nextAttemptAt } : {})
      },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, leaseUntil: new Date(Date.now() + 60_000), nextAttemptAt: null, error: null }
    });
    if (claimed.count === 0) continue;
    try {
      await processWebhookEvent(candidate.id, db, true);
    } catch {
      // Erro gravado no evento e reprocessado no próximo intervalo.
    }
    processed++;
  }
  return processed;
}

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const ALLOWED_MEDIA_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'video/mp4',
  'audio/aac', 'audio/amr', 'audio/mpeg', 'audio/ogg',
  'application/pdf', 'text/plain'
]);
const MEDIA_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'audio/aac': 'aac', 'audio/amr': 'amr',
  'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'application/pdf': 'pdf', 'text/plain': 'txt'
};

async function claimMediaJob(db: PrismaClient) {
  const now = new Date();
  return db.$transaction(async (tx) => {
    const ready = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "media_jobs"
      WHERE "attempts" < 3
        AND "status" IN ('QUEUED', 'FAILED', 'PROCESSING')
        AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ${now})
        AND ("leaseUntil" IS NULL OR "leaseUntil" <= ${now})
      ORDER BY "createdAt" ASC
      LIMIT 1 FOR UPDATE SKIP LOCKED
    `);
    if (!ready[0]) return null;
    return tx.mediaJob.update({
      where: { id: ready[0].id },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, leaseUntil: new Date(now.getTime() + 60_000), lastError: null }
    });
  });
}

export async function processNextMediaJob(db: PrismaClient = prisma, storageDirectory = config.mediaStorageDir): Promise<'saved' | 'failed' | 'none'> {
  const claimed = await claimMediaJob(db);
  if (!claimed) return 'none';
  let writtenPath: string | null = null;
  try {
    const job = await db.mediaJob.findUnique({
      where: { id: claimed.id },
      include: { message: true, account: true }
    });
    if (!job || !job.message.mediaId || !job.account.phoneNumberId) {
      throw new Error('Dados necessários para baixar a mídia não estão disponíveis.');
    }
    const secret = await readSecret(MetaSecretType.ACCESS_TOKEN, db);
    if (!secret || secret.account.id !== job.accountId) throw new Error('Token Meta não configurado para baixar a mídia.');
    const client = createMetaCloudClient(secret.value);
    const metadata = await client.getMediaDetails(job.message.mediaId);
    if (!ALLOWED_MEDIA_TYPES.has(metadata.mimeType)) throw new Error('Tipo de arquivo não permitido.');
    if (metadata.fileSize !== undefined && metadata.fileSize > MAX_MEDIA_BYTES) throw new Error('Arquivo excede o limite de 8 MiB.');
    const bytes = await client.downloadMedia(metadata.url, MAX_MEDIA_BYTES);
    if (bytes.byteLength > MAX_MEDIA_BYTES) throw new Error('Arquivo excede o limite de 8 MiB.');

    const root = path.resolve(storageDirectory);
    const fileName = `${randomUUID()}.${MEDIA_EXTENSIONS[metadata.mimeType]}`;
    const absolutePath = path.resolve(root, fileName);
    if (!absolutePath.startsWith(`${root}${path.sep}`)) throw new Error('Nome de arquivo inválido.');
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(absolutePath, bytes, { flag: 'wx', mode: 0o600 });
    writtenPath = absolutePath;

    await db.$transaction([
      db.officialMessage.update({
        where: { id: job.messageId },
        data: { mediaPath: fileName, mediaMimeType: metadata.mimeType, mediaSize: bytes.byteLength }
      }),
      db.mediaJob.update({
        where: { id: job.id },
        data: { status: 'SAVED', mediaPath: fileName, leaseUntil: null, nextAttemptAt: null, lastError: null }
      })
    ]);
    return 'saved';
  } catch (error) {
    if (writtenPath) await rm(writtenPath, { force: true }).catch(() => undefined);
    const failure = error instanceof MetaApiError ? error.userMessage : error instanceof Error ? error.message : 'Falha ao baixar a mídia.';
    const retryAt = claimed.attempts < 3 ? new Date(Date.now() + Math.min(claimed.attempts * 60_000, 5 * 60_000)) : null;
    await db.mediaJob.update({
      where: { id: claimed.id },
      data: { status: 'FAILED', leaseUntil: null, nextAttemptAt: retryAt, lastError: failure.slice(0, 500) }
    });
    return 'failed';
  }
}

export async function processPendingMediaJobs(maxJobs = 5, db: PrismaClient = prisma, storageDirectory = config.mediaStorageDir): Promise<number> {
  let processed = 0;
  while (processed < maxJobs) {
    const result = await processNextMediaJob(db, storageDirectory);
    if (result === 'none') break;
    processed++;
  }
  return processed;
}

export async function acceptSignedWebhook(rawBody: Uint8Array, signature: string | undefined, db: PrismaClient = prisma) {
  const configured = await readSecret(MetaSecretType.APP_SECRET, db);
  if (!configured || !verifyWebhookSignature(rawBody, signature, configured.value)) {
    return { ok: false as const, status: 401 as const };
  }

  let payload: JsonRecord;
  try {
    const parsed = record(JSON.parse(Buffer.from(rawBody).toString('utf8')));
    if (!parsed || parsed.object !== 'whatsapp_business_account' || !Array.isArray(parsed.entry)) {
      return { ok: false as const, status: 400 as const };
    }
    payload = parsed;
  } catch {
    return { ok: false as const, status: 400 as const };
  }

  const account = configured.account;
  const matches = list(payload.entry).some((rawEntry) => {
    const entry = record(rawEntry);
    return entry?.id === account.wabaId && list(entry.changes).some((rawChange) => {
      const value = record(record(rawChange)?.value);
      return record(value?.metadata)?.phone_number_id === account.phoneNumberId;
    });
  });
  if (!matches) return { ok: true as const, ignored: true as const };

  const payloadText = Buffer.from(rawBody).toString('utf8');
  const firstChange = record(list(record(list(payload.entry)[0])?.changes)[0]);
  const event = await db.webhookEvent.create({
    data: {
      accountId: account.id,
      payloadHash: createHash('sha256').update(rawBody).digest('hex'),
      eventType: string(firstChange?.field) || 'unknown',
      payload: payloadText
    }
  });
  return { ok: true as const, ignored: false as const, eventId: event.id };
}

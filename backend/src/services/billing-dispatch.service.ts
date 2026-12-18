import { randomUUID } from 'node:crypto';
import { DispatchType, MetaSecretType, Prisma, PrismaClient } from '@prisma/client';
import { config, prisma } from '../config/index.js';
import { formatDateToBr, normalizeDateToNoonUtc } from '../utils/date.util.js';
import { MetaApiError, createMetaCloudClient, type MetaCloudClient } from './meta/cloud-api.client.js';
import { decryptMetaSecret, type EncryptedSecretRecord } from './meta/encryption.service.js';

const SAO_PAULO = 'America/Sao_Paulo';
const SCHEDULER_LOCK_A = 1_871_983_412;
const SCHEDULER_LOCK_B = 1;
const DISPATCH_LEASE_MS = 120_000;
const MAX_ATTEMPTS = 3;

type BusinessDate = `${number}-${string}-${string}`;
type Stage = 'D_MINUS_1' | 'D_PLUS_1';
type JsonRecord = Record<string, unknown>;

function dateKey(year: number, month: number, day: number): BusinessDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as BusinessDate;
}

export function saoPauloDateKey(value: Date): BusinessDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return dateKey(part('year'), part('month'), part('day'));
}

export function saoPauloHour(value: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: SAO_PAULO, hour: '2-digit', hourCycle: 'h23'
  }).format(value));
}

export function isSchedulerWindow(value: Date): boolean {
  const hour = saoPauloHour(value);
  return hour >= 9 && hour <= 23;
}

export function businessDateKey(value: Date): BusinessDate {
  return dateKey(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

export function businessDateReference(value: Date | string): Date {
  return normalizeDateToNoonUtc(value);
}

export function shiftBusinessDate(key: BusinessDate, days: number): BusinessDate {
  const [year, month, day] = key.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days, 12));
  return dateKey(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

export function dispatchStageFor(dueDate: Date, today: BusinessDate): Stage | null {
  const dueKey = businessDateKey(dueDate);
  if (dueKey === shiftBusinessDate(today, 1)) return 'D_MINUS_1';
  if (dueKey === shiftBusinessDate(today, -1)) return 'D_PLUS_1';
  return null;
}

function dateRange(key: BusinessDate) {
  const [year, month, day] = key.split('-').map(Number);
  return {
    gte: new Date(Date.UTC(year, month - 1, day)),
    lt: new Date(Date.UTC(year, month - 1, day + 1))
  };
}

export function normalizeDispatchPhone(value: string): string | null {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  if (digits.startsWith('55') && (digits.length < 12 || digits.length > 13)) return null;
  return digits;
}

function record(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

export interface DispatchCandidate {
  customerId: string;
  dueDateReference: Date;
  type: 'D_MINUS_1' | 'D_PLUS_1';
  templateName: string;
  eligible: boolean;
  reason: string | null;
}

function getTemplate(templates: unknown, type: Stage): { name: string; language: string; approved: boolean; parameters: string[] } | null {
  const all = record(templates);
  const value = record(all?.[type === 'D_MINUS_1' ? 'lembrete_vencimento' : 'aviso_vencido']);
  if (!value || typeof value.name !== 'string' || typeof value.language !== 'string') return null;
  return {
    name: value.name,
    language: value.language,
    approved: value.approved === true,
    parameters: Array.isArray(value.parameters) ? value.parameters.filter((item): item is string => typeof item === 'string') : []
  };
}

function templateReason(templates: unknown, type: Stage): string | null {
  const template = getTemplate(templates, type);
  if (!template) return 'TEMPLATE_NOT_CONFIGURED';
  if (!template.approved) return 'TEMPLATE_NOT_APPROVED';
  if (template.language !== 'pt_BR') return 'TEMPLATE_LANGUAGE_INVALID';
  const required = type === 'D_MINUS_1'
    ? ['nome', 'valor', 'vencimento']
    : ['nome', 'valor', 'vencimento', 'pix', 'link_pagamento'];
  if (required.some((item) => !template.parameters.includes(item))) return 'TEMPLATE_PARAMETERS_INVALID';
  return null;
}

async function customerEligibility(
  db: PrismaClient,
  customer: { id: string; phone: string; normalizedPhone: string | null; status: string; channel: string; optInAt: Date | null; optOutAt: Date | null; amount: Prisma.Decimal | null; dueDate: Date },
  stage: Stage,
  today: BusinessDate,
  templates: unknown,
  phoneCounts: Map<string, number>
): Promise<string | null> {
  if (customer.status !== 'ACTIVE') return 'CUSTOMER_INACTIVE';
  if (customer.channel !== 'OFFICIAL') return 'CHANNEL_NOT_OFFICIAL';
  if (customer.optOutAt) return 'OPT_OUT';
  if (!customer.optInAt) return 'CONSENT_NOT_RECORDED';
  const phone = normalizeDispatchPhone(customer.phone);
  if (!phone) return 'PHONE_INVALID';
  if (customer.normalizedPhone && customer.normalizedPhone !== phone) return 'PHONE_NORMALIZATION_CONFLICT';
  if ((phoneCounts.get(phone) ?? 0) !== 1) return 'PHONE_NOT_UNIQUE';
  if (!customer.amount || customer.amount.lessThanOrEqualTo(0)) return 'AMOUNT_MISSING';
  if (dispatchStageFor(customer.dueDate, today) !== stage) return 'DUE_DATE_CHANGED';

  const cycleRange = dateRange(businessDateKey(customer.dueDate));
  const payment = await db.payment.findFirst({
    where: { customerId: customer.id, dueDateReference: cycleRange },
    select: { id: true }
  });
  if (payment) return 'CYCLE_ALREADY_PAID';
  const chosenTemplate = getTemplate(templates, stage);
  const templateError = templateReason(templates, stage);
  if (templateError) return templateError;
  if (stage === 'D_PLUS_1') {
    const settings = await db.setting.findMany({ where: { key: { in: ['PIX_KEY', 'PAYMENT_LINK'] } }, select: { key: true, value: true } });
    const values = new Map(settings.map((item) => [item.key, item.value.trim()]));
    if (!values.get('PIX_KEY') || !values.get('PAYMENT_LINK')) return 'PAYMENT_DETAILS_MISSING';
  }
  if (!chosenTemplate) return 'TEMPLATE_NOT_CONFIGURED';
  return null;
}

function isUniqueConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function runBillingScheduler(now = new Date(), db: PrismaClient = prisma): Promise<{ mode: string; runId: string | null; candidates: number; queued: number; skipped: boolean }> {
  if (!isSchedulerWindow(now)) return { mode: 'OUT_OF_WINDOW', runId: null, candidates: 0, queued: 0, skipped: true };
  const today = saoPauloDateKey(now);
  return db.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<Array<{ locked: boolean }>>(Prisma.sql`SELECT pg_try_advisory_xact_lock(${SCHEDULER_LOCK_A}::integer, ${SCHEDULER_LOCK_B}::integer) AS locked`);
    if (!lock[0]?.locked) return { mode: 'LOCKED', runId: null, candidates: 0, queued: 0, skipped: true };

    const account = await tx.whatsAppAccount.findUnique({ where: { scope: 'ONE' } });
    const meta = account ? await tx.metaConfig.findUnique({ where: { accountId: account.id } }) : null;
    const mode = meta?.mode ?? 'SIMULATION';
    if (mode === 'OFF' || !account) return { mode, runId: null, candidates: 0, queued: 0, skipped: true };

    const [tomorrow, yesterday] = [shiftBusinessDate(today, 1), shiftBusinessDate(today, -1)];
    const ranges = [dateRange(yesterday), dateRange(tomorrow)];
    const customers = await tx.customer.findMany({
      where: { dueDate: { gte: ranges[0].gte, lt: ranges[1].lt } },
      select: { id: true, phone: true, normalizedPhone: true, status: true, channel: true, optInAt: true, optOutAt: true, amount: true, dueDate: true }
    });
    const allPhones = await tx.customer.findMany({ select: { phone: true, normalizedPhone: true } });
    const phoneCounts = new Map<string, number>();
    for (const item of allPhones) {
      const phone = normalizeDispatchPhone(item.phone);
      if (phone) phoneCounts.set(phone, (phoneCounts.get(phone) ?? 0) + 1);
    }

    const runId = randomUUID();
    const simulations: Prisma.BillingSimulationCreateManyInput[] = [];
    const dispatches: Prisma.BillingDispatchCreateManyInput[] = [];
    let candidateCount = 0;
    for (const customer of customers) {
      const stage = dispatchStageFor(customer.dueDate, today);
      if (!stage) continue;
      candidateCount++;
      const type = stage === 'D_MINUS_1' ? DispatchType.D_MINUS_1 : DispatchType.D_PLUS_1;
      let reason = await customerEligibility(tx as unknown as PrismaClient, customer, stage, today, meta?.templates, phoneCounts);
      if (mode === 'ACTIVE') {
        if (!config.metaBillingEligible) reason ??= 'META_POLICY_NOT_CONFIRMED';
        if (!account.active) reason ??= 'OFFICIAL_ACCOUNT_NOT_ACTIVE';
        if (!meta || !meta.testedAt || meta.testedVersion !== meta.version || meta.testedTransport !== 'live') reason ??= 'LIVE_CONNECTION_TEST_REQUIRED';
        if (!config.metaConfigKey) reason ??= 'SERVER_ENCRYPTION_KEY_MISSING';
      }
      simulations.push({ runId, customerId: customer.id, dueDateReference: businessDateReference(customer.dueDate), type, eligible: reason === null, reason });
      if (mode === 'ACTIVE' && reason === null && account.phoneNumberId) {
        dispatches.push({
          customerId: customer.id, accountId: account.id, dueDateReference: businessDateReference(customer.dueDate),
          type, status: 'QUEUED', templateName: getTemplate(meta?.templates, stage)!.name, nextAttemptAt: now
        });
      }
    }

    if (mode === 'SIMULATION') {
      if (simulations.length) await tx.billingSimulation.createMany({ data: simulations });
      return { mode, runId, candidates: candidateCount, queued: 0, skipped: false };
    }
    if (mode !== 'ACTIVE') return { mode, runId: null, candidates: candidateCount, queued: 0, skipped: true };
    if (simulations.length) await tx.billingSimulation.createMany({ data: simulations });
    const inserted = dispatches.length ? await tx.billingDispatch.createMany({ data: dispatches, skipDuplicates: true }) : { count: 0 };
    return { mode, runId, candidates: candidateCount, queued: inserted.count, skipped: false };
  }, { timeout: 20_000 });
}

async function claimNextDispatch(db: PrismaClient, now: Date) {
  return db.$transaction(async (tx) => {
    const expired = await tx.billingDispatch.findMany({
      where: { status: 'SENDING', leaseUntil: { lte: now } }, select: { id: true, message: { select: { id: true } } }, take: 20
    });
    for (const dispatch of expired) {
      await tx.billingDispatch.update({ where: { id: dispatch.id }, data: { status: 'UNKNOWN', leaseUntil: null, lastErrorCode: 'AMBIGUOUS_LEASE_EXPIRED', lastError: 'A tentativa foi interrompida após iniciar. Confira o retorno da Meta antes de qualquer reenvio.' } });
      if (dispatch.message) await tx.officialMessage.update({ where: { id: dispatch.message.id }, data: { status: 'UNKNOWN', errorCode: 'AMBIGUOUS_LEASE_EXPIRED' } });
    }
    const ready = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "billing_dispatches"
      WHERE "status" = 'QUEUED' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ${now})
      ORDER BY "createdAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED
    `);
    if (!ready[0]) return null;
    const attemptId = randomUUID();
    return tx.billingDispatch.update({
      where: { id: ready[0].id },
      data: { status: 'SENDING', attempts: { increment: 1 }, attemptId, leaseUntil: new Date(now.getTime() + DISPATCH_LEASE_MS), lastError: null, lastErrorCode: null }
    });
  });
}

async function cancelDispatch(db: PrismaClient, dispatchId: string, attemptId: string, reason: string, status: 'CANCELLED_PAID' | 'CANCELLED_OPTOUT' | 'FAILED') {
  const dispatch = await db.billingDispatch.findUnique({ where: { id: dispatchId }, select: { message: { select: { id: true } } } });
  const updated = await db.billingDispatch.updateMany({
    where: { id: dispatchId, attemptId, status: 'SENDING' },
    data: { status, leaseUntil: null, lastErrorCode: reason, lastError: reason }
  });
  if (updated.count && dispatch?.message) {
    await db.officialMessage.update({ where: { id: dispatch.message.id }, data: { status: 'FAILED', errorCode: reason, errorMessage: 'O envio foi bloqueado após nova validação.' } });
  }
}

async function buildParameters(db: PrismaClient, dispatch: { type: DispatchType; customer: { name: string; amount: Prisma.Decimal | null; dueDate: Date } }) {
  const name = dispatch.customer.name.trim().split(/\s+/)[0] || dispatch.customer.name.trim();
  const amount = dispatch.customer.amount?.toFixed(2).replace('.', ',') ?? '';
  const dueDate = formatDateToBr(dispatch.customer.dueDate);
  if (dispatch.type === 'D_MINUS_1') return [name, amount, dueDate];
  const settings = await db.setting.findMany({ where: { key: { in: ['PIX_KEY', 'PAYMENT_LINK'] } }, select: { key: true, value: true } });
  const values = new Map(settings.map((item) => [item.key, item.value.trim()]));
  return [name, amount, dueDate, values.get('PIX_KEY') || '', values.get('PAYMENT_LINK') || ''];
}

export async function processNextBillingDispatch(db: PrismaClient = prisma, now = new Date(), clientFactory: (token: string) => MetaCloudClient = (token) => createMetaCloudClient(token)): Promise<'sent' | 'retry' | 'failed' | 'unknown' | 'cancelled' | 'none'> {
  if (!config.metaBillingEligible) return 'none';
  if (!isSchedulerWindow(now)) return 'none';
  const mode = await db.metaConfig.findFirst({ where: { account: { scope: 'ONE' } }, select: { mode: true } });
  if (mode?.mode !== 'ACTIVE') return 'none';
  const claimed = await claimNextDispatch(db, now);
  if (!claimed) return 'none';
  const attemptId = claimed.attemptId;
  if (!attemptId) return 'failed';

  const dispatch = await db.billingDispatch.findUnique({
    where: { id: claimed.id },
    include: { customer: true, account: { include: { metaConfig: true, secrets: true } }, message: true }
  });
  if (!dispatch) return 'failed';

  const currentKey = saoPauloDateKey(now);
  const expectedStage = dispatch.type === DispatchType.D_MINUS_1 ? 'D_MINUS_1' : dispatch.type === DispatchType.D_PLUS_1 ? 'D_PLUS_1' : null;
  const messageType = expectedStage === 'D_MINUS_1' ? DispatchType.D_MINUS_1 : DispatchType.D_PLUS_1;
  if (!expectedStage || dispatch.type !== messageType || !isSchedulerWindow(now)) {
    await cancelDispatch(db, dispatch.id, attemptId, 'OUTSIDE_BILLING_WINDOW', 'FAILED');
    return 'cancelled';
  }
  const allPhones = await db.customer.findMany({ select: { phone: true } });
  const counts = new Map<string, number>();
  for (const item of allPhones) {
    const phone = normalizeDispatchPhone(item.phone);
    if (phone) counts.set(phone, (counts.get(phone) ?? 0) + 1);
  }
  const meta = dispatch.account.metaConfig;
  const eligibility = await customerEligibility(db, dispatch.customer, expectedStage, currentKey, meta?.templates, counts);
  if (eligibility) {
    const cancelStatus = eligibility === 'OPT_OUT' ? 'CANCELLED_OPTOUT' : eligibility === 'CYCLE_ALREADY_PAID' ? 'CANCELLED_PAID' : 'FAILED';
    await cancelDispatch(db, dispatch.id, attemptId, eligibility, cancelStatus);
    return cancelStatus === 'FAILED' ? 'failed' : 'cancelled';
  }
  if (!dispatch.account.active || !dispatch.account.phoneNumberId || !meta || meta.mode !== 'ACTIVE' || meta.testedVersion !== meta.version || meta.testedTransport !== 'live' || !meta.testedAt || !config.metaConfigKey) {
    await cancelDispatch(db, dispatch.id, attemptId, 'INTEGRATION_NOT_READY', 'FAILED');
    return 'failed';
  }
  const template = getTemplate(meta.templates, expectedStage);
  if (!template || template.name !== dispatch.templateName || templateReason(meta.templates, expectedStage)) {
    await cancelDispatch(db, dispatch.id, attemptId, 'TEMPLATE_NOT_APPROVED', 'FAILED');
    return 'failed';
  }
  const tokenRecord = dispatch.account.secrets.find((secret) => secret.type === MetaSecretType.ACCESS_TOKEN);
  if (!tokenRecord) {
    await cancelDispatch(db, dispatch.id, attemptId, 'ACCESS_TOKEN_MISSING', 'FAILED');
    return 'failed';
  }
  const phone = normalizeDispatchPhone(dispatch.customer.phone);
  if (!phone) {
    await cancelDispatch(db, dispatch.id, attemptId, 'PHONE_INVALID', 'FAILED');
    return 'failed';
  }
  const params = await buildParameters(db, dispatch);
  if (params.some((item) => !item)) {
    await cancelDispatch(db, dispatch.id, attemptId, 'TEMPLATE_PARAMETER_MISSING', 'FAILED');
    return 'failed';
  }

  const conversation = await db.conversation.upsert({
    where: { accountId_peerWaId: { accountId: dispatch.accountId, peerWaId: phone } },
    update: { customerId: dispatch.customerId, phone },
    create: { accountId: dispatch.accountId, customerId: dispatch.customerId, peerWaId: phone, phone }
  });
  const message = dispatch.message ?? await db.officialMessage.create({
    data: {
      accountId: dispatch.accountId, conversationId: conversation.id, direction: 'OUTBOUND', kind: 'TEMPLATE', status: 'SENDING',
      templateName: template.name, dispatchId: dispatch.id, clientRequestId: `dispatch:${dispatch.id}:${attemptId}`
    }
  });
  if (dispatch.message) {
    await db.officialMessage.update({
      where: { id: message.id },
      data: { status: 'SENDING', clientRequestId: `dispatch:${dispatch.id}:${attemptId}`, errorCode: null, errorMessage: null }
    });
  }
  try {
    const accessToken = decryptMetaSecret(tokenRecord as EncryptedSecretRecord);
    const client = clientFactory(accessToken);
    const result = await client.sendTemplate(dispatch.account.phoneNumberId, phone, template.name, template.language, [
      { type: 'body', parameters: params.map((text) => ({ type: 'text' as const, text })) }
    ]);
    await db.$transaction([
      db.officialMessage.update({ where: { id: message.id }, data: { wamid: result.messageId, status: 'SENT', sentAt: now } }),
      db.billingDispatch.updateMany({
        where: { id: dispatch.id, attemptId, status: 'SENDING' },
        data: { wamid: result.messageId, status: 'SENT', sentAt: now, leaseUntil: null }
      }),
      db.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } })
    ]);
    return 'sent';
  } catch (error) {
    if (error instanceof MetaApiError && error.ambiguous) {
      await db.$transaction([
        db.officialMessage.update({ where: { id: message.id }, data: { status: 'UNKNOWN', errorCode: 'AMBIGUOUS_DELIVERY', errorMessage: error.userMessage } }),
        db.billingDispatch.updateMany({
          where: { id: dispatch.id, attemptId, status: 'SENDING' },
          data: { status: 'UNKNOWN', leaseUntil: null, lastErrorCode: 'AMBIGUOUS_DELIVERY', lastError: error.userMessage }
        })
      ]);
      return 'unknown';
    }
    if (error instanceof MetaApiError && error.safeToRetry && claimed.attempts < MAX_ATTEMPTS) {
      const wait = Math.max(error.retryAfterSeconds ?? 0, claimed.attempts * 60);
      await db.$transaction([
        db.officialMessage.update({ where: { id: message.id }, data: { status: 'QUEUED', errorCode: String(error.code ?? ''), errorMessage: error.userMessage } }),
        db.billingDispatch.updateMany({
          where: { id: dispatch.id, attemptId, status: 'SENDING' },
          data: { status: 'QUEUED', nextAttemptAt: new Date(now.getTime() + wait * 1000), leaseUntil: null, lastErrorCode: String(error.code ?? ''), lastError: error.userMessage }
        })
      ]);
      return 'retry';
    }
    const messageText = error instanceof MetaApiError ? error.userMessage : 'Não foi possível enviar a cobrança.';
    await db.$transaction([
      db.officialMessage.update({ where: { id: message.id }, data: { status: 'FAILED', errorCode: error instanceof MetaApiError ? String(error.code ?? '') : 'INTERNAL_ERROR', errorMessage: messageText } }),
      db.billingDispatch.updateMany({
        where: { id: dispatch.id, attemptId, status: 'SENDING' },
        data: { status: 'FAILED', leaseUntil: null, lastErrorCode: error instanceof MetaApiError ? String(error.code ?? '') : 'INTERNAL_ERROR', lastError: messageText }
      })
    ]);
    return 'failed';
  }
}

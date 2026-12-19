import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { prisma } from '../config/index.js';
import { config } from '../config/index.js';

type FcmPayload = { token: string; title: string; body: string; data: Record<string, string>; validateOnly?: boolean };
type FcmResult = { ok: true } | { ok: false; code: string; transient: boolean; unregistered?: boolean };
type FcmSender = (payload: FcmPayload) => Promise<FcmResult>;

let accessTokenCache: { token: string; expiresAt: number } | null = null;
let senderOverride: FcmSender | null = null;

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

async function getGoogleAccessToken(): Promise<string> {
  if (accessTokenCache && accessTokenCache.expiresAt > Date.now() + 60_000) return accessTokenCache.token;
  if (!config.googleCredentialsFile) throw new Error('FCM_NOT_CONFIGURED');
  let account: { client_email?: string; private_key?: string; token_uri?: string };
  try {
    account = JSON.parse(await readFile(config.googleCredentialsFile, 'utf8')) as typeof account;
  } catch {
    throw new Error('FCM_CREDENTIALS_UNAVAILABLE');
  }
  if (!account.client_email || !account.private_key) throw new Error('FCM_CREDENTIALS_INVALID');

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: account.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const assertion = `${unsigned}.${signer.sign(account.private_key).toString('base64url')}`;
  const response = await fetch(account.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('FCM_OAUTH_FAILED');
  const data = await response.json() as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error('FCM_OAUTH_INVALID');
  accessTokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return data.access_token;
}

async function sendFcm(payload: FcmPayload): Promise<FcmResult> {
  if (senderOverride) return senderOverride(payload);
  if (!config.fcmProjectId) return { ok: false, code: 'FCM_NOT_CONFIGURED', transient: false };
  let token: string;
  try { token = await getGoogleAccessToken(); }
  catch (error) {
    const code = error instanceof Error ? error.message : 'FCM_CREDENTIALS_UNAVAILABLE';
    return { ok: false, code, transient: code === 'FCM_OAUTH_FAILED' };
  }
  let response: Response;
  try {
    response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.fcmProjectId)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        validate_only: payload.validateOnly === true,
        message: {
          token: payload.token,
          notification: { title: payload.title, body: payload.body },
          data: payload.data,
          android: { priority: 'HIGH', notification: { channel_id: 'whatsapp_replies', sound: 'default' } }
        }
      }),
      signal: AbortSignal.timeout(15_000)
    });
  } catch {
    return { ok: false, code: 'FCM_NETWORK_ERROR', transient: true };
  }
  if (response.ok) return { ok: true };
  let status = '';
  try {
    const data = await response.json() as { error?: { status?: string; details?: Array<{ errorCode?: string }> } };
    status = `${data.error?.status || ''} ${data.error?.details?.map((detail) => detail.errorCode || '').join(' ')}`;
  } catch { /* response details are intentionally discarded */ }
  if (/UNREGISTERED|NOT_FOUND/.test(status)) return { ok: false, code: 'FCM_UNREGISTERED', transient: false, unregistered: true };
  if (response.status === 401 || response.status === 403) return { ok: false, code: 'FCM_AUTH_REJECTED', transient: false };
  if (response.status === 429 || response.status >= 500) return { ok: false, code: 'FCM_TEMPORARY_FAILURE', transient: true };
  return { ok: false, code: 'FCM_REJECTED', transient: false };
}

export async function getPushStatus(userId: string) {
  const [activeDevices, credentialsPresent] = await Promise.all([
    prisma.device.count({ where: { userId, disabledAt: null } }),
    Promise.resolve(Boolean(config.googleCredentialsFile && existsSync(config.googleCredentialsFile)))
  ]);
  return { configured: Boolean(config.fcmProjectId && credentialsPresent), activeDevices, credentialsPresent };
}

export async function validateFcmConfiguration() {
  if (!senderOverride && (!config.fcmProjectId || !config.googleCredentialsFile || !existsSync(config.googleCredentialsFile))) {
    return { configured: false, authenticationAccepted: false, validateOnly: true, status: 'FCM_NOT_CONFIGURED' };
  }
  const result = await sendFcm({ token: 'fcm-validation-only-never-delivered', title: 'Validação', body: 'Validação sem entrega.', data: { type: 'VALIDATION_ONLY' }, validateOnly: true });
  if (result.ok) return { configured: true, authenticationAccepted: true, validateOnly: true, status: 'VALIDATED' };
  return {
    configured: true,
    authenticationAccepted: result.code !== 'FCM_AUTH_REJECTED' && result.code !== 'FCM_NOT_CONFIGURED' && result.code !== 'FCM_CREDENTIALS_UNAVAILABLE' && result.code !== 'FCM_CREDENTIALS_INVALID' && result.code !== 'FCM_OAUTH_FAILED' && result.code !== 'FCM_OAUTH_INVALID',
    validateOnly: true,
    status: result.code
  };
}

export function setFcmSenderForTests(sender: FcmSender | null): void {
  senderOverride = sender;
}

export class PushServiceError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

export async function registerDevice(userId: string, token: string, platform: 'ANDROID' | 'IOS' | 'WEB') {
  const existing = await prisma.device.findUnique({ where: { token }, select: { id: true, userId: true } });
  if (existing && existing.userId !== userId) {
    throw new PushServiceError(409, 'DEVICE_OWNED_BY_ANOTHER_USER', 'Este dispositivo já está vinculado a outra conta. Saia da conta anterior para registrá-lo.');
  }
  const device = await prisma.device.upsert({
    where: { token },
    create: { userId, token, platform, lastUsedAt: new Date() },
    update: { platform, lastUsedAt: new Date(), disabledAt: null },
    select: { id: true, platform: true, lastUsedAt: true, createdAt: true }
  });
  return device;
}

export async function listDevices(userId: string) {
  const rows = await prisma.device.findMany({ where: { userId }, orderBy: { lastUsedAt: 'desc' }, select: { id: true, platform: true, token: true, lastUsedAt: true, disabledAt: true, createdAt: true } });
  return rows.map(({ token, ...device }) => ({ ...device, tokenMasked: `…${token.slice(-6)}` }));
}

export async function removeDevice(userId: string, id: string): Promise<void> {
  const result = await prisma.device.deleteMany({ where: { id, userId } });
  if (!result.count) throw new PushServiceError(404, 'DEVICE_NOT_FOUND', 'Dispositivo não encontrado.');
}

export async function sendTestPush(userId: string, id: string) {
  const device = await prisma.device.findFirst({ where: { id, userId, disabledAt: null } });
  if (!device) throw new PushServiceError(404, 'DEVICE_NOT_FOUND', 'Dispositivo ativo não encontrado.');
  if (!senderOverride && (!config.fcmProjectId || !config.googleCredentialsFile || !existsSync(config.googleCredentialsFile))) {
    throw new PushServiceError(503, 'FCM_NOT_CONFIGURED', 'Notificações ainda não estão configuradas no servidor.');
  }
  const result = await sendFcm({ token: device.token, title: 'Cobrança WhatsApp', body: 'Teste de notificações recebido.', data: { type: 'TEST' } });
  if (!result.ok) {
    if (result.unregistered) await prisma.device.update({ where: { id: device.id }, data: { disabledAt: new Date() } });
    throw new PushServiceError(result.transient ? 502 : 400, result.code, 'Não foi possível enviar o teste de notificação. Confira a configuração do Firebase.');
  }
  await prisma.device.update({ where: { id: device.id }, data: { lastUsedAt: new Date() } });
  return { sent: true };
}

const MAX_ATTEMPTS = 6;

async function claimNextPushJob() {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM push_jobs
      WHERE status = 'QUEUED'
        AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW())
        AND ("leaseUntil" IS NULL OR "leaseUntil" <= NOW())
      ORDER BY "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `;
    if (!rows[0]) return null;
    const id = rows[0].id;
    await tx.pushJob.update({ where: { id }, data: { leaseUntil: new Date(Date.now() + 60_000), attempts: { increment: 1 } } });
    return tx.pushJob.findUnique({
      where: { id },
      include: { device: true, message: { select: { id: true, conversationId: true, direction: true } } }
    });
  });
}

export async function processNextPushJob(): Promise<boolean> {
  if (!senderOverride && (!config.fcmProjectId || !config.googleCredentialsFile || !existsSync(config.googleCredentialsFile))) return false;
  const job = await claimNextPushJob();
  if (!job) return false;
  if (job.device.disabledAt || job.message.direction !== 'INBOUND') {
    await prisma.pushJob.update({ where: { id: job.id }, data: { status: 'FAILED', leaseUntil: null, lastError: 'DEVICE_DISABLED_OR_NOT_INBOUND' } });
    return true;
  }
  const result = await sendFcm({
    token: job.device.token,
    title: 'Nova resposta no WhatsApp',
    body: 'Abra o app para consultar e responder.',
    data: { type: 'INBOUND_MESSAGE', conversationId: job.message.conversationId, messageId: job.message.id }
  });
  if (result.ok) {
    await prisma.pushJob.update({ where: { id: job.id }, data: { status: 'SENT', sentAt: new Date(), leaseUntil: null, lastError: null } });
  } else if (result.unregistered) {
    await prisma.$transaction([
      prisma.device.update({ where: { id: job.deviceId }, data: { disabledAt: new Date() } }),
      prisma.pushJob.update({ where: { id: job.id }, data: { status: 'FAILED', leaseUntil: null, lastError: result.code } })
    ]);
  } else if (result.transient && job.attempts < MAX_ATTEMPTS) {
    const delayMs = Math.min(15 * 60_000, 5_000 * 2 ** (job.attempts - 1));
    await prisma.pushJob.update({ where: { id: job.id }, data: { leaseUntil: null, nextAttemptAt: new Date(Date.now() + delayMs), lastError: result.code } });
  } else {
    await prisma.pushJob.update({ where: { id: job.id }, data: { status: 'FAILED', leaseUntil: null, lastError: result.code } });
  }
  return true;
}

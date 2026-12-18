import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { MetaSecretType } from '@prisma/client';
import { prisma } from '../src/config/index.js';
import { encryptMetaSecret } from '../src/services/meta/encryption.service.js';
import { processNextPushJob, setFcmSenderForTests } from '../src/services/push.service.js';
import {
  acceptSignedWebhook,
  processWebhookEvent,
  processPendingWebhookEvents,
  shouldAdvanceMessageStatus,
  timingSafeStringEqual,
  verifyWebhookChallenge,
  verifyWebhookSignature,
  processPendingMediaJobs,
  webhookItemKey
} from '../src/services/meta/webhook.service.js';

test('validates HMAC over the original bytes and rejects malformed signatures', () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const signature = `sha256=${createHmac('sha256', 'app-secret-test').update(body).digest('hex')}`;
  assert.equal(verifyWebhookSignature(body, signature, 'app-secret-test'), true);
  assert.equal(verifyWebhookSignature(body, signature, 'wrong-secret'), false);
  assert.equal(verifyWebhookSignature(body, undefined, 'app-secret-test'), false);
  assert.equal(verifyWebhookSignature(body, 'sha256=xyz', 'app-secret-test'), false);
  assert.equal(timingSafeStringEqual('same', 'same'), true);
  assert.equal(timingSafeStringEqual('short', 'longer'), false);
});

test('message keys and statuses remain idempotent and monotonic', () => {
  assert.equal(webhookItemKey('wamid.test'), 'message:wamid.test');
  assert.equal(shouldAdvanceMessageStatus('QUEUED', 'SENT'), true);
  assert.equal(shouldAdvanceMessageStatus('SENT', 'DELIVERED'), true);
  assert.equal(shouldAdvanceMessageStatus('READ', 'SENT'), false);
  assert.equal(shouldAdvanceMessageStatus('FAILED', 'DELIVERED'), false);
  assert.equal(shouldAdvanceMessageStatus('QUEUED', 'UNKNOWN'), false);
});

test('verifica challenge usando somente o token guardado e mantém o valor fora do retorno', async (t) => {
  if (process.env.RUN_WEBHOOK_INTEGRATION !== 'true') {
    t.skip('Defina RUN_WEBHOOK_INTEGRATION=true e use o banco descartável webhook_test.');
    return;
  }

  const account = await prisma.whatsAppAccount.upsert({
    where: { scope: 'ONE' },
    update: { phoneNumberId: 'test-phone-id', wabaId: 'test-waba-id' },
    create: { scope: 'ONE', phoneNumberId: 'test-phone-id', wabaId: 'test-waba-id', alias: 'Fixture', active: false }
  });
  const appSecret = 'app-secret-only-for-test';
  const verifyToken = 'verify-token-only-for-test';
  const accessToken = 'access-token-only-for-test';
  await prisma.metaSecret.createMany({
    data: [
      { accountId: account.id, type: MetaSecretType.ACCESS_TOKEN, ...encryptMetaSecret(accessToken, account.id, MetaSecretType.ACCESS_TOKEN) },
      { accountId: account.id, type: MetaSecretType.APP_SECRET, ...encryptMetaSecret(appSecret, account.id, MetaSecretType.APP_SECRET) },
      { accountId: account.id, type: MetaSecretType.VERIFY_TOKEN, ...encryptMetaSecret(verifyToken, account.id, MetaSecretType.VERIFY_TOKEN) }
    ], skipDuplicates: true
  });

  t.after(async () => {
    setFcmSenderForTests(null);
    await prisma.pushJob.deleteMany({ where: { device: { token: 'fcm-test-webhook-token' } } });
    await prisma.officialMessage.deleteMany({ where: { conversation: { accountId: account.id } } });
    await prisma.webhookEvent.deleteMany({ where: { accountId: account.id } });
    await prisma.conversation.deleteMany({ where: { accountId: account.id } });
    await prisma.device.deleteMany({ where: { token: 'fcm-test-webhook-token' } });
    await prisma.metaConfig.deleteMany({ where: { accountId: account.id } });
    await prisma.metaSecret.deleteMany({ where: { accountId: account.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    await prisma.user.deleteMany({ where: { email: 'webhook-test@example.invalid' } });
    await prisma.$disconnect();
  });

  const user = await prisma.user.create({
    data: { email: 'webhook-test@example.invalid', password: 'test-only', name: 'Fixture', role: 'ADMIN' }
  });
  await prisma.device.create({ data: { userId: user.id, token: 'fcm-test-webhook-token', platform: 'ANDROID' } });

  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(async () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/webhooks/whatsapp`;
  const challengeResponse = await fetch(`${baseUrl}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verifyToken)}&hub.challenge=challenge-value`);
  assert.equal(challengeResponse.status, 200);
  assert.equal(await challengeResponse.text(), 'challenge-value');
  const rejectedChallenge = await fetch(`${baseUrl}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=private-challenge`);
  assert.equal(rejectedChallenge.status, 403);
  assert.equal(await rejectedChallenge.text(), 'Verificação do webhook recusada.');
  const invalidPost = await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) },
    body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] })
  });
  assert.equal(invalidPost.status, 401);

  const challenge = await verifyWebhookChallenge('subscribe', verifyToken, 'challenge-value');
  assert.equal(challenge, 'challenge-value');
  assert.equal(await verifyWebhookChallenge('subscribe', 'wrong-token', 'challenge-value'), null);

  const timestamp = String(Math.floor(Date.now() / 1000));
  const inboundPayload = {
    object: 'whatsapp_business_account',
    entry: [{ id: 'test-waba-id', changes: [{ field: 'messages', value: {
      messaging_product: 'whatsapp',
      metadata: { display_phone_number: '+55 11 90000-0000', phone_number_id: 'test-phone-id' },
      messages: [{ from: '5511999990000', id: 'wamid.inbound-test', timestamp, type: 'text', text: { body: 'Olá' } }]
    } }] }]
  };
  const rawInbound = Buffer.from(JSON.stringify(inboundPayload));
  const validSignature = `sha256=${createHmac('sha256', appSecret).update(rawInbound).digest('hex')}`;
  const invalid = await acceptSignedWebhook(rawInbound, 'sha256=' + '0'.repeat(64));
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 401);
  const validPost = await fetch(baseUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': validSignature }, body: rawInbound
  });
  assert.equal(validPost.status, 200);
  assert.deepEqual(await validPost.json(), { received: true, ignored: false });
  const firstStored = await prisma.webhookEvent.findFirst({ where: { accountId: account.id }, orderBy: { receivedAt: 'desc' } });
  assert.equal(firstStored?.status, 'RECEIVED');
  const duplicate = await acceptSignedWebhook(rawInbound, validSignature);
  assert.equal(duplicate.ok, true);
  assert.equal(await processPendingWebhookEvents(5), 2);

  const conversation = await prisma.conversation.findUniqueOrThrow({ where: { accountId_peerWaId: { accountId: account.id, peerWaId: '5511999990000' } } });
  assert.equal(conversation.unreadCount, 1);
  assert.equal(conversation.pendingReply, true);
  const inboundMessages = await prisma.officialMessage.findMany({ where: { conversationId: conversation.id, direction: 'INBOUND' } });
  assert.equal(inboundMessages.length, 1);
  assert.equal(inboundMessages[0].body, 'Olá');
  assert.equal(await prisma.pushJob.count({ where: { messageId: inboundMessages[0].id } }), 1);
  setFcmSenderForTests(async (payload) => {
    assert.equal(payload.title, 'Nova resposta no WhatsApp');
    assert.equal(payload.body, 'Abra o app para consultar e responder.');
    assert.deepEqual(Object.keys(payload.data).sort(), ['conversationId', 'messageId', 'type']);
    assert.doesNotMatch(JSON.stringify(payload), /5511999990000|Olá/);
    return { ok: true };
  });
  assert.equal(await processNextPushJob(), true);
  const pushJob = await prisma.pushJob.findFirstOrThrow({ where: { messageId: inboundMessages[0].id } });
  assert.equal(pushJob.status, 'SENT');

  const outbound = await prisma.officialMessage.create({
    data: {
      accountId: account.id, conversationId: conversation.id,
      direction: 'OUTBOUND', kind: 'TEXT', status: 'QUEUED', body: 'Resposta humana',
      clientRequestId: 'test-manual-reply', wamid: 'wamid.outbound-test'
    }
  });
  const statusPayload = (status: string) => Buffer.from(JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: 'test-waba-id', changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: 'test-phone-id' },
      statuses: [{ id: 'wamid.outbound-test', status, timestamp }]
    } }] }]
  }));
  for (const status of ['read', 'delivered', 'sent']) {
    const raw = statusPayload(status);
    const signature = `sha256=${createHmac('sha256', appSecret).update(raw).digest('hex')}`;
    await acceptSignedWebhook(raw, signature);
  }
  await processPendingWebhookEvents(5);
  const finalOutbound = await prisma.officialMessage.findUniqueOrThrow({ where: { id: outbound.id } });
  assert.equal(finalOutbound.status, 'READ');
  assert.equal(await prisma.officialMessage.count({ where: { conversationId: conversation.id, direction: 'OUTBOUND' } }), 1);

  const mediaDirectory = await mkdtemp(path.join(os.tmpdir(), 'cobranca-media-test-'));
  t.after(async () => rm(mediaDirectory, { recursive: true, force: true }));
  const mediaPayload = {
    object: 'whatsapp_business_account',
    entry: [{ id: 'test-waba-id', changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: 'test-phone-id' },
      messages: [{ from: '5511999990000', id: 'wamid.image-test', timestamp, type: 'image', image: { id: 'meta-media-test-id', mime_type: 'image/jpeg' } }]
    } }] }]
  };
  const rawMedia = Buffer.from(JSON.stringify(mediaPayload));
  const mediaSignature = `sha256=${createHmac('sha256', appSecret).update(rawMedia).digest('hex')}`;
  const mediaEvent = await acceptSignedWebhook(rawMedia, mediaSignature);
  assert.equal(mediaEvent.ok, true);
  if (mediaEvent.ok && !mediaEvent.ignored) await processWebhookEvent(mediaEvent.eventId);
  assert.equal(await processPendingMediaJobs(1, prisma, mediaDirectory), 1);
  const savedMedia = await prisma.officialMessage.findUniqueOrThrow({ where: { wamid: 'wamid.image-test' } });
  assert.ok(savedMedia.mediaPath);
  assert.equal(savedMedia.mediaMimeType, 'image/jpeg');
  assert.equal(savedMedia.mediaSize, 3);
  assert.equal((await readFile(path.join(mediaDirectory, savedMedia.mediaPath!))).byteLength, 3);
});

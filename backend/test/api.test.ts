import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Prisma } from '@prisma/client';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/index.js';
import { acceptSignedWebhook, processWebhookEvent } from '../src/services/meta/webhook.service.js';
import { setFcmSenderForTests } from '../src/services/push.service.js';

test('API administrativa, backup completo e abertura de conversa preservam limites', async (t) => {
  if (process.env.RUN_API_INTEGRATION !== 'true') {
    t.skip('Defina RUN_API_INTEGRATION=true e use a base descartável api_test.');
    return;
  }
  const adminEmail = 'api-admin-test@example.invalid';
  const operatorEmail = 'api-operator-test@example.invalid';
  const admin = await prisma.user.create({ data: { email: adminEmail, name: 'Fixture Admin', role: 'ADMIN', password: await bcrypt.hash('api-fixture-pass-123', 4) } });
  const operator = await prisma.user.create({ data: { email: operatorEmail, name: 'Fixture Operador', role: 'OPERATOR', password: await bcrypt.hash('api-fixture-pass-123', 4) } });
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const request = (path: string, token: string, init: RequestInit = {}) => fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}`, ...(init.headers || {}) }
  });
  t.after(async () => {
    setFcmSenderForTests(null);
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    const account = await prisma.whatsAppAccount.findUnique({ where: { scope: 'ONE' } });
    if (account) {
      await prisma.customerMigration.deleteMany({ where: { accountId: account.id } });
      const messages = await prisma.officialMessage.findMany({ where: { accountId: account.id }, select: { id: true, conversationId: true } });
      await prisma.pushJob.deleteMany({ where: { messageId: { in: messages.map((item) => item.id) } } });
      await prisma.officialMessage.deleteMany({ where: { accountId: account.id } });
      await prisma.conversation.deleteMany({ where: { accountId: account.id } });
      await prisma.billingSimulation.deleteMany({});
      await prisma.billingDispatch.deleteMany({ where: { accountId: account.id } });
      await prisma.customer.deleteMany({ where: { OR: [{ id: { in: ['d412ae41-f58b-4502-92d8-9b2ec8bb2b98', 'd412ae41-f58b-4502-92d8-9b2ec8bb2b99'] } }, { originNumber: 'TWO' }] } });
      await prisma.metaAudit.deleteMany({ where: { accountId: account.id } });
      await prisma.uploadedMedia.deleteMany({ where: { accountId: account.id } });
      await prisma.metaSecret.deleteMany({ where: { accountId: account.id } });
      await prisma.metaConfig.deleteMany({ where: { accountId: account.id } });
      await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    }
    await prisma.setting.deleteMany({ where: { key: { in: ['COMPANY_NAME', 'PIX_KEY', 'PAYMENT_LINK'] } } });
    await prisma.authSession.deleteMany({ where: { userId: { in: [admin.id, operator.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, operator.id] } } });
    await prisma.$disconnect();
  });

  const login = async (email: string) => {
    const response = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'api-fixture-pass-123' }) });
    assert.equal(response.status, 200);
    return (await response.json() as { token: string }).token;
  };
  const adminToken = await login(adminEmail);
  const operatorToken = await login(operatorEmail);
  assert.equal((await request('/admin/meta', operatorToken)).status, 403);

  setFcmSenderForTests(async (payload) => {
    if (payload.validateOnly) {
      assert.equal(payload.token, 'fcm-validation-only-never-delivered');
      assert.equal(payload.data.type, 'VALIDATION_ONLY');
    }
    return { ok: true };
  });
  const fcmValidation = await request('/devices/validate', operatorToken, { method: 'POST', body: '{}' });
  assert.equal(fcmValidation.status, 200);
  assert.deepEqual(await fcmValidation.json(), { configured: true, authenticationAccepted: true, validateOnly: true, status: 'VALIDATED' });
  const deviceToken = 'fixture-fcm-device-token-0123456789';
  const deviceResponse = await request('/devices', operatorToken, { method: 'POST', body: JSON.stringify({ token: deviceToken, platform: 'ANDROID' }) });
  assert.equal(deviceResponse.status, 201);
  const registered = await deviceResponse.json() as { device: { id: string } };
  const deviceId = registered.device.id;
  const devicesResponse = await request('/devices', operatorToken);
  assert.equal(devicesResponse.status, 200);
  const devicesPayload = await devicesResponse.json() as { devices: Array<{ id: string; tokenMasked: string; token?: string }> };
  assert.equal(devicesPayload.devices[0].id, deviceId);
  assert.equal(devicesPayload.devices[0].tokenMasked, '…456789');
  assert.equal(devicesPayload.devices[0].token, undefined);
  assert.equal((await request('/devices', adminToken, { method: 'POST', body: JSON.stringify({ token: deviceToken, platform: 'ANDROID' }) })).status, 409);
  assert.equal((await request(`/devices/${deviceId}/test`, operatorToken, { method: 'POST' })).status, 200);
  assert.equal((await request(`/devices/${deviceId}`, adminToken, { method: 'DELETE' })).status, 404);
  assert.equal((await request(`/devices/${deviceId}`, operatorToken, { method: 'DELETE' })).status, 204);

  const templates = {
    lembrete_vencimento: { name: 'lembrete_vencimento', language: 'pt_BR' },
    aviso_vencido: { name: 'aviso_vencido', language: 'pt_BR' },
    retomada_contato: { name: 'retomada_contato', language: 'pt_BR' },
    aviso_novo_numero: { name: 'aviso_novo_numero', language: 'pt_BR' }
  };
  const secretValues = { accessToken: 'access-token-secret-value', appSecret: 'app-secret-private-value' };
  const saved = await request('/admin/meta', adminToken, {
    method: 'PUT', body: JSON.stringify({ phoneNumberId: 'fixture-phone-id', wabaId: 'fixture-waba-id', ...secretValues, templates })
  });
  assert.equal(saved.status, 200);
  const savedBody = await saved.text();
  assert.doesNotMatch(savedBody, /access-token-secret-value|app-secret-private-value/);
  const secretRows = await prisma.metaSecret.findMany({ where: { accountId: { not: '' } } });
  assert.ok(secretRows.length >= 2);
  assert.ok(secretRows.every((row) => !row.ciphertext.includes('access-token-secret-value') && !row.ciphertext.includes('app-secret-private-value')));

  const generated = await request('/admin/meta/verify-token', adminToken, { method: 'POST', body: '{}' });
  assert.equal(generated.status, 200);
  const generatedBody = await generated.json() as { token: string; webhookUrl: string; warning: string };
  assert.equal(generatedBody.webhookUrl, 'https://cobranca.example.invalid/webhooks/whatsapp');
  assert.match(generatedBody.warning, /não será mostrado novamente/i);
  const publicMeta = await request('/admin/meta', adminToken);
  const publicBody = await publicMeta.text();
  assert.doesNotMatch(publicBody, /access-token-secret-value|app-secret-private-value|"token":"/);
  assert.match(publicBody, /••••/);

  const mockTest = await request('/admin/meta/test', adminToken, { method: 'POST', body: '{}' });
  assert.equal(mockTest.status, 200);
  assert.equal((await mockTest.json() as { simulated: boolean }).simulated, true);
  const active = await request('/admin/meta/mode', adminToken, { method: 'PATCH', body: JSON.stringify({ mode: 'ACTIVE' }) });
  assert.equal(active.status, 409);
  assert.match(await active.text(), /elegibilidade oficial da Meta/i);

  const uuid = 'd412ae41-f58b-4502-92d8-9b2ec8bb2b98';
  const officialCustomerId = 'd412ae41-f58b-4502-92d8-9b2ec8bb2b99';
  const backup = { version: '2.0', exportedAt: new Date().toISOString(), total: 1, contacts: [{
    id: uuid, name: 'Contato Backup', phone: '11 99900-7788', normalizedPhone: '5511999007788', dueDate: '2027-01-31',
    recurrence: 'MENSAL', amount: '49.90', status: 'ACTIVE', originNumber: 'TWO', channel: 'OFFICIAL',
    migrationStatus: 'SENT', notes: 'nota de fixture', optInAt: '2026-01-02T12:00:00.000Z', optInSource: 'backup inválido como prova',
    optOutAt: '2026-02-03T12:00:00.000Z', optOutSource: 'cliente pediu'
  }] };
  const rawContent = JSON.stringify(backup);
  const preview = await request('/customers/import/preview', adminToken, { method: 'POST', body: JSON.stringify({ format: 'json', rawContent }) });
  assert.equal(preview.status, 200);
  assert.equal((await preview.json() as { create: number }).create, 1);
  const imported = await request('/customers/import', adminToken, { method: 'POST', body: JSON.stringify({ format: 'json', rawContent }) });
  assert.equal(imported.status, 200);
  assert.equal((await imported.json() as { result: { created: number } }).result.created, 1);
  const row = await prisma.customer.findUniqueOrThrow({ where: { id: uuid } });
  assert.equal(row.originNumber, 'TWO');
  assert.equal(row.channel, 'MANUAL');
  assert.equal(row.migrationStatus, 'NOT_MIGRATED');
  assert.equal(row.optInAt, null);
  assert.ok(row.optOutAt);
  const repeated = await request('/customers/import', adminToken, { method: 'POST', body: JSON.stringify({ format: 'json', rawContent }) });
  assert.equal((await repeated.json() as { result: { created: number; skipped: number } }).result.created, 0);
  assert.equal((await prisma.customer.count({ where: { id: uuid } })), 1);
  await prisma.customer.create({ data: {
    id: officialCustomerId, name: 'Contato do número 1', phone: '5511999007789', normalizedPhone: '5511999007789',
    dueDate: new Date('2027-02-28T12:00:00.000Z'), recurrence: 'MENSAL', amount: new Prisma.Decimal('39.90'),
    originNumber: 'ONE', channel: 'OFFICIAL', status: 'ACTIVE'
  } });

  await prisma.customer.update({ where: { id: uuid }, data: { name: '=SUM(1,1)' } });
  const exportJson = await request('/customers/export?format=json', adminToken);
  const exportBody = await exportJson.json() as { version: string; total: number; contacts: Array<{ id: string; originNumber: string; channel: string; amount: string | null }> };
  assert.equal(exportBody.version, '2.0');
  assert.equal(exportBody.total, 2);
  assert.equal(exportBody.contacts[0].id, uuid);
  assert.equal(exportBody.contacts[0].amount, '49.90');
  const exportCsv = await request('/customers/export?format=csv', adminToken);
  assert.equal(exportCsv.status, 200);
  const csvBytes = Buffer.from(await exportCsv.arrayBuffer());
  assert.deepEqual([...csvBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const csv = csvBytes.toString('utf8');
  assert.match(csv, /'=SUM\(1,1\)/);
  assert.match(csv, /;'5511999007788;'5511999007788;/);
  const csvPreview = await request('/customers/import/preview', adminToken, { method: 'POST', body: JSON.stringify({ rawContent: csv, format: 'csv' }) });
  assert.equal(csvPreview.status, 200);

  const deniedTwo = await request('/official/conversations', adminToken, { method: 'POST', body: JSON.stringify({ customerId: uuid }) });
  assert.equal(deniedTwo.status, 409);
  assert.equal((await deniedTwo.json() as { code: string }).code, 'MIGRATION_REQUIRED');
  const opened = await request('/official/conversations', adminToken, { method: 'POST', body: JSON.stringify({ customerId: officialCustomerId }) });
  assert.equal(opened.status, 201);
  const openedBody = await opened.json() as { conversation: { id: string }; openedWithoutSending: boolean };
  assert.equal(openedBody.openedWithoutSending, true);
  const outsideWindow = await request(`/official/conversations/${openedBody.conversation.id}/messages`, adminToken, {
    method: 'POST', body: JSON.stringify({ kind: 'TEXT', clientRequestId: 'api-request-001', text: 'Mensagem humana de teste' })
  });
  assert.equal(outsideWindow.status, 409);
  assert.equal((await outsideWindow.json() as { code: string }).code, 'WINDOW_CLOSED');
  const outsideWindowMedia = await request(`/official/conversations/${openedBody.conversation.id}/messages`, adminToken, {
    method: 'POST', body: JSON.stringify({ kind: 'MEDIA', clientRequestId: 'api-request-media-001', mediaId: 'fixture-media-id' })
  });
  assert.equal(outsideWindowMedia.status, 409);
  assert.equal((await outsideWindowMedia.json() as { code: string }).code, 'WINDOW_CLOSED');

  const inboundAt = new Date();
  await prisma.conversation.update({ where: { id: openedBody.conversation.id }, data: { lastInboundAt: inboundAt, windowExpiresAt: new Date(inboundAt.getTime() + 24 * 60 * 60 * 1000), unreadCount: 1, pendingReply: true } });
  await prisma.officialMessage.create({ data: {
    accountId: (await prisma.whatsAppAccount.findUniqueOrThrow({ where: { scope: 'ONE' } })).id,
    conversationId: openedBody.conversation.id, direction: 'INBOUND', kind: 'TEXT', status: 'RECEIVED',
    body: 'Dúvida de fixture', wamid: 'wamid.api-inbound', providerTimestamp: inboundAt, createdAt: inboundAt
  } });
  const pendingList = await request('/official/conversations?pending=true&unread=true', adminToken);
  assert.equal((await pendingList.json() as { conversations: Array<{ id: string }> }).conversations.some((item) => item.id === openedBody.conversation.id), true);
  const humanReply = await request(`/official/conversations/${openedBody.conversation.id}/messages`, adminToken, {
    method: 'POST', body: JSON.stringify({ kind: 'TEXT', clientRequestId: 'api-human-reply-001', text: 'Resposta enviada pela pessoa' })
  });
  assert.equal(humanReply.status, 201);
  assert.equal((await prisma.officialMessage.count({ where: { conversationId: openedBody.conversation.id, direction: 'OUTBOUND' } })), 1);
  assert.equal((await prisma.conversation.findUniqueOrThrow({ where: { id: openedBody.conversation.id } })).pendingReply, false);
  const clearedPendingList = await request('/official/conversations?pending=true', adminToken);
  assert.equal((await clearedPendingList.json() as { conversations: Array<{ id: string }> }).conversations.some((item) => item.id === openedBody.conversation.id), false);

  const officialAccount = await prisma.whatsAppAccount.findUniqueOrThrow({ where: { scope: 'ONE' } });
  await prisma.whatsAppAccount.update({ where: { id: officialAccount.id }, data: { active: true } });
  const changeToBackupOrigin = await request(`/customers/${officialCustomerId}`, adminToken, { method: 'PUT', body: JSON.stringify({ originNumber: 'TWO' }) });
  assert.equal(changeToBackupOrigin.status, 200);
  assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: officialCustomerId } })).channel, 'MANUAL');
  const changeBackToOfficialOrigin = await request(`/customers/${officialCustomerId}`, adminToken, { method: 'PUT', body: JSON.stringify({ originNumber: 'ONE' }) });
  assert.equal(changeBackToOfficialOrigin.status, 200);
  assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: officialCustomerId } })).channel, 'OFFICIAL');

  const attemptMigration = await request(`/customers/${uuid}/migrate`, adminToken, { method: 'POST', body: '{}' });
  assert.equal(attemptMigration.status, 422, 'modelo sem aprovação nunca inicia migração');
  const account = await prisma.whatsAppAccount.findUniqueOrThrow({ where: { scope: 'ONE' } });
  const windowCustomerId = 'd412ae41-f58b-4502-92d8-9b2ec8bb2b97';
  const windowPhone = '5511999999699';
  const windowCustomer = await prisma.customer.create({ data: {
    id: windowCustomerId, name: 'Cliente Janela Aberta', phone: windowPhone, dueDate: new Date(Date.UTC(2027, 0, 5, 12)),
    amount: 75, originNumber: 'TWO', channel: 'MANUAL'
  } });
  const windowInboundAt = new Date();
  const windowConversation = await prisma.conversation.create({ data: {
    accountId: account.id, customerId: windowCustomer.id, peerWaId: windowPhone, phone: windowPhone,
    lastInboundAt: windowInboundAt, windowExpiresAt: new Date(windowInboundAt.getTime() + 24 * 60 * 60 * 1000)
  } });
  const migrateInWindow = await request(`/customers/${windowCustomerId}/migrate`, adminToken, { method: 'POST', body: '{}' });
  assert.equal(migrateInWindow.status, 202, 'conversa oficial dentro da janela não depende do modelo de apresentação');
  const inWindowResult = await migrateInWindow.json() as { migration: { status: string }; conversationId: string; inWindow: boolean; message?: unknown };
  assert.equal(inWindowResult.inWindow, true);
  assert.equal(inWindowResult.conversationId, windowConversation.id);
  assert.equal(inWindowResult.migration.status, 'SENT');
  assert.equal(inWindowResult.message, undefined, 'não gera aviso de migração dentro da janela');
  assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: windowCustomerId } })).channel, 'OFFICIAL');
  const normalWindowReply = await request(`/official/conversations/${windowConversation.id}/messages`, adminToken, {
    method: 'POST', body: JSON.stringify({ kind: 'TEXT', clientRequestId: 'api-window-reply-001', text: 'Mensagem normal no Chip 1' })
  });
  assert.equal(normalWindowReply.status, 201);

  const configRow = await prisma.metaConfig.findUniqueOrThrow({ where: { accountId: account.id } });
  const approvedTemplates = structuredClone(configRow.templates as Record<string, any>);
  approvedTemplates.aviso_novo_numero.approved = true;
  approvedTemplates.aviso_novo_numero.category = 'UTILITY';
  await prisma.metaConfig.update({ where: { id: configRow.id }, data: { templates: approvedTemplates } });
  const migrate = await request(`/customers/${uuid}/migrate`, adminToken, { method: 'POST', body: '{}' });
  assert.equal(migrate.status, 202);
  const migrationResult = await migrate.json() as { migration: { id: string; status: string }; message: { wamid: string; status: string } };
  assert.equal(migrationResult.migration.status, 'PENDING');
  assert.equal(migrationResult.message.status, 'SENT');
  assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: uuid } })).channel, 'MANUAL');
  const deliveredPayload = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'fixture-waba-id', changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'fixture-phone-id' },
    statuses: [{ id: migrationResult.message.wamid, status: 'delivered', timestamp: String(Math.floor(Date.now() / 1000)) }]
  } }] }] }));
  const appSecret = 'app-secret-private-value';
  const signature = `sha256=${createHmac('sha256', appSecret).update(deliveredPayload).digest('hex')}`;
  const event = await acceptSignedWebhook(deliveredPayload, signature);
  assert.equal(event.ok, true);
  if (event.ok && !event.ignored) await processWebhookEvent(event.eventId);
  const migrated = await prisma.customer.findUniqueOrThrow({ where: { id: uuid } });
  assert.equal(migrated.originNumber, 'TWO');
  assert.equal(migrated.channel, 'OFFICIAL');
  assert.equal(migrated.migrationStatus, 'SENT');
  const dispatches = await request('/admin/meta/dispatches', adminToken);
  assert.equal(dispatches.status, 200);
  const audit = await request('/admin/meta/audit', adminToken);
  const auditBody = await audit.text();
  assert.doesNotMatch(auditBody, /access-token-secret-value|app-secret-private-value|backup inválido como prova/);
  assert.match(auditBody, /CONFIGURATION_SAVED/);
  assert.match(auditBody, /api-admin-test@example.invalid/);

  const customerForPayment = await prisma.customer.findUniqueOrThrow({ where: { id: uuid } });
  const paymentMonthParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const paymentMonth = `${paymentMonthParts.find((part) => part.type === 'year')!.value}-${paymentMonthParts.find((part) => part.type === 'month')!.value}`;
  const dueDateReference = customerForPayment.dueDate.toISOString();
  const paymentAccount = await prisma.whatsAppAccount.findUniqueOrThrow({ where: { scope: 'ONE' } });
  const queuedDPlusOne = await prisma.billingDispatch.create({ data: {
    customerId: uuid, accountId: paymentAccount.id, dueDateReference: customerForPayment.dueDate,
    type: 'D_PLUS_1', templateName: 'aviso_vencido'
  } });
  const deniedPayment = await request(`/official/customers/${uuid}/pay`, operatorToken, {
    method: 'POST', body: JSON.stringify({ amount: 75.5, dueDateReference })
  });
  assert.equal(deniedPayment.status, 403, 'somente ADMIN pode registrar baixa pelo app');
  const submitPayment = () => request(`/official/customers/${uuid}/pay`, adminToken, {
    method: 'POST', body: JSON.stringify({ amount: 75.5, dueDateReference, notes: 'Baixa pelo app de teste' })
  });
  const [firstPaymentResponse, repeatedPaymentResponse] = await Promise.all([submitPayment(), submitPayment()]);
  assert.ok([200, 201].includes(firstPaymentResponse.status));
  assert.ok([200, 201].includes(repeatedPaymentResponse.status));
  const [firstPaymentBody, repeatedPaymentBody] = await Promise.all([
    firstPaymentResponse.json() as Promise<{ payment: { id: string; recordedByUserId: string }; duplicate: boolean }>,
    repeatedPaymentResponse.json() as Promise<{ payment: { id: string }; duplicate: boolean }>
  ]);
  assert.equal(firstPaymentBody.payment.id, repeatedPaymentBody.payment.id, 'duas baixas concorrentes no mesmo ciclo retornam o mesmo pagamento');
  assert.equal(firstPaymentBody.payment.recordedByUserId, admin.id, 'o pagamento registra o usuário que confirmou');
  assert.equal(await prisma.payment.count({ where: { customerId: uuid } }), 1);
  assert.equal((await prisma.billingDispatch.findUniqueOrThrow({ where: { id: queuedDPlusOne.id } })).status, 'CANCELLED_PAID', 'registrar o pagamento cancela D+1 do mesmo ciclo');
  const reportResponse = await request(`/official/report?month=${paymentMonth}`, operatorToken);
  assert.equal(reportResponse.status, 200);
  const report = await reportResponse.json() as { paidCount: number; payingCustomerCount: number; paidAmount: string; paidPayments: Array<{ customerId: string; recordedBy: { name: string } | null }> };
  const monthMatch = paymentMonth.match(/^(\d{4})-(\d{2})$/)!;
  const monthStart = new Date(Date.UTC(Number(monthMatch[1]), Number(monthMatch[2]) - 1, 1, 3));
  const monthEnd = new Date(Date.UTC(Number(monthMatch[1]), Number(monthMatch[2]), 1, 3));
  const aggregate = await prisma.payment.aggregate({ where: { paidAt: { gte: monthStart, lt: monthEnd } }, _sum: { amount: true }, _count: { _all: true } });
  const payerIds = await prisma.payment.findMany({ where: { paidAt: { gte: monthStart, lt: monthEnd } }, distinct: ['customerId'], select: { customerId: true } });
  const [year, month] = paymentMonth.split('-');
  const panelResponse = await request(`/finance/stats?month=${month}&year=${year}`, operatorToken);
  assert.equal(panelResponse.status, 200);
  const panel = await panelResponse.json() as { totalApprovedRevenue: number; paymentsCount: number };
  assert.equal(report.paidCount, aggregate._count._all);
  assert.equal(report.paidAmount, aggregate._sum.amount?.toFixed(2) ?? '0.00');
  assert.equal(report.payingCustomerCount, payerIds.length);
  assert.equal(Number(report.paidAmount), panel.totalApprovedRevenue, 'o total do app e do painel usa o mesmo período/tabela');
  assert.equal(report.paidCount, panel.paymentsCount);
  assert.ok(report.paidPayments.some((item) => item.customerId === uuid && item.recordedBy?.name === 'Fixture Admin'));
});

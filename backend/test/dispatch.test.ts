import test from 'node:test';
import assert from 'node:assert/strict';
import { DispatchType, MetaSecretType, Prisma, SchedulerMode } from '@prisma/client';
import { config, prisma } from '../src/config/index.js';
import { PaymentService } from '../src/services/payment.service.js';
import {
  businessDateKey, dispatchStageFor, isSchedulerWindow, normalizeDispatchPhone,
  processNextBillingDispatch, runBillingScheduler, saoPauloDateKey, saoPauloHour, shiftBusinessDate
} from '../src/services/billing-dispatch.service.js';
import { DEFAULT_META_TEMPLATES } from '../src/services/meta/templates.js';
import { encryptMetaSecret } from '../src/services/meta/encryption.service.js';
import { MetaApiError, type MetaCloudClient } from '../src/services/meta/cloud-api.client.js';

test('calcula datas civis de São Paulo, janelas e viradas de calendário', () => {
  assert.equal(saoPauloDateKey(new Date('2026-12-31T11:59:00.000Z')), '2026-12-31');
  assert.equal(saoPauloHour(new Date('2026-12-31T11:59:00.000Z')), 8);
  assert.equal(isSchedulerWindow(new Date('2026-12-31T11:59:00.000Z')), false);
  assert.equal(isSchedulerWindow(new Date('2026-12-31T12:00:00.000Z')), true);
  assert.equal(isSchedulerWindow(new Date('2027-01-01T02:59:00.000Z')), true);
  assert.equal(isSchedulerWindow(new Date('2027-01-01T03:00:00.000Z')), false);
  assert.equal(shiftBusinessDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftBusinessDate('2027-03-01', -1), '2027-02-28');
  assert.equal(shiftBusinessDate('2028-03-01', -1), '2028-02-29');
  assert.equal(dispatchStageFor(new Date('2027-01-01T12:00:00.000Z'), '2026-12-31'), 'D_MINUS_1');
  assert.equal(dispatchStageFor(new Date('2026-12-30T12:00:00.000Z'), '2026-12-31'), 'D_PLUS_1');
  assert.equal(dispatchStageFor(new Date('2026-12-31T12:00:00.000Z'), '2026-12-31'), null);
  assert.equal(businessDateKey(new Date('2028-02-29T23:45:00.000Z')), '2028-02-29');
});

test('normaliza telefone só para envio e bloqueia formatos incertos', () => {
  assert.equal(normalizeDispatchPhone('(11) 99999-1234'), '5511999991234');
  assert.equal(normalizeDispatchPhone('5511999991234'), '5511999991234');
  assert.equal(normalizeDispatchPhone('123'), null);
  assert.equal(normalizeDispatchPhone('551199999123456'), null);
});

test('scheduler usa simulação segura quando ainda não existe MetaConfig', async (t) => {
  if (process.env.RUN_DISPATCH_INTEGRATION !== 'true') {
    t.skip('Defina RUN_DISPATCH_INTEGRATION=true e use a base descartável dispatch_test.');
    return;
  }
  const account = await prisma.whatsAppAccount.create({ data: { scope: 'ONE', alias: 'Fixture default mode' } });
  const customer = await prisma.customer.create({ data: {
    name: 'Default mode fixture', phone: '5511999000088', normalizedPhone: '5511999000088',
    dueDate: new Date('2027-01-01T12:00:00.000Z'), recurrence: 'MENSAL', amount: new Prisma.Decimal('100.00'),
    status: 'ACTIVE', channel: 'OFFICIAL', originNumber: 'ONE', optInAt: new Date('2026-01-01T12:00:00.000Z'), optInSource: 'fixture'
  } });
  t.after(async () => {
    await prisma.billingSimulation.deleteMany({ where: { customerId: customer.id } });
    await prisma.billingDispatch.deleteMany({ where: { customerId: customer.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  });

  assert.equal(await prisma.metaConfig.count({ where: { accountId: account.id } }), 0);
  const result = await runBillingScheduler(new Date('2026-12-31T12:00:00.000Z'));
  assert.equal(result.mode, SchedulerMode.SIMULATION);
  assert.equal(result.candidates, 1);
  assert.equal(result.queued, 0);
  assert.equal(result.skipped, false);
  const simulation = await prisma.billingSimulation.findFirst({ where: { runId: result.runId!, customerId: customer.id } });
  assert.equal(simulation?.eligible, false);
  assert.equal(simulation?.reason, 'TEMPLATE_NOT_CONFIGURED');
  assert.equal(await prisma.billingDispatch.count({ where: { customerId: customer.id } }), 0);
});

test('scheduler cria apenas simulações e registra razões de exclusão', async (t) => {
  if (process.env.RUN_DISPATCH_INTEGRATION !== 'true') {
    t.skip('Defina RUN_DISPATCH_INTEGRATION=true e use a base descartável dispatch_test.');
    return;
  }
  const account = await prisma.whatsAppAccount.create({ data: { scope: 'ONE', alias: 'Fixture scheduler' } });
  const templates = structuredClone(DEFAULT_META_TEMPLATES);
  Object.values(templates).forEach((template) => { template.approved = true; });
  await prisma.metaConfig.create({ data: { accountId: account.id, mode: SchedulerMode.SIMULATION, templates: templates as Prisma.InputJsonValue } });
  await prisma.setting.createMany({ data: [
    { key: 'PIX_KEY', value: 'pix-fixture' }, { key: 'PAYMENT_LINK', value: 'https://example.invalid/pay' }
  ] });
  const dueMinusOne = new Date('2027-01-01T12:00:00.000Z');
  const duePlusOne = new Date('2026-12-30T12:00:00.000Z');
  const common = { recurrence: 'MENSAL' as const, status: 'ACTIVE' as const, amount: new Prisma.Decimal('100.00'), channel: 'OFFICIAL' as const, originNumber: 'ONE' as const, optInAt: new Date('2026-01-01T12:00:00.000Z'), optInSource: 'fixture' };
  const customers = await prisma.customer.createManyAndReturn({ data: [
    { name: 'Elegível D-1', phone: '5511999000001', normalizedPhone: '5511999000001', dueDate: dueMinusOne, ...common },
    { name: 'Elegível D+1', phone: '5511999000002', normalizedPhone: '5511999000002', dueDate: duePlusOne, ...common },
    { name: 'Opt-out', phone: '5511999000003', normalizedPhone: '5511999000003', dueDate: dueMinusOne, ...common, optOutAt: new Date() },
    { name: 'Sem consentimento', phone: '5511999000004', normalizedPhone: '5511999000004', dueDate: dueMinusOne, ...common, optInAt: null, optInSource: null },
    { name: 'Canal manual', phone: '5511999000005', normalizedPhone: '5511999000005', dueDate: dueMinusOne, ...common, channel: 'MANUAL' },
    { name: 'Duplicado A', phone: '5511999000006', normalizedPhone: '5511999000006', dueDate: dueMinusOne, ...common },
    { name: 'Duplicado B', phone: '5511999000006', normalizedPhone: '5511999000006', dueDate: dueMinusOne, ...common },
    { name: 'Já pago', phone: '5511999000007', normalizedPhone: '5511999000007', dueDate: dueMinusOne, ...common }
  ] });
  const paid = customers.find((customer) => customer.name === 'Já pago')!;
  await prisma.payment.create({ data: { customerId: paid.id, amount: new Prisma.Decimal('100.00'), dueDateReference: dueMinusOne, notes: 'fixture' } });
  const cleanupIds = customers.map((customer) => customer.id);
  t.after(async () => {
    await prisma.billingSimulation.deleteMany({ where: { customerId: { in: cleanupIds } } });
    await prisma.payment.deleteMany({ where: { customerId: { in: cleanupIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: cleanupIds } } });
    await prisma.setting.deleteMany({ where: { key: { in: ['PIX_KEY', 'PAYMENT_LINK'] } } });
    await prisma.metaConfig.delete({ where: { accountId: account.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  });

  const result = await runBillingScheduler(new Date('2026-12-31T12:00:00.000Z'));
  assert.equal(result.mode, 'SIMULATION');
  assert.equal(result.queued, 0);
  assert.equal(result.candidates, 8);
  const entries = await prisma.billingSimulation.findMany({ where: { runId: result.runId! } });
  const byCustomer = new Map(entries.map((entry) => [entry.customerId, entry]));
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Elegível D-1')!.id)?.eligible, true);
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Elegível D+1')!.id)?.eligible, true);
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Opt-out')!.id)?.reason, 'OPT_OUT');
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Sem consentimento')!.id)?.reason, 'CONSENT_NOT_RECORDED');
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Canal manual')!.id)?.reason, 'CHANNEL_NOT_OFFICIAL');
  assert.equal(byCustomer.get(customers.find((customer) => customer.name === 'Duplicado A')!.id)?.reason, 'PHONE_NOT_UNIQUE');
  assert.equal(byCustomer.get(paid.id)?.reason, 'CYCLE_ALREADY_PAID');
  assert.equal(await prisma.billingDispatch.count({ where: { customerId: { in: cleanupIds } } }), 0);
});

test('baixa concorrente usa a referência esperada e avança o ciclo uma única vez', async (t) => {
  if (process.env.RUN_DISPATCH_INTEGRATION !== 'true') {
    t.skip('Defina RUN_DISPATCH_INTEGRATION=true e use a base descartável dispatch_test.');
    return;
  }
  const account = await prisma.whatsAppAccount.create({ data: { scope: 'ONE', alias: 'Fixture pagamento' } });
  const customer = await prisma.customer.create({ data: {
    name: 'Baixa concorrente fixture', phone: '5511888000000', dueDate: new Date('2026-12-31T12:00:00.000Z'),
    recurrence: 'MENSAL', amount: new Prisma.Decimal('75.00')
  } });
  const dispatch = await prisma.billingDispatch.create({ data: {
    customerId: customer.id, accountId: account.id, dueDateReference: customer.dueDate,
    type: DispatchType.D_MINUS_1, templateName: 'lembrete_vencimento', status: 'QUEUED'
  } });
  const paymentService = new PaymentService();
  const expected = '2026-12-31';
  const outcomes = await Promise.allSettled([
    paymentService.markAsPaid(customer.id, { dueDateReference: expected }),
    paymentService.markAsPaid(customer.id, { dueDateReference: expected })
  ]);
  assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((item) => item.status === 'rejected').length, 1);
  assert.equal(await prisma.payment.count({ where: { customerId: customer.id } }), 1);
  assert.equal((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).dueDate.toISOString(), '2027-01-31T12:00:00.000Z');
  t.after(async () => {
    await prisma.billingDispatch.deleteMany({ where: { customerId: customer.id } });
    await prisma.payment.deleteMany({ where: { customerId: customer.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    await prisma.$disconnect();
  });
  assert.equal((await prisma.billingDispatch.findUniqueOrThrow({ where: { id: dispatch.id } })).status, 'CANCELLED_PAID');
});

test('outbox revalida e usa só o cliente Meta injetado em fixture', async (t) => {
  if (process.env.RUN_DISPATCH_INTEGRATION !== 'true') {
    t.skip('Defina RUN_DISPATCH_INTEGRATION=true e use a base descartável dispatch_test.');
    return;
  }
  const priorBillingEligibility = config.metaBillingEligible;
  config.metaBillingEligible = true;
  const account = await prisma.whatsAppAccount.create({ data: {
    scope: 'ONE', alias: 'Fixture outbox', phoneNumberId: 'fixture-phone-id', wabaId: 'fixture-waba-id', active: true
  } });
  t.after(async () => {
    const dispatchIds = (await prisma.billingDispatch.findMany({ where: { accountId: account.id }, select: { id: true } })).map((item) => item.id);
    const messages = await prisma.officialMessage.findMany({ where: { dispatchId: { in: dispatchIds } }, select: { id: true, conversationId: true } });
    await prisma.pushJob.deleteMany({ where: { messageId: { in: messages.map((item) => item.id) } } });
    await prisma.officialMessage.deleteMany({ where: { id: { in: messages.map((item) => item.id) } } });
    await prisma.conversation.deleteMany({ where: { id: { in: messages.map((item) => item.conversationId) } } });
    await prisma.billingDispatch.deleteMany({ where: { id: { in: dispatchIds } } });
    await prisma.customer.deleteMany({ where: { name: { in: ['Envio mock', 'Retentativa mock', 'Ambíguo mock'] } } });
    await prisma.metaSecret.deleteMany({ where: { accountId: account.id } });
    await prisma.metaConfig.deleteMany({ where: { accountId: account.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    config.metaBillingEligible = priorBillingEligibility;
    await prisma.$disconnect();
  });
  const templates = structuredClone(DEFAULT_META_TEMPLATES);
  templates.lembrete_vencimento.approved = true;
  await prisma.metaConfig.create({ data: {
    accountId: account.id, version: 1, mode: SchedulerMode.ACTIVE, templates: templates as Prisma.InputJsonValue,
    testedVersion: 1, testedTransport: 'live', testedAt: new Date('2026-12-30T12:00:00.000Z')
  } });
  const secret = encryptMetaSecret('access-token-fixture', account.id, MetaSecretType.ACCESS_TOKEN);
  await prisma.metaSecret.create({ data: { accountId: account.id, type: MetaSecretType.ACCESS_TOKEN, ...secret } });
  const customer = await prisma.customer.create({ data: {
    name: 'Envio mock', phone: '5511999888777', normalizedPhone: '5511999888777',
    dueDate: new Date('2027-01-01T12:00:00.000Z'), recurrence: 'MENSAL', amount: new Prisma.Decimal('80.00'),
    status: 'ACTIVE', channel: 'OFFICIAL', originNumber: 'ONE', optInAt: new Date('2026-01-01T12:00:00.000Z'), optInSource: 'fixture'
  } });
  const dispatch = await prisma.billingDispatch.create({ data: {
    customerId: customer.id, accountId: account.id, dueDateReference: customer.dueDate,
    type: DispatchType.D_MINUS_1, templateName: 'lembrete_vencimento', status: 'QUEUED'
  } });
  let sentCalls = 0;
  const mockClient: MetaCloudClient = {
    async testConnection() { return { displayNumber: null, verifiedName: null, templates: [], associated: true, registered: true, numberStatus: 'CONNECTED' }; },
    async sendTemplate() { sentCalls++; return { messageId: 'wamid.mock.billing-test' }; },
    async sendText() { throw new Error('não esperado'); },
    async sendMedia() { throw new Error('não esperado'); },
    async uploadMedia() { throw new Error('não esperado'); },
    async markAsRead() {},
    async getMediaDetails() { throw new Error('não esperado'); },
    async downloadMedia() { throw new Error('não esperado'); }
  };
  const now = new Date('2026-12-31T12:00:00.000Z');
  const sendResult = await processNextBillingDispatch(prisma, now, () => mockClient);
  assert.equal(sendResult, 'sent');
  assert.equal(sentCalls, 1);
  assert.equal((await prisma.billingDispatch.findUniqueOrThrow({ where: { id: dispatch.id } })).status, 'SENT');
  assert.equal(await prisma.officialMessage.count({ where: { dispatchId: dispatch.id, status: 'SENT' } }), 1);
  assert.equal(await processNextBillingDispatch(prisma, now, () => mockClient), 'none');
  assert.equal(sentCalls, 1);

  const second = await prisma.customer.create({ data: {
    name: 'Retentativa mock', phone: '5511999888778', normalizedPhone: '5511999888778',
    dueDate: new Date('2027-01-01T12:00:00.000Z'), recurrence: 'MENSAL', amount: new Prisma.Decimal('80.00'),
    status: 'ACTIVE', channel: 'OFFICIAL', originNumber: 'ONE', optInAt: new Date('2026-01-01T12:00:00.000Z'), optInSource: 'fixture'
  } });
  const retryDispatch = await prisma.billingDispatch.create({ data: {
    customerId: second.id, accountId: account.id, dueDateReference: second.dueDate,
    type: DispatchType.D_MINUS_1, templateName: 'lembrete_vencimento', status: 'QUEUED'
  } });
  const retryClient: MetaCloudClient = {
    ...mockClient,
    async sendTemplate() { throw new MetaApiError(4, null, true, 30, 'Meta temporariamente indisponível.', { safeToRetry: true }); }
  };
  assert.equal(await processNextBillingDispatch(prisma, now, () => retryClient), 'retry');
  const retried = await prisma.billingDispatch.findUniqueOrThrow({ where: { id: retryDispatch.id } });
  assert.equal(retried.status, 'QUEUED');
  assert.equal(retried.attempts, 1);
  assert.ok(retried.nextAttemptAt && retried.nextAttemptAt > now);

  const third = await prisma.customer.create({ data: {
    name: 'Ambíguo mock', phone: '5511999888779', normalizedPhone: '5511999888779',
    dueDate: new Date('2027-01-01T12:00:00.000Z'), recurrence: 'MENSAL', amount: new Prisma.Decimal('80.00'),
    status: 'ACTIVE', channel: 'OFFICIAL', originNumber: 'ONE', optInAt: new Date('2026-01-01T12:00:00.000Z'), optInSource: 'fixture'
  } });
  const unknownDispatch = await prisma.billingDispatch.create({ data: {
    customerId: third.id, accountId: account.id, dueDateReference: third.dueDate,
    type: DispatchType.D_MINUS_1, templateName: 'lembrete_vencimento', status: 'QUEUED'
  } });
  const ambiguousClient: MetaCloudClient = {
    ...mockClient,
    async sendTemplate() { throw new MetaApiError(null, null, true, null, 'Resultado do envio não confirmado.', { ambiguous: true }); }
  };
  assert.equal(await processNextBillingDispatch(prisma, now, () => ambiguousClient), 'unknown');
  assert.equal((await prisma.billingDispatch.findUniqueOrThrow({ where: { id: unknownDispatch.id } })).status, 'UNKNOWN');

});

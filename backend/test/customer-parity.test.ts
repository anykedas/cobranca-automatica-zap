import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/index.js';

test('paridade de clientes, auditoria, duplicidade, baixa idempotente e relatório por payments', async (t) => {
  if (process.env.RUN_CUSTOMER_PARITY_INTEGRATION !== 'true') {
    t.skip('Defina RUN_CUSTOMER_PARITY_INTEGRATION=true somente na base descartável parity_test.');
    return;
  }
  const unique = Date.now().toString();
  const admin = await prisma.user.create({ data: {
    email: `parity-admin-${unique}@example.invalid`, name: 'Fixture Paridade Admin', role: 'ADMIN',
    password: await bcrypt.hash('parity-test-password-123', 4)
  } });
  const operator = await prisma.user.create({ data: {
    email: `parity-operator-${unique}@example.invalid`, name: 'Fixture Paridade Operador', role: 'OPERATOR',
    password: await bcrypt.hash('parity-test-password-123', 4)
  } });
  const existingContactMessage = await prisma.setting.findUnique({ where: { key: 'CONTACT_CENTER_MESSAGE' } });
  const customerIds: string[] = [];
  const periodParts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const reportYear = Number(periodParts.find((part) => part.type === 'year')!.value);
  const reportMonth = Number(periodParts.find((part) => part.type === 'month')!.value);
  const reportPeriod = `${reportYear}-${String(reportMonth).padStart(2, '0')}`;
  const todayDueDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const reportStart = new Date(Date.UTC(reportYear, reportMonth - 1, 1, 3));
  const reportEnd = new Date(Date.UTC(reportYear, reportMonth, 1, 3));
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const login = async (email: string) => {
    const response = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'parity-test-password-123' }) });
    assert.equal(response.status, 200);
    return (await response.json() as { token: string }).token;
  };
  const [adminToken, operatorToken] = await Promise.all([login(admin.email), login(operator.email)]);
  const request = (path: string, token: string, init: RequestInit = {}) => fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}`, 'X-Client-App': 'MOBILE', ...(init.headers || {}) }
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (customerIds.length) {
      await prisma.customerAudit.deleteMany({ where: { customerId: { in: customerIds } } });
      await prisma.payment.deleteMany({ where: { customerId: { in: customerIds } } });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
    if (existingContactMessage) await prisma.setting.update({ where: { key: 'CONTACT_CENTER_MESSAGE' }, data: { value: existingContactMessage.value } });
    else await prisma.setting.deleteMany({ where: { key: 'CONTACT_CENTER_MESSAGE' } });
    await prisma.authSession.deleteMany({ where: { userId: { in: [admin.id, operator.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, operator.id] } } });
    await prisma.$disconnect();
  });

  const base = {
    name: 'Fixture Paridade Pagante', phone: '5521998000001', amount: 120,
    dueDate: todayDueDate, recurrence: 'MENSAL', originNumber: 'ONE', status: 'ACTIVE',
    notes: 'cadastro de teste', customMessage: 'Olá {nome}, teste isolado.'
  };
  const createdResponse = await request('/customers', operatorToken, { method: 'POST', body: JSON.stringify(base) });
  assert.equal(createdResponse.status, 201);
  const created = (await createdResponse.json() as { customer: { id: string; phone: string; channel: string } }).customer;
  customerIds.push(created.id);
  assert.equal(created.phone, base.phone);
  assert.equal(created.channel, 'MANUAL');

  const duplicateResponse = await request('/customers', adminToken, { method: 'POST', body: JSON.stringify({ ...base, name: 'Fixture Duplicado', phone: '+55 (21) 99800-0001', originNumber: 'TWO' }) });
  assert.equal(duplicateResponse.status, 409);
  assert.equal((await duplicateResponse.json() as { code: string }).code, 'DUPLICATE_PHONE');
  assert.equal(await prisma.customer.count({ where: { normalizedPhone: base.phone } }), 1);

  const revisedDueDate = '2027-01-18';
  const updatedResponse = await request(`/customers/${created.id}`, operatorToken, { method: 'PUT', body: JSON.stringify({ dueDate: revisedDueDate, originNumber: 'TWO', recurrence: 'TRIMESTRAL', notes: 'vencimento e chip revisados', customMessage: 'Nova mensagem {nome}' }) });
  assert.equal(updatedResponse.status, 200);
  const updated = (await updatedResponse.json() as { customer: { dueDate: string; originNumber: string; channel: string; recurrence: string } }).customer;
  assert.equal(updated.dueDate.slice(0, 10), revisedDueDate);
  assert.equal(updated.originNumber, 'TWO');
  assert.equal(updated.channel, 'MANUAL');
  assert.equal(updated.recurrence, 'TRIMESTRAL');
  const consentResponse = await request(`/customers/${created.id}/consent`, operatorToken, { method: 'PATCH', body: JSON.stringify({ action: 'OPT_IN', source: 'Fixture: autorização expressa' }) });
  assert.equal(consentResponse.status, 200);
  assert.ok((await prisma.customer.findUnique({ where: { id: created.id } }))?.optInAt);

  const payableResponse = await request('/customers', adminToken, { method: 'POST', body: JSON.stringify({ ...base, name: 'Fixture Baixa Idempotente', phone: '5521998000002' }) });
  assert.equal(payableResponse.status, 201);
  const payable = (await payableResponse.json() as { customer: { id: string; dueDate: string } }).customer;
  customerIds.push(payable.id);
  const paidAt = new Date().toISOString();
  const paymentBody = { amount: 120, paidAt, dueDateReference: payable.dueDate, notes: 'teste pelo app' };
  const firstPaymentResponse = await request(`/payments/customer/${payable.id}/pay`, adminToken, { method: 'POST', body: JSON.stringify(paymentBody) });
  assert.equal(firstPaymentResponse.status, 200);
  assert.equal((await firstPaymentResponse.json() as { duplicate: boolean }).duplicate, false);
  const secondPaymentResponse = await request(`/payments/customer/${payable.id}/pay`, adminToken, { method: 'POST', body: JSON.stringify(paymentBody) });
  assert.equal(secondPaymentResponse.status, 200);
  assert.equal((await secondPaymentResponse.json() as { duplicate: boolean }).duplicate, true);
  assert.equal(await prisma.payment.count({ where: { customerId: payable.id } }), 1);
  assert.equal(await prisma.billingDispatch.count({ where: { customerId: payable.id, dueDateReference: new Date(payable.dueDate), status: 'QUEUED' } }), 0);

  const [historyResponse, officialReportResponse, financeResponse] = await Promise.all([
    request(`/payments/customer/${payable.id}/history`, adminToken),
    request(`/official/report?month=${reportPeriod}`, adminToken),
    request(`/finance/stats?month=${reportMonth}&year=${reportYear}`, adminToken)
  ]);
  assert.equal(historyResponse.status, 200);
  const history = (await historyResponse.json() as { payments: Array<{ recordedByUserId: string | null }> }).payments;
  assert.equal(history.length, 1);
  assert.equal(history[0].recordedByUserId, admin.id);
  assert.equal(officialReportResponse.status, 200);
  const report = await officialReportResponse.json() as { paidCount: number; payingCustomerCount: number; paidAmount: string };
  const directAggregate = await prisma.payment.aggregate({ where: { paidAt: { gte: reportStart, lt: reportEnd } }, _sum: { amount: true }, _count: { _all: true } });
  const distinctPayingCustomers = await prisma.payment.findMany({ where: { paidAt: { gte: reportStart, lt: reportEnd } }, distinct: ['customerId'], select: { customerId: true } });
  assert.equal(report.paidCount, directAggregate._count._all);
  assert.equal(report.payingCustomerCount, distinctPayingCustomers.length);
  assert.equal(Number(report.paidAmount), Number(directAggregate._sum.amount || 0));
  assert.equal(financeResponse.status, 200);
  const finance = await financeResponse.json() as { totalApprovedRevenue: number; paymentsCount: number };
  assert.equal(finance.paymentsCount, directAggregate._count._all);
  assert.equal(finance.totalApprovedRevenue, Number(directAggregate._sum.amount || 0));

  const historyConflict = await request(`/customers/${payable.id}`, adminToken, { method: 'DELETE' });
  assert.equal(historyConflict.status, 409);
  const deactivatedResponse = await request(`/customers/${payable.id}`, adminToken, { method: 'PUT', body: JSON.stringify({ status: 'INACTIVE' }) });
  assert.equal(deactivatedResponse.status, 200);
  assert.equal((await prisma.customer.findUnique({ where: { id: payable.id } }))?.status, 'INACTIVE');

  const removable = (await (await request('/customers', adminToken, { method: 'POST', body: JSON.stringify({ ...base, name: 'Fixture Exclusão', phone: '5521998000003' }) })).json() as { customer: { id: string } }).customer;
  customerIds.push(removable.id);
  const removeResponse = await request(`/customers/${removable.id}`, adminToken, { method: 'DELETE' });
  assert.equal(removeResponse.status, 200);
  assert.equal(await prisma.customer.findUnique({ where: { id: removable.id } }), null);
  const audit = await prisma.customerAudit.findMany({ where: { customerId: { in: customerIds } }, orderBy: { createdAt: 'asc' } });
  assert.ok(audit.some((item) => item.action === 'CREATE' && item.actorUserId === operator.id && item.source === 'MOBILE'));
  assert.ok(audit.some((item) => item.action === 'UPDATE' && item.actorUserId === operator.id && (item.changedFields as string[]).includes('dueDate')));
  assert.ok(audit.some((item) => item.action === 'CONSENT_OPT_IN' && item.actorUserId === operator.id && item.source === 'MOBILE'));
  assert.ok(audit.some((item) => item.action === 'DELETE' && item.customerId === removable.id && item.actorUserId === admin.id));

  const settingResponse = await request('/settings', operatorToken, { method: 'PUT', body: JSON.stringify({ CONTACT_CENTER_MESSAGE: 'Olá {nome}, fixture.' }) });
  assert.equal(settingResponse.status, 200);
  assert.equal(await prisma.setting.findUnique({ where: { key: 'CONTACT_CENTER_MESSAGE' } }).then((row) => row?.value), 'Olá {nome}, fixture.');
});

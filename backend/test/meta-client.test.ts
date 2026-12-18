import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphCloudApiClient, MetaApiError, MockMetaCloudApiClient } from '../src/services/meta/cloud-api.client.js';

function jsonResponse(value: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

test('connection test only reads phone and template metadata', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const client = new GraphCloudApiClient('test-token', 'v26.0', async (input, init) => {
    calls.push({ url: String(input), init });
    return calls.length === 1
      ? jsonResponse({ id: 'phone-id', display_phone_number: '+55 11 99999-0000', verified_name: 'Conta Teste', status: 'CONNECTED' })
      : calls.length === 2
        ? jsonResponse({ data: [{ id: 'phone-id', display_phone_number: '+55 11 99999-0000', verified_name: 'Conta Teste', status: 'CONNECTED' }] })
        : calls.length === 3
          ? jsonResponse({ data: [] })
          : jsonResponse({ data: [{ name: 'lembrete_vencimento', language: 'pt_BR', status: 'APPROVED', category: 'UTILITY' }] });
  });
  const result = await client.testConnection('phone-id', 'waba-id');
  assert.equal(result.displayNumber, '+55 11 99999-0000');
  assert.equal(result.templates[0].status, 'APPROVED');
  assert.equal(result.associated, true);
  assert.equal(result.registered, true);
  assert.equal(result.numberStatus, 'CONNECTED');
  assert.equal(calls.length, 4);
  assert.ok(calls.every((call) => call.init?.method === undefined));
  assert.ok(calls.every((call) => (call.init?.headers as Record<string, string>).Authorization === 'Bearer test-token'));
  assert.ok(calls.every((call) => !call.url.includes('access_token')));
});

test('template send uses approved name, language and ordered text parameters', async () => {
  let requestBody: Record<string, any> | undefined;
  const client = new GraphCloudApiClient('test-token', 'v26.0', async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return jsonResponse({ messages: [{ id: 'wamid.test' }], contacts: [{ wa_id: '5511999990000' }] });
  });
  const result = await client.sendTemplate('phone-id', '5511999990000', 'aviso_vencido', 'pt_BR', [
    { type: 'body', parameters: [{ type: 'text', text: 'Nome' }, { type: 'text', text: '10,00' }] }
  ]);
  assert.equal(result.messageId, 'wamid.test');
  assert.equal(requestBody?.messaging_product, 'whatsapp');
  assert.equal(requestBody?.template.language.code, 'pt_BR');
  assert.equal(requestBody?.template.components[0].parameters[1].text, '10,00');
});

test('Graph errors map to Portuguese and preserve retry metadata without raw body', async () => {
  const client = new GraphCloudApiClient('test-token', 'v26.0', async () =>
    jsonResponse({ error: { code: 190, error_subcode: 463, message: 'sensitive provider detail' } }, 401, { 'Retry-After': '5' })
  );
  await assert.rejects(client.testConnection('phone-id', 'waba-id'), (error: unknown) => {
    assert.ok(error instanceof MetaApiError);
    assert.equal(error.code, 190);
    assert.equal(error.transient, false);
    assert.equal(error.retryAfterSeconds, 5);
    assert.match(error.userMessage, /token Meta/i);
    assert.doesNotMatch(error.message, /sensitive provider detail/);
    return true;
  });
});

test('mídia rejeita hosts arbitrários e limita tamanho baixado', async () => {
  let calls = 0;
  const client = new GraphCloudApiClient('test-token', 'v26.0', async () => {
    calls++;
    return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Length': '4' } });
  });
  await assert.rejects(client.downloadMedia('https://127.0.0.1/private'), /não permitido/);
  assert.equal(calls, 0);
  await assert.rejects(client.downloadMedia('https://lookaside.fbsbx.com/file', 3), /limite/);
  assert.equal(calls, 1);
});

test('cliente mock não acessa a rede', async () => {
  const client = new MockMetaCloudApiClient();
  const result = await client.sendText('phone-id', '5511999990000', 'mensagem fictícia');
  assert.match(result.messageId, /^wamid\.mock\./);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].operation, 'sendText');
});

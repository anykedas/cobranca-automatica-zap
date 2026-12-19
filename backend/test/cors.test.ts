import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

// Regressão: painel web no domínio definitivo recebia 500
// "Origem não autorizada pela política CORS" porque a allowlist
// não incluía a origem do próprio sistema (PUBLIC_BASE_URL).
process.env.PUBLIC_BASE_URL = 'https://cobranca.example.invalid';
process.env.CORS_ORIGINS = 'http://localhost:5173';

test('CORS permite a origem do próprio sistema e recusa estranha com 403', async (t) => {
  const { createApp } = await import('../src/app.js');
  const { prisma } = await import('../src/config/index.js');
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$disconnect();
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const login = (origin?: string) => fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify({ email: 'ninguem@example.invalid' })
  });

  const own = await login('https://cobranca.example.invalid');
  assert.equal(own.status, 400); // passou do CORS, caiu na validação
  assert.equal(own.headers.get('access-control-allow-origin'), 'https://cobranca.example.invalid');

  const stranger = await login('https://site-estranho.example.invalid');
  assert.equal(stranger.status, 403);

  const native = await login();
  assert.equal(native.status, 400); // app nativo não manda Origin
});

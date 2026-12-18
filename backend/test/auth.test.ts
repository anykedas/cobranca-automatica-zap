import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/index.js';

test('sessão Android renova token, revoga token anterior e detecta reutilização', async (t) => {
  if (process.env.RUN_AUTH_INTEGRATION !== 'true') {
    t.skip('Defina RUN_AUTH_INTEGRATION=true e use a base descartável auth_test.');
    return;
  }
  const email = 'mobile-auth-test@example.invalid';
  const user = await prisma.user.create({ data: {
    email, name: 'Fixture Android', role: 'OPERATOR', password: await bcrypt.hash('fixture-password-123', 4)
  } });
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/api/auth`;
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.authSession.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  const invalid = await fetch(`${baseUrl}/mobile/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'wrong-password' })
  });
  assert.equal(invalid.status, 401);
  const login = await fetch(`${baseUrl}/mobile/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'fixture-password-123' })
  });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('cache-control'), 'no-store');
  const first = await login.json() as { accessToken: string; refreshToken: string; expiresIn: number };
  assert.ok(first.accessToken);
  assert.equal(first.expiresIn, 900);
  assert.equal((await prisma.authSession.count({ where: { userId: user.id, refreshHash: first.refreshToken } })), 0, 'banco guarda somente o hash do refresh token');

  const me = await fetch(`${baseUrl}/me`, { headers: { Authorization: `Bearer ${first.accessToken}` } });
  assert.equal(me.status, 200);
  const rotated = await fetch(`${baseUrl}/mobile/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: first.refreshToken })
  });
  assert.equal(rotated.status, 200);
  const second = await rotated.json() as { accessToken: string; refreshToken: string };
  assert.notEqual(second.refreshToken, first.refreshToken);
  const oldAccess = await fetch(`${baseUrl}/me`, { headers: { Authorization: `Bearer ${first.accessToken}` } });
  assert.equal(oldAccess.status, 401);

  const reused = await fetch(`${baseUrl}/mobile/refresh`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: first.refreshToken })
  });
  assert.equal(reused.status, 401);
  const revokedFamilyAccess = await fetch(`${baseUrl}/me`, { headers: { Authorization: `Bearer ${second.accessToken}` } });
  assert.equal(revokedFamilyAccess.status, 401);
});

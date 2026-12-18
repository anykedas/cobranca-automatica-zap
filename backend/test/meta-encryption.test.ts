import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptMetaSecret, encryptMetaSecret, maskSecret } from '../src/services/meta/encryption.service.js';

test('segredos são cifrados e recuperados apenas com a chave correta', () => {
  const key = Buffer.alloc(32, 17);
  const value = 'token-de-teste-nao-real';
  const encrypted = encryptMetaSecret(value, 'account-test', 'ACCESS_TOKEN', key);
  assert.notEqual(encrypted.ciphertext, Buffer.from(value).toString('base64'));
  assert.notEqual(encrypted.nonce, Buffer.alloc(12).toString('base64'));
  assert.equal(decryptMetaSecret({ ...encrypted, accountId: 'account-test', type: 'ACCESS_TOKEN' }, key), value);
  assert.throws(() => decryptMetaSecret({ ...encrypted, accountId: 'account-other', type: 'ACCESS_TOKEN' }, key));
  assert.throws(() => decryptMetaSecret({ ...encrypted, accountId: 'account-test', type: 'ACCESS_TOKEN' }, Buffer.alloc(32, 18)));
});

test('segredo curto nunca é devolvido inteiro pela função de máscara', () => {
  assert.equal(maskSecret('abcd'), '••••');
  assert.equal(maskSecret('access-token-test'), '••••••test');
  assert.equal(maskSecret(null), null);
});

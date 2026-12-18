import test from 'node:test';
import assert from 'node:assert/strict';
import { MetaSecretType, SchedulerMode } from '@prisma/client';
import { config, prisma } from '../src/config/index.js';
import { decryptMetaSecret, encryptMetaSecret, type EncryptedSecretRecord } from '../src/services/meta/encryption.service.js';
import { rotateMetaEncryptionKey } from '../src/ops/rotate-meta-key.js';

test('reencrypts Meta secrets transactionally and forces simulation', async (t) => {
  if (process.env.RUN_KEY_ROTATION_INTEGRATION !== 'true') {
    t.skip('Defina RUN_KEY_ROTATION_INTEGRATION=true e use a base descartável rotation_test.');
    return;
  }

  const previousConfig = {
    key: config.metaConfigKey,
    version: config.metaConfigKeyVersion,
    previousKey: config.metaConfigKeyPrevious,
    previousVersion: config.metaConfigKeyPreviousVersion
  };
  const oldKey = Buffer.alloc(32, 7).toString('base64');
  const newKey = Buffer.alloc(32, 8).toString('base64');
  const actor = await prisma.user.create({ data: { email: `rotation-admin-${Date.now()}@example.invalid`, name: 'Fixture admin', role: 'ADMIN', password: 'not-a-login-secret' } });
  const account = await prisma.whatsAppAccount.create({ data: { scope: 'ONE', alias: 'Fixture ONE' } });

  try {
    config.metaConfigKey = oldKey;
    config.metaConfigKeyVersion = 1;
    config.metaConfigKeyPrevious = '';
    config.metaConfigKeyPreviousVersion = 0;
    const fixtures = [
      [MetaSecretType.ACCESS_TOKEN, 'fixture-access-token-never-real'],
      [MetaSecretType.APP_SECRET, 'fixture-app-secret-never-real'],
      [MetaSecretType.VERIFY_TOKEN, 'fixture-webhook-token-never-real']
    ] as const;
    for (const [type, value] of fixtures) {
      await prisma.metaSecret.create({ data: { accountId: account.id, type, ...encryptMetaSecret(value, account.id, type) } });
    }
    await prisma.metaConfig.create({
      data: {
        accountId: account.id,
        mode: SchedulerMode.ACTIVE,
        templates: {},
        testedAt: new Date(),
        testedTransport: 'live',
        webhookVerifiedAt: new Date()
      }
    });

    config.metaConfigKey = newKey;
    config.metaConfigKeyVersion = 2;
    config.metaConfigKeyPrevious = oldKey;
    config.metaConfigKeyPreviousVersion = 1;
    assert.equal(await rotateMetaEncryptionKey(actor.id), fixtures.length);

    const secrets = await prisma.metaSecret.findMany({ where: { accountId: account.id } });
    assert.equal(secrets.length, fixtures.length);
    assert.deepEqual(secrets.map((item) => item.keyVersion), [2, 2, 2]);
    assert.deepEqual(secrets.map((item) => decryptMetaSecret(item as EncryptedSecretRecord)).sort(), fixtures.map(([, value]) => value).sort());
    const meta = await prisma.metaConfig.findUniqueOrThrow({ where: { accountId: account.id } });
    assert.equal(meta.mode, SchedulerMode.SIMULATION);
    assert.equal(meta.testedAt, null);
    assert.equal(meta.webhookVerifiedAt, null);
    assert.equal((await prisma.metaAudit.findFirstOrThrow({ where: { accountId: account.id, action: 'ENCRYPTION_KEY_ROTATED' } })).actorId, actor.id);
  } finally {
    await prisma.metaAudit.deleteMany({ where: { accountId: account.id } });
    await prisma.metaSecret.deleteMany({ where: { accountId: account.id } });
    await prisma.metaConfig.deleteMany({ where: { accountId: account.id } });
    await prisma.whatsAppAccount.delete({ where: { id: account.id } });
    await prisma.user.delete({ where: { id: actor.id } });
    config.metaConfigKey = previousConfig.key;
    config.metaConfigKeyVersion = previousConfig.version;
    config.metaConfigKeyPrevious = previousConfig.previousKey;
    config.metaConfigKeyPreviousVersion = previousConfig.previousVersion;
    await prisma.$disconnect();
  }
});

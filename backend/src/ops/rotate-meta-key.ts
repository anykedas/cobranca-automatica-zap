import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { config, prisma } from '../config/index.js';
import { decryptMetaSecret, encryptMetaSecret, encryptionKeyForVersion, type EncryptedSecretRecord } from '../services/meta/encryption.service.js';

export async function rotateMetaEncryptionKey(actorId: string, db: PrismaClient = prisma): Promise<number> {
  if (!actorId) throw new Error('ADMIN_ACTOR_REQUIRED');
  if (!config.metaConfigKey || !config.metaConfigKeyPrevious || config.metaConfigKeyVersion === config.metaConfigKeyPreviousVersion) {
    throw new Error('CURRENT_AND_PREVIOUS_KEYS_REQUIRED');
  }

  encryptionKeyForVersion(config.metaConfigKeyVersion);
  encryptionKeyForVersion(config.metaConfigKeyPreviousVersion);
  const actor = await db.user.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
  if (!actor || actor.role !== 'ADMIN') throw new Error('ADMIN_ACTOR_INVALID');
  const account = await db.whatsAppAccount.findUnique({ where: { scope: 'ONE' }, select: { id: true } });
  if (!account) throw new Error('OFFICIAL_ACCOUNT_MISSING');

  const records = await db.metaSecret.findMany({ where: { accountId: account.id } });
  const rotated = records
    .filter((record) => record.keyVersion !== config.metaConfigKeyVersion)
    .map((record) => {
      if (record.keyVersion !== config.metaConfigKeyPreviousVersion) throw new Error('UNSUPPORTED_SECRET_KEY_VERSION');
      const plaintext = decryptMetaSecret(record as EncryptedSecretRecord);
      const encrypted = encryptMetaSecret(plaintext, record.accountId, record.type);
      if (encrypted.keyVersion !== config.metaConfigKeyVersion) throw new Error('NEW_KEY_VERSION_MISMATCH');
      return { id: record.id, encrypted };
    });

  await db.$transaction(async (tx) => {
    for (const item of rotated) {
      await tx.metaSecret.update({ where: { id: item.id }, data: item.encrypted });
    }
    const meta = await tx.metaConfig.findUnique({ where: { accountId: account.id } });
    if (meta) {
      await tx.metaConfig.update({
        where: { accountId: account.id },
        data: {
          version: meta.version + 1,
          mode: 'SIMULATION',
          testedVersion: null,
          testedTransport: null,
          testedAt: null,
          webhookVerifiedAt: null,
          updatedBy: actor.id
        }
      });
    }
    await tx.metaAudit.create({
      data: {
        accountId: account.id,
        actorId: actor.id,
        action: 'ENCRYPTION_KEY_ROTATED',
        fields: ['ciphertext', 'keyVersion'],
        result: `success:${rotated.length}`
      }
    });
  });

  return rotated.length;
}

async function main(): Promise<void> {
  try {
    const count = await rotateMetaEncryptionKey(process.argv[2] || '');
    console.log(`Rotação concluída. ${count} segredo(s) recriptografado(s); modo alterado para simulação.`);
  } catch {
    console.error('Rotação não concluída. Os valores secretos não foram impressos. Confira a chave, o administrador e o banco antes de tentar novamente.');
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && /^rotate-meta-key\.(ts|js)$/.test(path.basename(process.argv[1]))) void main();

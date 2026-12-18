import { randomBytes } from 'node:crypto';
import { MetaSecretType, Prisma } from '@prisma/client';
import { config, prisma } from '../../config/index.js';
import { decryptMetaSecret, encryptMetaSecret, maskSecret, type EncryptedSecretRecord } from './encryption.service.js';
import { createMetaCloudClient } from './cloud-api.client.js';
import { DEFAULT_META_TEMPLATES } from './templates.js';

export interface SaveMetaConfiguration {
  phoneNumberId: string;
  wabaId: string;
  displayNumber?: string | null;
  alias?: string;
  accessToken?: string;
  appSecret?: string;
  verifyToken?: string;
  templates: Record<string, unknown>;
}

const SECRET_FIELDS: Array<{ property: keyof SaveMetaConfiguration; type: MetaSecretType }> = [
  { property: 'accessToken', type: 'ACCESS_TOKEN' },
  { property: 'appSecret', type: 'APP_SECRET' },
  { property: 'verifyToken', type: 'VERIFY_TOKEN' }
];

async function getAccount() {
  return prisma.whatsAppAccount.upsert({
    where: { scope: 'ONE' },
    update: {},
    create: { scope: 'ONE', alias: 'Número oficial', active: false }
  });
}

export class MetaConfigurationService {
  async getPublicConfiguration() {
    const account = await getAccount();
    const [meta, secrets] = await Promise.all([
      prisma.metaConfig.findUnique({ where: { accountId: account.id } }),
      prisma.metaSecret.findMany({ where: { accountId: account.id } })
    ]);
    const secretByType = new Map(secrets.map((secret) => [secret.type, secret]));
    const publicSecret = (type: MetaSecretType) => {
      const saved = secretByType.get(type);
      if (!saved) return { configured: false, masked: null };
      try {
        return { configured: true, masked: maskSecret(decryptMetaSecret(saved as EncryptedSecretRecord)) };
      } catch {
        return { configured: true, masked: '••••••••', unavailable: true };
      }
    };
    return {
      account: {
        phoneNumberId: account.phoneNumberId,
        wabaId: account.wabaId,
        displayNumber: account.displayNumber,
        alias: account.alias,
        active: account.active,
        pilotAt: account.pilotAt
      },
      version: meta?.version ?? 0,
      mode: meta?.mode ?? 'SIMULATION',
      templates: meta?.templates ?? DEFAULT_META_TEMPLATES,
      testedVersion: meta?.testedVersion ?? null,
      testedAt: meta?.testedAt ?? null,
      webhookVerifiedAt: meta?.webhookVerifiedAt ?? null,
      secrets: {
        accessToken: publicSecret(MetaSecretType.ACCESS_TOKEN),
        appSecret: publicSecret(MetaSecretType.APP_SECRET),
        verifyToken: publicSecret(MetaSecretType.VERIFY_TOKEN)
      },
      graphVersion: config.metaGraphVersion
    };
  }

  async saveConfiguration(input: SaveMetaConfiguration, actorId: string) {
    const account = await getAccount();
    const secretsToSave = SECRET_FIELDS.filter(({ property }) => typeof input[property] === 'string' && String(input[property]).trim().length > 0)
      .map(({ property, type }) => ({
        type,
        encrypted: encryptMetaSecret(String(input[property]).trim(), account.id, type)
      }));
    const fields = [
      'phoneNumberId', 'wabaId', 'displayNumber', 'alias', 'templates',
      ...secretsToSave.map(({ type }) => type.toLowerCase())
    ];
    const result = await prisma.$transaction(async (tx) => {
      await tx.whatsAppAccount.update({
        where: { id: account.id },
        data: {
          phoneNumberId: input.phoneNumberId,
          wabaId: input.wabaId,
          displayNumber: input.displayNumber || null,
          alias: input.alias || 'Número oficial'
        }
      });

      for (const { type, encrypted } of secretsToSave) {
        await tx.metaSecret.upsert({
          where: { accountId_type: { accountId: account.id, type } },
          update: encrypted,
          create: { accountId: account.id, type, ...encrypted }
        });
      }

      const current = await tx.metaConfig.findUnique({ where: { accountId: account.id } });
      const version = (current?.version ?? 0) + 1;
      const meta = await tx.metaConfig.upsert({
        where: { accountId: account.id },
        update: {
          version, mode: 'SIMULATION', templates: input.templates as Prisma.InputJsonValue,
          testedVersion: null, testedAt: null, updatedBy: actorId
        },
        create: {
          accountId: account.id, version, mode: 'SIMULATION',
          templates: input.templates as Prisma.InputJsonValue, updatedBy: actorId
        }
      });
      await tx.metaAudit.create({ data: { accountId: account.id, actorId, action: 'CONFIGURATION_SAVED', fields, result: 'success' } });
      return { version: meta.version, mode: meta.mode };
    });
    return result;
  }

  async generateVerifyToken(): Promise<string> {
    return randomBytes(32).toString('base64url');
  }

  async testConnection(actorId: string) {
    const account = await getAccount();
    const meta = await prisma.metaConfig.findUnique({ where: { accountId: account.id } });
    const secrets = await prisma.metaSecret.findMany({ where: { accountId: account.id } });
    const tokenRecord = secrets.find((secret) => secret.type === MetaSecretType.ACCESS_TOKEN);
    if (!meta || !account.phoneNumberId || !account.wabaId || !tokenRecord) {
      throw new Error('Salve o token de acesso, o ID do número e o ID da WABA antes de testar.');
    }
    const transport = config.metaTransport;
    try {
      const token = decryptMetaSecret(tokenRecord as EncryptedSecretRecord);
      const client = createMetaCloudClient(token);
      const result = await client.testConnection(account.phoneNumberId, account.wabaId);
      if (transport === 'mock') {
        await prisma.metaAudit.create({
          data: { accountId: account.id, actorId, action: 'CONNECTION_TEST', fields: ['phoneNumberId', 'wabaId'], result: 'mock' }
        });
        return { ok: false, simulated: true, message: 'Teste em simulação. Nenhuma conexão foi feita à Meta e os dados não foram validados.' };
      }
      const now = new Date();
      await prisma.$transaction([
        prisma.metaConfig.update({ where: { accountId: account.id }, data: { testedVersion: meta.version, testedTransport: transport, testedAt: now } }),
        prisma.metaAudit.create({
          data: { accountId: account.id, actorId, action: 'CONNECTION_TEST', fields: ['phoneNumberId', 'wabaId', 'accessToken'], result: 'success' }
        })
      ]);
      return { ok: true, simulated: false, message: 'Conexão validada. Nenhuma mensagem foi enviada.', displayNumber: result.displayNumber, verifiedName: result.verifiedName, templates: result.templates };
    } catch (error) {
      const resultText = error instanceof Error && error.name === 'MetaApiError' ? 'meta_api_error' : 'configuration_error';
      await prisma.metaAudit.create({
        data: { accountId: account.id, actorId, action: 'CONNECTION_TEST', fields: ['phoneNumberId', 'wabaId', 'accessToken'], result: resultText }
      });
      throw error;
    }
  }
}

export const metaConfigurationService = new MetaConfigurationService();

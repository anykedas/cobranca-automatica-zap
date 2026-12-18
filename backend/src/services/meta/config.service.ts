import { randomBytes } from 'node:crypto';
import { MetaSecretType, Prisma, SchedulerMode } from '@prisma/client';
import { config, prisma } from '../../config/index.js';
import { decryptMetaSecret, encryptMetaSecret, maskSecret, type EncryptedSecretRecord } from './encryption.service.js';
import { createMetaCloudClient } from './cloud-api.client.js';
import { DEFAULT_META_TEMPLATES } from './templates.js';

function normalizeTemplatesForSave(templates: Record<string, unknown>): Prisma.InputJsonObject {
  const safe: Record<string, unknown> = {};
  for (const key of ['lembrete_vencimento', 'aviso_vencido', 'retomada_contato', 'aviso_novo_numero']) {
    const input = templates[key];
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`Defina o nome e o idioma do modelo ${key}.`);
    const entry = input as Record<string, unknown>;
    if (typeof entry.name !== 'string' || !/^[a-z][a-z0-9_]{1,511}$/.test(entry.name) || typeof entry.language !== 'string' || !/^[a-z]{2}_[A-Z]{2}$/.test(entry.language)) {
      throw new Error(`O modelo ${key} precisa de nome e idioma válidos.`);
    }
    const base = DEFAULT_META_TEMPLATES[key]!;
    safe[key] = { name: entry.name, language: entry.language, category: 'UTILITY', purpose: base.purpose, parameters: base.parameters, approved: false, status: 'NOT_TESTED' };
  }
  return safe as Prisma.InputJsonObject;
}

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
          alias: input.alias || 'Número oficial',
          active: false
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
          version, mode: 'SIMULATION', templates: normalizeTemplatesForSave(input.templates),
          testedVersion: null, testedTransport: null, testedAt: null, webhookVerifiedAt: null, updatedBy: actorId
        },
        create: {
          accountId: account.id, version, mode: 'SIMULATION',
          templates: normalizeTemplatesForSave(input.templates), updatedBy: actorId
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

  async generateAndSaveVerifyToken(actorId: string) {
    const account = await getAccount();
    const token = await this.generateVerifyToken();
    const encrypted = encryptMetaSecret(token, account.id, MetaSecretType.VERIFY_TOKEN);
    await prisma.$transaction(async (tx) => {
      await tx.metaSecret.upsert({
        where: { accountId_type: { accountId: account.id, type: MetaSecretType.VERIFY_TOKEN } },
        update: encrypted,
        create: { accountId: account.id, type: MetaSecretType.VERIFY_TOKEN, ...encrypted }
      });
      const current = await tx.metaConfig.findUnique({ where: { accountId: account.id } });
      const version = (current?.version ?? 0) + 1;
      await tx.metaConfig.upsert({
        where: { accountId: account.id },
        update: { version, mode: SchedulerMode.SIMULATION, testedVersion: null, testedAt: null, webhookVerifiedAt: null, updatedBy: actorId },
        create: { accountId: account.id, version, mode: SchedulerMode.SIMULATION, templates: DEFAULT_META_TEMPLATES as unknown as Prisma.InputJsonObject, updatedBy: actorId }
      });
      await tx.metaAudit.create({ data: { accountId: account.id, actorId, action: 'VERIFY_TOKEN_GENERATED', fields: ['verifyToken'], result: 'success' } });
    });
    return { token, webhookUrl: config.publicBaseUrl ? new URL('/webhooks/whatsapp', config.publicBaseUrl).toString() : null };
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
      const configuredTemplates = (meta.templates && typeof meta.templates === 'object' ? meta.templates : {}) as Record<string, unknown>;
      const updatedTemplates: Record<string, unknown> = { ...configuredTemplates };
      const templateResults = Object.entries(configuredTemplates).map(([key, value]) => {
        const configured = value && typeof value === 'object' ? value as Record<string, unknown> : {};
        const found = result.templates.find((item) => item.name === configured.name && item.language === configured.language);
        const approved = Boolean(found && found.status === 'APPROVED' && found.category === 'UTILITY');
        updatedTemplates[key] = { ...configured, approved, status: found?.status || 'NOT_FOUND', category: found?.category || null };
        return { key, name: configured.name, language: configured.language, approved, status: found?.status || 'NOT_FOUND', category: found?.category || null };
      });
      const enabledCount = await prisma.$transaction(async (tx) => {
        await tx.whatsAppAccount.update({ where: { id: account.id }, data: { displayNumber: result.displayNumber, active: result.associated && result.registered && result.numberStatus === 'CONNECTED' } });
        await tx.metaConfig.update({ where: { accountId: account.id }, data: { testedVersion: meta.version, testedTransport: transport, testedAt: now, templates: updatedTemplates as Prisma.InputJsonValue } });
        await tx.metaAudit.create({
          data: { accountId: account.id, actorId, action: 'CONNECTION_TEST', fields: ['phoneNumberId', 'wabaId', 'accessToken'], result: templateResults.every((item) => item.approved) ? 'success' : 'connection_valid_templates_pending' }
        });
        if (!result.associated || !result.registered || result.numberStatus !== 'CONNECTED') return 0;
        const activated = await tx.customer.updateMany({ where: { originNumber: 'ONE', channel: 'MANUAL' }, data: { channel: 'OFFICIAL' } });
        return activated.count;
      });
      const approvedCount = templateResults.filter((item) => item.approved).length;
      return {
        ok: true, simulated: false,
        message: `Conexão validada. Nenhuma mensagem foi enviada. ${approvedCount} de ${templateResults.length} modelos de utilidade estão aprovados e no idioma configurado.${result.numberStatus === 'CONNECTED' ? ` ${enabledCount} contatos do número 1 foram habilitados no canal oficial.` : ' O número ainda não aparece como CONNECTED; envio permanece bloqueado.'}`,
        displayNumber: result.displayNumber, verifiedName: result.verifiedName, associated: result.associated,
        registered: result.registered, numberStatus: result.numberStatus, templates: templateResults
      };
    } catch (error) {
      const resultText = error instanceof Error && error.name === 'MetaApiError' ? 'meta_api_error' : 'configuration_error';
      await prisma.metaAudit.create({
        data: { accountId: account.id, actorId, action: 'CONNECTION_TEST', fields: ['phoneNumberId', 'wabaId', 'accessToken'], result: resultText }
      });
      throw error;
    }
  }

  async setMode(mode: SchedulerMode, actorId: string) {
    const account = await getAccount();
    const meta = await prisma.metaConfig.findUnique({ where: { accountId: account.id } });
    const secrets = await prisma.metaSecret.findMany({ where: { accountId: account.id }, select: { type: true } });
    const has = (type: MetaSecretType) => secrets.some((item) => item.type === type);
    const templates = (meta?.templates && typeof meta.templates === 'object' ? meta.templates : {}) as Record<string, any>;
    const missing: string[] = [];
    if (mode === SchedulerMode.ACTIVE) {
      if (!config.metaBillingEligible) missing.push('elegibilidade oficial da Meta ainda não confirmada');
      if (!account.active || !account.phoneNumberId || !account.wabaId) missing.push('número oficial não validado');
      if (!meta || !meta.testedAt || meta.testedTransport !== 'live' || meta.testedVersion !== meta.version) missing.push('conexão live ainda não testada nesta versão');
      if (!config.metaConfigKey) missing.push('chave de criptografia do servidor ausente');
      if (!has(MetaSecretType.ACCESS_TOKEN) || !has(MetaSecretType.APP_SECRET) || !has(MetaSecretType.VERIFY_TOKEN)) missing.push('credenciais do webhook/API incompletas');
      if (!meta?.webhookVerifiedAt) missing.push('webhook ainda não verificado pela Meta');
      if (['lembrete_vencimento', 'aviso_vencido'].some((key) => templates[key]?.approved !== true || templates[key]?.category !== 'UTILITY')) missing.push('modelos D-1/D+1 de utilidade não aprovados');
    }
    if (missing.length) {
      await prisma.metaAudit.create({ data: { accountId: account.id, actorId, action: 'MODE_CHANGE_BLOCKED', fields: ['mode'], result: missing.join('; ').slice(0, 250) } });
      throw new Error(`Envio ativo bloqueado: ${missing.join('; ')}.`);
    }
    const saved = await prisma.metaConfig.upsert({
      where: { accountId: account.id },
      update: { mode, updatedBy: actorId },
      create: { accountId: account.id, mode, templates: DEFAULT_META_TEMPLATES as unknown as Prisma.InputJsonObject, updatedBy: actorId }
    });
    await prisma.metaAudit.create({ data: { accountId: account.id, actorId, action: 'MODE_CHANGED', fields: ['mode'], result: mode.toLowerCase() } });
    return { mode: saved.mode };
  }

  async getAudit(limit = 50) {
    const account = await getAccount();
    return prisma.metaAudit.findMany({
      where: { accountId: account.id }, take: Math.min(100, Math.max(1, limit)), orderBy: { createdAt: 'desc' },
      select: { id: true, actorId: true, actor: { select: { name: true, email: true } }, action: true, fields: true, result: true, createdAt: true }
    });
  }
}

export const metaConfigurationService = new MetaConfigurationService();

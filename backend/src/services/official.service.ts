import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { CustomerMigrationStatus, MetaSecretType, Prisma, PrismaClient } from '@prisma/client';
import { config, prisma } from '../config/index.js';
import { normalizeDateToNoonUtc } from '../utils/date.util.js';
import { saoPauloMonthRange } from '../utils/date.util.js';
import { normalizeDispatchPhone, saoPauloDateKey, shiftBusinessDate } from './billing-dispatch.service.js';
import { createMetaCloudClient, MetaApiError, type MetaCloudClient } from './meta/cloud-api.client.js';
import { decryptMetaSecret, type EncryptedSecretRecord } from './meta/encryption.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWED_UPLOADS = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/aac', 'audio/amr',
  'audio/mpeg', 'audio/ogg', 'application/pdf', 'text/plain'
]);
const MAX_UPLOAD = 8 * 1024 * 1024;
type JsonRecord = Record<string, unknown>;

export class OfficialApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'OfficialApiError';
  }
}

function record(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

function visibleConversation(conversation: any) {
  const lastMessage = conversation.messages?.[0] ?? null;
  return {
    id: conversation.id,
    customer: conversation.customer ? { id: conversation.customer.id, name: conversation.customer.name, originNumber: conversation.customer.originNumber, migrationStatus: conversation.customer.migrationStatus } : null,
    phone: conversation.phone,
    lastMessageAt: conversation.lastMessageAt,
    windowExpiresAt: conversation.windowExpiresAt,
    windowOpen: Boolean(conversation.windowExpiresAt && conversation.windowExpiresAt > new Date()),
    unreadCount: conversation.unreadCount,
    pendingReply: conversation.pendingReply,
    status: conversation.status,
    lastMessage
  };
}

async function officialAccount(db: PrismaClient = prisma) {
  const account = await db.whatsAppAccount.findUnique({
    where: { scope: 'ONE' },
    include: { secrets: true, metaConfig: true }
  });
  if (!account) throw new OfficialApiError(503, 'OFFICIAL_ACCOUNT_MISSING', 'O número oficial ainda não está configurado.');
  return account;
}

async function sendContext(db: PrismaClient = prisma, clientFactory: (token: string) => MetaCloudClient = (token) => createMetaCloudClient(token)) {
  const account = await officialAccount(db);
  if (config.nodeEnv === 'production' && config.metaTransport === 'live' && !config.metaBillingEligible) {
    throw new OfficialApiError(503, 'META_POLICY_NOT_CONFIRMED', 'O envio pela Meta está bloqueado até a confirmação documentada de elegibilidade deste uso.');
  }
  if (config.metaTransport === 'mock' && config.nodeEnv !== 'production') {
    return { account, client: clientFactory('mock'), phoneNumberId: account.phoneNumberId || 'mock-phone-id' };
  }
  if (!account.active || !account.phoneNumberId || !account.metaConfig) {
    throw new OfficialApiError(503, 'OFFICIAL_ACCOUNT_INACTIVE', 'O número oficial ainda não está ativo na Meta.');
  }
  const token = account.secrets.find((secret) => secret.type === MetaSecretType.ACCESS_TOKEN);
  if (!token) throw new OfficialApiError(503, 'ACCESS_TOKEN_MISSING', 'O token de acesso Meta não foi configurado.');
  try {
    return { account, client: clientFactory(decryptMetaSecret(token as EncryptedSecretRecord)), phoneNumberId: account.phoneNumberId };
  } catch {
    throw new OfficialApiError(503, 'ACCESS_TOKEN_UNAVAILABLE', 'Não foi possível usar o token Meta. Confira a chave de criptografia no servidor.');
  }
}

async function getConversation(conversationId: string, db: PrismaClient = prisma) {
  const account = await officialAccount(db);
  const conversation = await db.conversation.findFirst({ where: { id: conversationId, accountId: account.id } });
  if (!conversation) throw new OfficialApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
  return { account, conversation };
}

export class OfficialService {
  async listApprovedTemplates() {
    const account = await officialAccount();
    const templates = record(account.metaConfig?.templates) ?? {};
    return { templates: Object.entries(templates).flatMap(([key, value]) => {
      const entry = record(value);
      if (!entry || entry.approved !== true || entry.category !== 'UTILITY' || typeof entry.name !== 'string' || typeof entry.language !== 'string') return [];
      return [{ key, name: entry.name, language: entry.language, purpose: String(entry.purpose || ''), parameters: Array.isArray(entry.parameters) ? entry.parameters.map(String) : [] }];
    }) };
  }

  async listConversations(input: { search?: string; unread?: boolean; pending?: boolean; cursor?: string; limit?: number }) {
    const account = await officialAccount();
    const take = Math.min(50, Math.max(1, input.limit || 25));
    const where: Prisma.ConversationWhereInput = {
      accountId: account.id,
      ...(input.unread ? { unreadCount: { gt: 0 } } : {}),
      ...(input.pending ? { pendingReply: true } : {})
    };
    if (input.search?.trim()) {
      const term = input.search.trim();
      where.OR = [
        { phone: { contains: term.replace(/\D/g, '') || term } },
        { customer: { name: { contains: term, mode: 'insensitive' } } }
      ];
    }
    const rows = await prisma.conversation.findMany({
      where, take: take + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      include: { customer: { select: { id: true, name: true, originNumber: true, migrationStatus: true } }, messages: { take: 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, direction: true, kind: true, body: true, status: true, createdAt: true } } }
    });
    const hasMore = rows.length > take;
    const items = rows.slice(0, take).map(visibleConversation);
    return { conversations: items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null };
  }

  async getMessages(conversationId: string, cursor?: string, limit = 50) {
    const { conversation } = await getConversation(conversationId);
    const take = Math.min(100, Math.max(1, limit));
    const rows = await prisma.officialMessage.findMany({
      where: { conversationId: conversation.id }, take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });
    const hasMore = rows.length > take;
    const messages = rows.slice(0, take);
    return { messages, nextCursor: hasMore ? messages.at(-1)?.id ?? null : null, windowExpiresAt: conversation.windowExpiresAt, windowOpen: Boolean(conversation.windowExpiresAt && conversation.windowExpiresAt > new Date()), pendingReply: conversation.pendingReply };
  }

  async openConversation(customerId: string) {
    const account = await officialAccount();
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new OfficialApiError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    if (customer.originNumber === 'UNKNOWN') throw new OfficialApiError(409, 'ORIGIN_REVIEW_REQUIRED', 'Confirme a origem deste contato antes de abrir uma conversa pelo número oficial.');
    if (customer.originNumber === 'TWO' && customer.channel === 'MANUAL') throw new OfficialApiError(409, 'MIGRATION_REQUIRED', 'Este contato continua no número 2 manual. Inicie a migração individual para o número oficial primeiro.');
    const phone = normalizeDispatchPhone(customer.phone);
    if (!phone) throw new OfficialApiError(422, 'PHONE_INVALID', 'O telefone deste contato precisa ser revisado antes de iniciar uma conversa.');
    const conversation = await prisma.conversation.upsert({
      where: { accountId_peerWaId: { accountId: account.id, peerWaId: phone } },
      update: { customerId: customer.id, phone, status: 'OPEN' },
      create: { accountId: account.id, customerId: customer.id, peerWaId: phone, phone, status: 'OPEN' },
      include: { customer: { select: { id: true, name: true, originNumber: true, migrationStatus: true } } }
    });
    return { conversation: visibleConversation(conversation), openedWithoutSending: true };
  }

  async markRead(conversationId: string, messageId?: string) {
    const { conversation } = await getConversation(conversationId);
    let lastReadMessageId = messageId ?? null;
    if (lastReadMessageId) {
      const message = await prisma.officialMessage.findFirst({ where: { id: lastReadMessageId, conversationId: conversation.id, direction: 'INBOUND' }, select: { id: true } });
      if (!message) throw new OfficialApiError(422, 'MESSAGE_INVALID', 'A mensagem indicada não pertence a esta conversa.');
    } else {
      const latest = await prisma.officialMessage.findFirst({ where: { conversationId: conversation.id, direction: 'INBOUND' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      lastReadMessageId = latest?.id ?? null;
    }
    const updated = await prisma.conversation.update({ where: { id: conversation.id }, data: { unreadCount: 0, lastReadMessageId } });
    return { unreadCount: updated.unreadCount, lastReadMessageId: updated.lastReadMessageId };
  }

  async sendMessage(input: {
    userId: string; conversationId: string; clientRequestId: string;
    kind: 'TEXT' | 'MEDIA' | 'TEMPLATE'; text?: string; caption?: string; mediaId?: string;
    templateName?: string; parameters?: string[];
  }, db: PrismaClient = prisma, clientFactory?: (token: string) => MetaCloudClient) {
    const { account, conversation } = await getConversation(input.conversationId, db);
    const existing = await db.officialMessage.findUnique({ where: { accountId_clientRequestId: { accountId: account.id, clientRequestId: input.clientRequestId } } });
    if (existing) {
      const same = existing.authorUserId === input.userId && existing.kind === input.kind && existing.body === (input.kind === 'TEXT' ? input.text : input.kind === 'MEDIA' ? input.caption ?? null : null) && existing.mediaId === (input.kind === 'MEDIA' ? input.mediaId : null) && existing.templateName === (input.kind === 'TEMPLATE' ? input.templateName : null);
      if (!same) throw new OfficialApiError(409, 'REQUEST_ID_REUSED', 'Este identificador já foi usado com outro conteúdo.');
      return { message: existing, duplicate: true };
    }
    const now = new Date();
    if ((input.kind === 'TEXT' || input.kind === 'MEDIA') && (!conversation.lastInboundAt || now.getTime() >= conversation.lastInboundAt.getTime() + DAY_MS)) {
      throw new OfficialApiError(409, 'WINDOW_CLOSED', 'A janela de atendimento de 24 horas terminou. Escolha um modelo aprovado para continuar.');
    }

    let upload: { id: string; mimeType: string; size: number } | null = null;
    if (input.kind === 'MEDIA') {
      if (!input.mediaId) throw new OfficialApiError(422, 'MEDIA_REQUIRED', 'Escolha um arquivo enviado antes de enviar a mensagem.');
      const found = await db.uploadedMedia.findFirst({
        where: { providerMediaId: input.mediaId, accountId: account.id, userId: input.userId, usedAt: null, expiresAt: { gt: now } },
        select: { id: true, mimeType: true, size: true }
      });
      if (!found) throw new OfficialApiError(422, 'MEDIA_NOT_AVAILABLE', 'O arquivo expirou ou não foi enviado por este usuário. Envie-o novamente.');
      upload = found;
    }

    let template: { name: string; language: string; approved: boolean; parameters: string[] } | null = null;
    if (input.kind === 'TEMPLATE') {
      const configured = record(account.metaConfig?.templates);
      const entry = record(configured?.[input.templateName || '']);
      if (!entry || entry.approved !== true || typeof entry.name !== 'string' || typeof entry.language !== 'string') {
        throw new OfficialApiError(422, 'TEMPLATE_NOT_APPROVED', 'O modelo selecionado não está aprovado na Meta.');
      }
      const parameters = Array.isArray(entry.parameters) ? entry.parameters : [];
      if (!Array.isArray(input.parameters) || input.parameters.length !== parameters.length || input.parameters.some((value) => !value.trim() || value.length > 1024)) {
        throw new OfficialApiError(422, 'TEMPLATE_PARAMETERS_INVALID', 'Preencha todos os campos do modelo antes de enviar.');
      }
      template = { name: entry.name, language: entry.language, approved: true, parameters: parameters as string[] };
    }

    const body = input.kind === 'TEXT' ? input.text! : input.kind === 'MEDIA' ? input.caption?.trim() || null : null;
    const message = await db.officialMessage.create({
      data: {
        accountId: account.id, conversationId: conversation.id, direction: 'OUTBOUND', kind: input.kind,
        status: 'SENDING', body, mediaId: input.kind === 'MEDIA' ? input.mediaId : null,
        mediaMimeType: upload?.mimeType, mediaSize: upload?.size, templateName: template?.name,
        clientRequestId: input.clientRequestId, authorUserId: input.userId
      }
    });
    if (upload) await db.uploadedMedia.update({ where: { id: upload.id }, data: { usedAt: now } });

    try {
      const context = await sendContext(db, clientFactory);
      let result: { messageId: string; recipientId?: string };
      if (input.kind === 'TEXT') result = await context.client.sendText(context.phoneNumberId, conversation.peerWaId, input.text!.trim());
      else if (input.kind === 'MEDIA') result = await context.client.sendMedia(context.phoneNumberId, conversation.peerWaId, input.mediaId!, upload!.mimeType, body ?? undefined);
      else result = await context.client.sendTemplate(context.phoneNumberId, conversation.peerWaId, template!.name, template!.language, [
        { type: 'body', parameters: input.parameters!.map((text) => ({ type: 'text' as const, text })) }
      ]);
      const updated = await db.$transaction([
        db.officialMessage.update({ where: { id: message.id }, data: { status: 'SENT', wamid: result.messageId, sentAt: now } }),
        db.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now, pendingReply: false } })
      ]);
      return { message: updated[0], duplicate: false };
    } catch (error) {
      const ambiguous = error instanceof MetaApiError && error.ambiguous;
      await db.officialMessage.update({
        where: { id: message.id },
        data: {
          status: ambiguous ? 'UNKNOWN' : 'FAILED',
          errorCode: error instanceof MetaApiError ? String(error.code ?? '') : error instanceof OfficialApiError ? error.code : 'SEND_FAILED',
          errorMessage: error instanceof MetaApiError ? error.userMessage : error instanceof OfficialApiError ? error.message : 'Não foi possível enviar a mensagem.'
        }
      });
      if (error instanceof OfficialApiError) throw error;
      throw new OfficialApiError(502, ambiguous ? 'SEND_RESULT_UNKNOWN' : 'SEND_FAILED', error instanceof MetaApiError ? error.userMessage : 'Não foi possível enviar a mensagem.');
    }
  }

  async uploadMedia(userId: string, file: { buffer: Buffer; mimetype: string; size: number; originalname: string }, db: PrismaClient = prisma) {
    if (!ALLOWED_UPLOADS.has(file.mimetype)) throw new OfficialApiError(422, 'MEDIA_TYPE_NOT_ALLOWED', 'Este tipo de arquivo não pode ser enviado.');
    if (file.size <= 0 || file.size > MAX_UPLOAD) throw new OfficialApiError(413, 'MEDIA_TOO_LARGE', 'O arquivo precisa ter até 8 MiB.');
    const context = await sendContext(db);
    const ext = path.extname(file.originalname).slice(0, 12) || '.bin';
    const result = await context.client.uploadMedia(context.phoneNumberId, file.mimetype, file.buffer, `${randomUUID()}${ext}`);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await db.uploadedMedia.create({ data: {
      accountId: context.account.id, userId, providerMediaId: result.mediaId, mimeType: file.mimetype,
      size: file.size, expiresAt
    } });
    return { mediaId: result.mediaId, mimeType: file.mimetype, size: file.size, expiresAt };
  }

  async migrateCustomer(customerId: string, requestedBy: string, db: PrismaClient = prisma) {
    const account = await officialAccount(db);
    const customer = await db.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new OfficialApiError(404, 'CUSTOMER_NOT_FOUND', 'Cliente não encontrado.');
    if (customer.originNumber !== 'TWO' || customer.channel !== 'MANUAL') {
      throw new OfficialApiError(409, 'CUSTOMER_NOT_MIGRATABLE', 'A ação vale somente para clientes do número 2 que ainda estão no canal manual.');
    }
    const phone = normalizeDispatchPhone(customer.phone);
    if (!phone) throw new OfficialApiError(422, 'PHONE_INVALID', 'O telefone deste contato precisa ser revisado antes da migração.');
    const now = new Date();
    const existingConversation = await db.conversation.findUnique({
      where: { accountId_peerWaId: { accountId: account.id, peerWaId: phone } }
    });
    if (existingConversation?.customerId && existingConversation.customerId !== customerId) {
      throw new OfficialApiError(409, 'PHONE_LINKED_TO_OTHER_CUSTOMER', 'Este telefone já está ligado a outro cliente na caixa do Chip 1.');
    }
    const prior = await db.customerMigration.findUnique({ where: { customerId } });
    if (prior) {
      if (prior.status === CustomerMigrationStatus.PENDING || prior.status === CustomerMigrationStatus.SENT) {
        return {
          migration: prior, duplicate: true,
          ...(prior.status === CustomerMigrationStatus.SENT && existingConversation ? { conversationId: existingConversation.id, inWindow: Boolean(existingConversation.windowExpiresAt && existingConversation.windowExpiresAt > now) } : {})
        };
      }
      throw new OfficialApiError(409, 'MIGRATION_ALREADY_ATTEMPTED', 'Esta migração já teve uma tentativa. Confira o resultado antes de iniciar outro contato.');
    }
    if (existingConversation?.windowExpiresAt && existingConversation.windowExpiresAt > now) {
      const migration = await db.$transaction(async (tx) => {
        const saved = await tx.customerMigration.create({ data: { customerId, accountId: account.id, requestedBy, status: CustomerMigrationStatus.SENT, completedAt: now } });
        await tx.customer.update({ where: { id: customerId }, data: { channel: 'OFFICIAL', migrationStatus: CustomerMigrationStatus.SENT, migratedAt: now } });
        await tx.conversation.update({ where: { id: existingConversation.id }, data: { customerId, phone, status: 'OPEN' } });
        return saved;
      });
      return { migration, conversationId: existingConversation.id, inWindow: true, duplicate: false };
    }
    const configured = record(account.metaConfig?.templates);
    const templateEntry = record(configured?.aviso_novo_numero);
    if (!templateEntry || templateEntry.approved !== true || typeof templateEntry.name !== 'string' || typeof templateEntry.language !== 'string') {
      throw new OfficialApiError(422, 'TEMPLATE_NOT_APPROVED', 'O modelo de apresentação do número oficial ainda não está aprovado na Meta.');
    }
    const context = await sendContext(db);
    const companySetting = await db.setting.findUnique({ where: { key: 'COMPANY_NAME' }, select: { value: true } });
    const parameters = [customer.name.trim().split(/\s+/)[0] || customer.name.trim(), companySetting?.value.trim() || 'Nossa empresa'];
    const conversation = await db.conversation.upsert({
      where: { accountId_peerWaId: { accountId: account.id, peerWaId: phone } },
      update: { customerId, phone, status: 'OPEN' },
      create: { accountId: account.id, customerId, peerWaId: phone, phone, status: 'OPEN' }
    });
    const migration = await db.customerMigration.create({ data: { customerId, accountId: account.id, requestedBy, status: 'PENDING' } });
    await db.customer.update({ where: { id: customerId }, data: { migrationStatus: 'PENDING' } });
    const message = await db.officialMessage.create({
      data: {
        accountId: account.id, conversationId: conversation.id, direction: 'OUTBOUND', kind: 'TEMPLATE',
        status: 'SENDING', templateName: templateEntry.name, clientRequestId: `migration:${customerId}`,
        authorUserId: requestedBy
      }
    });
    await db.customerMigration.update({ where: { id: migration.id }, data: { messageId: message.id } });
    try {
      const result = await context.client.sendTemplate(context.phoneNumberId, phone, templateEntry.name, templateEntry.language, [
        { type: 'body', parameters: parameters.map((text) => ({ type: 'text' as const, text })) }
      ]);
      const sent = await db.$transaction([
        db.officialMessage.update({ where: { id: message.id }, data: { status: 'SENT', wamid: result.messageId, sentAt: now } }),
        db.customerMigration.findUniqueOrThrow({ where: { id: migration.id } })
      ]);
      await db.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: now } });
      return { migration: sent[1], message: sent[0], duplicate: false };
    } catch (error) {
      const ambiguous = error instanceof MetaApiError && error.ambiguous;
      await db.$transaction([
        db.officialMessage.update({
          where: { id: message.id }, data: {
            status: ambiguous ? 'UNKNOWN' : 'FAILED',
            errorCode: error instanceof MetaApiError ? String(error.code ?? '') : 'MIGRATION_SEND_FAILED',
            errorMessage: error instanceof MetaApiError ? error.userMessage : 'Não foi possível enviar a apresentação do número oficial.'
          }
        }),
        ...(ambiguous ? [] : [db.customerMigration.update({ where: { id: migration.id }, data: { status: 'FAILED', lastError: 'Falha confirmada ao enviar a apresentação.' } }),
          db.customer.update({ where: { id: customerId }, data: { migrationStatus: 'FAILED' } })])
      ]);
      if (error instanceof OfficialApiError) throw error;
      throw new OfficialApiError(ambiguous ? 502 : 502, ambiguous ? 'MIGRATION_RESULT_UNKNOWN' : 'MIGRATION_SEND_FAILED', error instanceof MetaApiError ? error.userMessage : 'Não foi possível enviar a apresentação do número oficial.');
    }
  }

  async readMedia(messageId: string, db: PrismaClient = prisma) {
    const account = await officialAccount(db);
    const message = await db.officialMessage.findFirst({ where: { id: messageId, accountId: account.id }, select: { mediaPath: true, mediaMimeType: true, mediaSize: true } });
    if (!message?.mediaPath) throw new OfficialApiError(404, 'MEDIA_NOT_FOUND', 'Arquivo não encontrado nesta conversa.');
    const root = path.resolve(config.mediaStorageDir);
    const resolved = path.resolve(root, message.mediaPath);
    if (path.dirname(resolved) !== root || path.basename(message.mediaPath) !== message.mediaPath) throw new OfficialApiError(404, 'MEDIA_NOT_FOUND', 'Arquivo não encontrado nesta conversa.');
    return { stream: createReadStream(resolved), mimeType: message.mediaMimeType || 'application/octet-stream', size: message.mediaSize };
  }

  async listDue(days: 7 | 30, includeOverdue: boolean) {
    const today = saoPauloDateKey(new Date());
    const end = shiftBusinessDate(today, days);
    const startDate = normalizeDateToNoonUtc(today);
    const endDate = normalizeDateToNoonUtc(end);
    const [upcoming, overdue] = await Promise.all([
      prisma.customer.findMany({ where: { status: 'ACTIVE', dueDate: { gte: startDate, lt: endDate } }, orderBy: { dueDate: 'asc' }, select: { id: true, name: true, phone: true, amount: true, dueDate: true, originNumber: true, channel: true, optOutAt: true } }),
      includeOverdue ? prisma.customer.findMany({ where: { status: 'ACTIVE', dueDate: { lt: startDate } }, orderBy: { dueDate: 'asc' }, select: { id: true, name: true, phone: true, amount: true, dueDate: true, originNumber: true, channel: true, optOutAt: true } }) : Promise.resolve([])
    ]);
    return { upcoming, overdue };
  }

  async report(month: string) {
    const match = month.match(/^(\d{4})-(\d{2})$/);
    if (!match) throw new OfficialApiError(422, 'MONTH_INVALID', 'Informe o mês no formato AAAA-MM.');
    const year = Number(match[1]); const monthNumber = Number(match[2]);
    if (monthNumber < 1 || monthNumber > 12) throw new OfficialApiError(422, 'MONTH_INVALID', 'Informe um mês válido.');
    const { start, end } = saoPauloMonthRange(year, monthNumber);
    const today = normalizeDateToNoonUtc(saoPauloDateKey(new Date()));
    const [customers, paymentAggregate, payments, dispatches, conversations] = await Promise.all([
      prisma.customer.findMany({ where: { status: 'ACTIVE' }, orderBy: { dueDate: 'asc' }, select: { id: true, name: true, phone: true, status: true, dueDate: true, amount: true, originNumber: true, channel: true } }),
      prisma.payment.aggregate({ where: { paidAt: { gte: start, lt: end } }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.payment.findMany({
        where: { paidAt: { gte: start, lt: end } }, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        include: { customer: { select: { id: true, name: true } }, recordedBy: { select: { name: true } } }
      }),
      prisma.billingDispatch.groupBy({ by: ['status', 'type'], _count: { _all: true }, where: { createdAt: { gte: start, lt: end } } }),
      prisma.conversation.count({ where: { pendingReply: true } })
    ]);
    const dueToday = customers.filter((item) => item.dueDate >= today && item.dueDate < normalizeDateToNoonUtc(shiftBusinessDate(saoPauloDateKey(new Date()), 1)));
    const overdueCustomers = customers.filter((item) => item.dueDate < today);
    return {
      month, upcoming: customers.filter((item) => item.dueDate >= start && item.dueDate < end).length,
      overdue: overdueCustomers.length, dueToday, overdueCustomers,
      openCustomers: customers,
      paidCount: paymentAggregate._count._all,
      payingCustomerCount: new Set(payments.map((item) => item.customerId)).size,
      paidAmount: paymentAggregate._sum.amount?.toFixed(2) ?? '0.00', paidPayments: payments,
      dispatches, pendingReplies: conversations
    };
  }
}

export const officialService = new OfficialService();

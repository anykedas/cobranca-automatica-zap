import { Prisma } from '@prisma/client';
import { prisma } from '../config/index.js';
import { CustomerStatus, RecurrenceType } from '../types/index.js';
import { startOfDay, endOfDay, addDays, isBefore } from 'date-fns';
import { normalizeDateToNoonUtc, formatDateToBr } from '../utils/date.util.js';

export interface CustomerFilterParams {
  search?: string;
  status?: CustomerStatus;
  dueFilter?: 'OVERDUE' | 'TODAY' | 'TOMORROW' | 'UPCOMING_3' | 'UPCOMING_7' | 'ALL';
  contactFilter?: 'AWAITING' | 'SENT_TODAY';
  whatsappId?: string;
  originNumber?: 'ONE' | 'TWO' | 'UNKNOWN';
  channel?: 'MANUAL' | 'OFFICIAL';
  page?: number;
  limit?: number;
}

export interface CreateCustomerDTO {
  name: string;
  phone: string;
  dueDate: string | Date;
  recurrence: RecurrenceType;
  amount?: number | null;
  whatsappId?: string | null;
  customMessage?: string | null;
  status?: CustomerStatus;
  notes?: string | null;
  originNumber?: 'ONE' | 'TWO' | 'UNKNOWN';
  channel?: 'MANUAL' | 'OFFICIAL';
}

export class DuplicateCustomerPhoneError extends Error {
  readonly status = 409;
  readonly code = 'DUPLICATE_PHONE';
  constructor() {
    super('Este telefone já está cadastrado. Consulte os dois chips e revise o cliente existente antes de criar outro.');
  }
}

export class CustomerService {
  /**
   * Lista clientes com filtros avançados, busca e paginação
   */
  async listCustomers(params: CustomerFilterParams) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.max(1, Number(params.limit) || 20);
    const skip = (page - 1) * limit;

    const where: any = {};

    // Filtro de busca textual por nome ou telefone
    if (params.search && params.search.trim() !== '') {
      const searchClean = params.search.trim();
      const phoneDigits = searchClean.replace(/\D/g, '');
      const hasLetters = /[a-zA-Z]/.test(searchClean);

      if (hasLetters) {
        // Se a busca contém letras (ex: "dr8grwvwbf", "p2 - 436", "class"), é busca por nome/identificador
        const words = searchClean.split(/[\s\-]+/).filter((w) => w.length > 0);
        if (words.length > 1) {
          where.OR = [
            { name: { contains: searchClean, mode: 'insensitive' } },
            {
              AND: words.map((w) => ({
                name: { contains: w, mode: 'insensitive' }
              }))
            }
          ];
        } else {
          where.name = { contains: searchClean, mode: 'insensitive' };
        }
      } else {
        // Se NÃO contém letras (ex: "997134555", "(11) 98888-7777", "8833613950554")
        const orConditions: any[] = [
          { name: { contains: searchClean, mode: 'insensitive' } }
        ];

        // Apenas pesquisa no telefone se tiver ao menos 4 dígitos para evitar que dígitos isolados tragam quase todos os clientes
        if (phoneDigits.length >= 4) {
          orConditions.push({ phone: { contains: phoneDigits } });
        }

        where.OR = orConditions;
      }
    }

    // Filtro de status
    if (params.status) {
      where.status = params.status;
    }

    // Filtro de WhatsApp responsável
    if (params.whatsappId) {
      where.whatsappId = params.whatsappId;
    }
    if (params.originNumber) where.originNumber = params.originNumber;
    if (params.channel) where.channel = params.channel;

    // Filtro de contato manual
    if (params.contactFilter === 'AWAITING') where.messages = { some: { status: 'OPENED' } };
    else if (params.contactFilter === 'SENT_TODAY') where.messages = { some: { status: 'SENT', sentAt: { gte: startOfDay(new Date()), lte: endOfDay(new Date()) } } };

    // Filtro de vencimento
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);

    if (params.dueFilter === 'OVERDUE') {
      where.dueDate = { lt: todayStart };
      where.status = 'ACTIVE';
    } else if (params.dueFilter === 'TODAY') {
      where.dueDate = {
        gte: todayStart,
        lte: todayEnd
      };
    } else if (params.dueFilter === 'TOMORROW') {
      where.dueDate = { gte: startOfDay(addDays(now, 1)), lte: endOfDay(addDays(now, 1)) };
      where.status = 'ACTIVE';
    } else if (params.dueFilter === 'UPCOMING_3') {
      where.dueDate = {
        gte: todayStart,
        lte: endOfDay(addDays(now, 3))
      };
    } else if (params.dueFilter === 'UPCOMING_7') {
      where.dueDate = {
        gte: todayStart,
        lte: endOfDay(addDays(now, 7))
      };
    }

    const [total, customers] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { dueDate: 'asc' },
        include: {
          whatsapp: {
            select: {
              id: true,
              name: true,
              status: true,
              phone: true
            }
          },
          payments: {
            take: 1,
            orderBy: { paidAt: 'desc' },
            include: { recordedBy: { select: { name: true } } }
          },
          messages: {
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              status: true,
              createdAt: true,
              stage: true
            }
          }
        }
      })
    ]);

    return {
      customers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * Obtém detalhes completos do cliente (histórico de pagamentos e mensagens)
   */
  async getCustomerById(id: string) {
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        whatsapp: true,
        payments: {
          orderBy: { paidAt: 'desc' }
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 50
        },
        billingLogs: {
          orderBy: { sentAt: 'desc' }
        }
      }
    });

    if (!customer) {
      throw new Error('Cliente não encontrado.');
    }

    return customer;
  }

  /**
   * Normaliza telefone (apenas números, adicionando DDI 55 se omitido em 10/11 dígitos brasileiros e preservando internacionais)
   */
  private normalizePhone(phone: string): string {
    let cleanPhone = String(phone || '').replace(/\D/g, '');

    // Caso A: Número dos EUA que recebeu o DDI 55 indevidamente
    if (cleanPhone.length === 13 && cleanPhone.startsWith('551') && cleanPhone[4] !== '9') {
      cleanPhone = cleanPhone.slice(2);
    }

    // Caso B: Número dos EUA/Canadá de 11 dígitos iniciando com 1 e área válida
    if (cleanPhone.length === 11 && cleanPhone.startsWith('1') && cleanPhone[2] !== '9') {
      return cleanPhone;
    }

    // Caso C: Número internacional que já possui DDI
    if (cleanPhone.length >= 11 && !cleanPhone.startsWith('55')) {
      if (cleanPhone.length === 11 && cleanPhone[2] === '9') {
        return `55${cleanPhone}`;
      }
      return cleanPhone;
    }

    // Caso D: Número nacional sem DDI de 10 dígitos (DDD + 8 dígitos)
    if (cleanPhone.length === 10 && !cleanPhone.startsWith('55')) {
      return `55${cleanPhone}`;
    }

    return cleanPhone;
  }

  private escapeCsvCell(value: unknown): string {
    let str = value === null || value === undefined ? '' : String(value);
    if (/^[\s]*[=+@-]/.test(str)) str = `'${str}`;
    if (/[;"\n\r]/.test(str) || /^\s|\s$/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  private escapePhoneCsvCell(value: unknown): string {
    const text = value === null || value === undefined ? '' : String(value);
    return this.escapeCsvCell(text ? `'${text}` : text);
  }

  private parseCsvRecords(content: string, delimiter: string): string[][] {
    const records: string[][] = [];
    let row: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < content.length; i++) {
      const char = content[i];

      if (inQuotes) {
        if (char === '"' && content[i + 1] === '"') {
          current += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          current += char;
        }
        continue;
      }

      if (char === '"') {
        inQuotes = true;
      } else if (char === delimiter) {
        row.push(current.trim());
        current = '';
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && content[i + 1] === '\n') i++;
        row.push(current.trim());
        if (row.some((cell) => cell.length > 0)) {
          records.push(row);
        }
        row = [];
        current = '';
      } else {
        current += char;
      }
    }

    row.push(current.trim());
    if (row.some((cell) => cell.length > 0)) {
      records.push(row);
    }

    return records;
  }

  private parseFlexibleDate(val: unknown): Date {
    return normalizeDateToNoonUtc(val as any);
  }

  private parseFlexibleAmount(val: unknown): number | null {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return isNaN(val) ? null : val;
    let cleaned = String(val).replace(/[R$\s]/g, '');
    if (cleaned.includes(',') && cleaned.includes('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(',', '.');
    }
    const num = Number(cleaned);
    return isNaN(num) ? null : num;
  }

  private normalizeRecurrence(val: unknown): RecurrenceType {
    const raw = String(val || 'MENSAL').trim().toUpperCase();
    if (raw === 'TRIMESTRAL' || raw === 'SEMESTRAL' || raw === 'ANUAL') {
      return raw;
    }
    return 'MENSAL';
  }

  private normalizeStatus(val: unknown): CustomerStatus {
    const raw = String(val || 'ACTIVE').trim().toUpperCase();
    if (raw === 'INACTIVE' || raw === 'INATIVO') {
      return 'INACTIVE';
    }
    return 'ACTIVE';
  }

  private parseImportRows(params: { rawContent?: string; format?: 'json' | 'csv'; contacts?: any[] }): Record<string, any>[] {
    if (Array.isArray(params.contacts)) {
      return params.contacts;
    }

    const raw = String(params.rawContent || '').replace(/^\uFEFF/, '').trim();
    if (!raw) {
      throw new Error('Arquivo de backup vazio ou inválido.');
    }

    const looksLikeJson = params.format === 'json' || raw.startsWith('{') || raw.startsWith('[');
    if (looksLikeJson) {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed?.contacts || parsed?.customers;
      if (!Array.isArray(list)) {
        throw new Error('Estrutura JSON inválida. Esperado uma lista em "contacts".');
      }
      return list;
    }

    const firstLine = raw.split(/\r?\n/)[0] || '';
    const delimiter = (firstLine.match(/;/g)?.length || 0) >= (firstLine.match(/,/g)?.length || 0) ? ';' : ',';
    const records = this.parseCsvRecords(raw, delimiter);
    if (records.length < 2) {
      throw new Error('A planilha CSV precisa ter cabeçalho e ao menos 1 linha de contato.');
    }

    const rawHeaders = records[0];
    const normalizedKeys = rawHeaders.map((h) =>
      h
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\s-]+/g, '_')
    );
    const hasExplicitPhone = normalizedKeys.some((k) => ['telefone', 'phone', 'celular', 'numero'].includes(k));

    const headerMap: Record<string, string> = {
      id: 'id',
      nome: 'name',
      name: 'name',
      cliente: 'name',
      telefone: 'phone',
      phone: 'phone',
      telefone_normalizado: 'normalizedPhone',
      celular: 'phone',
      numero: 'phone',
      whatsapp: hasExplicitPhone ? 'whatsappName' : 'phone',
      vencimento: 'dueDate',
      duedate: 'dueDate',
      data: 'dueDate',
      data_vencimento: 'dueDate',
      recorrencia: 'recurrence',
      recurrence: 'recurrence',
      plano: 'recurrence',
      valor: 'amount',
      amount: 'amount',
      mensalidade: 'amount',
      preco: 'amount',
      status: 'status',
      situacao: 'status',
      whatsapp_id: 'whatsappId',
      whatsappid: 'whatsappId',
      whatsapp_responsavel: 'whatsappName',
      whatsappname: 'whatsappName',
      dono_whatsapp: 'whatsappName',
      responsavel: 'whatsappName',
      mensagem_personalizada: 'customMessage',
      custommessage: 'customMessage',
      mensagem: 'customMessage',
      observacoes: 'notes',
      notes: 'notes',
      obs: 'notes',
      origem_numero: 'originNumber',
      originnumber: 'originNumber',
      canal: 'channel',
      channel: 'channel',
      status_migracao: 'migrationStatus',
      migrationstatus: 'migrationStatus',
      migrado_em: 'migratedAt',
      migratedat: 'migratedAt',
      opt_in_em: 'optInAt',
      optinat: 'optInAt',
      origem_opt_in: 'optInSource',
      optinsource: 'optInSource',
      opt_out_em: 'optOutAt',
      optoutat: 'optOutAt',
      origem_opt_out: 'optOutSource',
      optoutsource: 'optOutSource'
    };

    const mappedHeaders = normalizedKeys.map((key) => headerMap[key] || key);

    return records.slice(1).map((values) => {
      const row: Record<string, any> = {};
      mappedHeaders.forEach((field, idx) => {
        if (values[idx] !== undefined && values[idx] !== '') {
          const csvValue = values[idx];
          row[field] = (field === 'phone' || field === 'normalizedPhone') && /^'(?=[+\d])/.test(csvValue) ? csvValue.slice(1) : csvValue;
        }
      });
      return row;
    });
  }

  /**
   * Cadastra novo cliente
   */
  async createCustomer(data: CreateCustomerDTO, actorUserId: string, source = 'WEB') {
    // O contato manual não depende de uma instância WhatsApp cadastrada.
    const cleanPhone = this.normalizePhone(data.phone);
    if (cleanPhone.length < 10) {
      throw new Error('Número de telefone inválido. Informe DDD e número com DDI.');
    }

    const dueDate = normalizeDateToNoonUtc(data.dueDate);

    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cleanPhone})::bigint)`;
      const duplicate = await tx.customer.findFirst({
        where: { OR: [{ normalizedPhone: cleanPhone }, { phone: cleanPhone }] },
        select: { id: true, name: true, originNumber: true }
      });
      if (duplicate) throw new DuplicateCustomerPhoneError();
      const officialAccount = await tx.whatsAppAccount.findUnique({ where: { scope: 'ONE' }, select: { active: true } });
      const customer = await tx.customer.create({
      data: {
        name: data.name.trim(),
        phone: cleanPhone,
        normalizedPhone: cleanPhone,
        dueDate,
        recurrence: data.recurrence || 'MENSAL',
        amount: data.amount ? Number(data.amount) : null,
        whatsappId: data.whatsappId || null,
        customMessage: data.customMessage?.trim() || null,
        status: data.status || 'ACTIVE',
        notes: data.notes?.trim() || null,
        originNumber: data.originNumber || 'UNKNOWN',
        channel: data.originNumber === 'ONE' && officialAccount?.active ? 'OFFICIAL' : 'MANUAL',
        migrationStatus: 'NOT_MIGRATED'
      },
      include: {
        whatsapp: {
          select: { id: true, name: true, status: true, phone: true }
        }
      }
      });
      await tx.customerAudit.create({ data: {
        customerId: customer.id, actorUserId, action: 'CREATE', source,
        changedFields: ['name', 'phone', 'amount', 'dueDate', 'recurrence', 'originNumber', 'notes', 'customMessage', 'status']
      } });
      return customer;
    });
  }

  /**
   * Atualiza dados do cliente
   */
  async updateCustomer(id: string, data: Partial<CreateCustomerDTO>, actorUserId: string, source = 'WEB') {
    const cleanPhone = data.phone ? this.normalizePhone(data.phone) : undefined;
    return await prisma.$transaction(async (tx) => {
      if (cleanPhone) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cleanPhone})::bigint)`;
      await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${id} FOR UPDATE`;
      const current = await tx.customer.findUnique({ where: { id } });
      if (!current) throw new Error('Cliente não encontrado para atualização.');
      if (cleanPhone && cleanPhone !== (current.normalizedPhone || current.phone)) {
        const duplicate = await tx.customer.findFirst({
          where: { id: { not: id }, OR: [{ normalizedPhone: cleanPhone }, { phone: cleanPhone }] },
          select: { id: true, name: true, originNumber: true }
        });
        if (duplicate) throw new DuplicateCustomerPhoneError();
      }
      const officialAccount = await tx.whatsAppAccount.findUnique({ where: { scope: 'ONE' }, select: { active: true } });
      const nextOrigin = data.originNumber || current.originNumber;
      const nextChannel = nextOrigin === 'ONE' && officialAccount?.active
        ? { channel: 'OFFICIAL' as const }
        : data.channel === 'MANUAL' || (data.originNumber && nextOrigin !== 'ONE')
          ? { channel: 'MANUAL' as const, migrationStatus: 'NOT_MIGRATED' as const, migratedAt: null }
          : {};
      const updated = await tx.customer.update({
        where: { id },
        data: {
        ...(data.name ? { name: data.name.trim() } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(cleanPhone ? { normalizedPhone: cleanPhone } : {}),
        ...(data.dueDate ? { dueDate: normalizeDateToNoonUtc(data.dueDate) } : {}),
        ...(data.recurrence ? { recurrence: data.recurrence } : {}),
        ...(data.amount !== undefined ? { amount: data.amount ? Number(data.amount) : null } : {}),
        ...(data.whatsappId ? { whatsappId: data.whatsappId } : {}),
        ...(data.customMessage !== undefined ? { customMessage: data.customMessage?.trim() || null } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.notes !== undefined ? { notes: data.notes?.trim() || null } : {}),
        ...(data.originNumber ? { originNumber: data.originNumber } : {}),
        ...nextChannel
        },
        include: { whatsapp: { select: { id: true, name: true, status: true, phone: true } } }
      });
      const invalidatesQueue = Boolean(data.phone || data.dueDate || data.status === 'INACTIVE' || data.channel === 'MANUAL');
      if (invalidatesQueue) await tx.billingDispatch.updateMany({
        where: { customerId: id, status: 'QUEUED' },
        data: { status: 'FAILED', lastErrorCode: 'CUSTOMER_CHANGED', lastError: 'Cadastro alterado antes do envio; revise o próximo ciclo.' }
      });
      const candidateValues: Record<string, unknown> = {
        name: data.name?.trim(), phone: cleanPhone,
        dueDate: data.dueDate ? normalizeDateToNoonUtc(data.dueDate) : undefined,
        recurrence: data.recurrence, amount: data.amount === undefined ? undefined : data.amount,
        customMessage: data.customMessage === undefined ? undefined : data.customMessage?.trim() || null,
        status: data.status, notes: data.notes === undefined ? undefined : data.notes?.trim() || null,
        originNumber: data.originNumber, whatsappId: data.whatsappId
      };
      const changedFields = Object.entries(candidateValues).filter(([key, nextValue]) => nextValue !== undefined &&
        JSON.stringify(nextValue) !== JSON.stringify(key === 'amount' ? (current.amount === null ? null : Number(current.amount)) : (current as any)[key])).map(([key]) => key);
      if (updated.channel !== current.channel) changedFields.push('channel');
      if (updated.migrationStatus !== current.migrationStatus) changedFields.push('migrationStatus');
      if (changedFields.length) await tx.customerAudit.create({ data: { customerId: id, actorUserId, action: 'UPDATE', source, changedFields } });
      return updated;
    });
  }

  async setConsent(id: string, action: 'OPT_IN' | 'OPT_OUT', consentSource: string, actorUserId: string, source = 'WEB') {
    const cleanSource = consentSource.trim().slice(0, 120);
    if (!cleanSource) throw new Error('Informe como o consentimento foi registrado.');
    return prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id } });
      if (!customer) throw new Error('Cliente não encontrado.');
      if (action === 'OPT_IN') {
        const updated = await tx.customer.update({ where: { id }, data: { optInAt: new Date(), optInSource: cleanSource, optOutAt: null, optOutSource: null } });
        await tx.customerAudit.create({ data: { customerId: id, actorUserId, action: 'CONSENT_OPT_IN', source, changedFields: ['optInAt', 'optInSource', 'optOutAt', 'optOutSource'] } });
        return updated;
      }
      const now = new Date();
      const updated = await tx.customer.update({ where: { id }, data: { optOutAt: now, optOutSource: cleanSource } });
      await tx.billingDispatch.updateMany({
        where: { customerId: id, status: 'QUEUED' },
        data: { status: 'CANCELLED_OPTOUT', lastErrorCode: 'OPT_OUT', lastError: 'Cancelado: cliente registrou opt-out.' }
      });
      await tx.customerAudit.create({ data: { customerId: id, actorUserId, action: 'CONSENT_OPT_OUT', source, changedFields: ['optOutAt', 'optOutSource'] } });
      return updated;
    });
  }

  /**
   * Exclui cliente
   */
  async deleteCustomer(id: string, actorUserId: string, source = 'WEB') {
    const existing = await prisma.customer.findUnique({
      where: { id },
      include: { _count: { select: { payments: true, messages: true, billingLogs: true, dispatches: true, conversations: true } } }
    });
    if (!existing) {
      throw new Error('Cliente não encontrado.');
    }
    if (Object.values(existing._count).some((value) => value > 0)) {
      const conflict = new Error('Este contato possui histórico. Marque-o como inativo para preservar os registros.') as Error & { status: number };
      conflict.status = 409;
      throw conflict;
    }

    return prisma.$transaction(async (tx) => {
      await tx.customerAudit.create({ data: { customerId: id, actorUserId, action: 'DELETE', source, changedFields: ['*'] } });
      return tx.customer.delete({ where: { id } });
    });
  }

  /**
   * Exporta backup de contatos/clientes em JSON ou CSV
   */
  async exportCustomers(params: { format?: 'json' | 'csv' }) {
    const customers = await prisma.customer.findMany({
      orderBy: { name: 'asc' },
      include: {
        whatsapp: {
          select: { id: true, name: true, phone: true }
        }
      }
    });

    const formattedContacts = customers.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      normalizedPhone: c.normalizedPhone,
      dueDate: `${c.dueDate.getUTCFullYear()}-${String(c.dueDate.getUTCMonth() + 1).padStart(2, '0')}-${String(c.dueDate.getUTCDate()).padStart(2, '0')}`,
      recurrence: c.recurrence,
      amount: c.amount !== null && c.amount !== undefined ? c.amount.toFixed(2) : null,
      status: c.status,
      whatsappId: c.whatsappId,
      whatsappName: c.whatsapp?.name || '',
      whatsappPhone: c.whatsapp?.phone || '',
      customMessage: c.customMessage || '',
      notes: c.notes || '',
      originNumber: c.originNumber,
      channel: c.channel,
      migrationStatus: c.migrationStatus,
      migratedAt: c.migratedAt?.toISOString() ?? null,
      optInAt: c.optInAt?.toISOString() ?? null,
      optInSource: c.optInSource,
      optOutAt: c.optOutAt?.toISOString() ?? null,
      optOutSource: c.optOutSource
    }));

    const format = params.format === 'csv' ? 'csv' : 'json';
    const dateStamp = new Date().toISOString().split('T')[0];

    if (format === 'csv') {
      const headers = [
        'id',
        'nome',
        'telefone',
        'telefone_normalizado',
        'vencimento',
        'recorrencia',
        'valor',
        'status',
        'whatsapp_responsavel',
        'whatsapp_id',
        'origem_numero',
        'canal',
        'status_migracao',
        'migrado_em',
        'opt_in_em',
        'origem_opt_in',
        'opt_out_em',
        'origem_opt_out',
        'mensagem_personalizada',
        'observacoes'
      ];
      const rows = formattedContacts.map((c) =>
        [
          c.id,
          c.name,
          c.phone,
          c.normalizedPhone,
          c.dueDate,
          c.recurrence,
          c.amount ?? '',
          c.status,
          c.whatsappName,
          c.whatsappId,
          c.originNumber,
          c.channel,
          c.migrationStatus,
          c.migratedAt,
          c.optInAt,
          c.optInSource,
          c.optOutAt,
          c.optOutSource,
          c.customMessage,
          c.notes
        ]
          .map((cell, index) => index === 2 || index === 3 ? this.escapePhoneCsvCell(cell) : this.escapeCsvCell(cell))
          .join(';')
      );
      const csvContent = `\uFEFF${[headers.join(';'), ...rows].join('\r\n')}`;
      return {
        filename: `backup-contatos-${dateStamp}.csv`,
        contentType: 'text/csv; charset=utf-8',
        content: csvContent,
        total: formattedContacts.length
      };
    }

    const jsonPayload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      total: formattedContacts.length,
      contacts: formattedContacts
    };

    return {
      filename: `backup-contatos-${dateStamp}.json`,
      contentType: 'application/json; charset=utf-8',
      content: JSON.stringify(jsonPayload, null, 2),
      total: formattedContacts.length
    };
  }

  /**
   * Importa contatos em lote a partir de JSON ou CSV
   */
  private async analyzeImport(params: { rawContent?: string; format?: 'json' | 'csv'; contacts?: any[]; duplicateMode?: 'skip' | 'update' }) {
    const rows = this.parseImportRows(params);
    if (rows.length === 0) throw new Error('Nenhum contato encontrado no arquivo para importar.');
    if (rows.length > 20_000) throw new Error('O arquivo excede o limite de 20.000 contatos por operação.');
    const [instances, existingCustomers] = await Promise.all([
      prisma.whatsAppInstance.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.customer.findMany({ select: { id: true, phone: true, originNumber: true } })
    ]);
    const instanceById = new Map(instances.map((instance) => [instance.id, instance]));
    const instanceByName = new Map(instances.map((instance) => [instance.name.trim().toLowerCase(), instance]));
    const instanceByPhone = new Map(instances.filter((instance) => instance.phone).map((instance) => [this.normalizePhone(instance.phone!), instance]));
    const existingById = new Map(existingCustomers.map((customer) => [customer.id, customer]));
    const seen = new Set<string>();
    const plans: Array<{ rowNumber: number; row: Record<string, any>; action: 'CREATE' | 'SKIP' | 'UPDATE' | 'CONFLICT' | 'INVALID'; customerId?: string; reason?: string; data?: Record<string, any> }> = [];

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index] || {};
      try {
        const name = String(row.name || '').trim();
        if (name.length < 2) throw new Error('Nome inválido ou vazio (mínimo 2 caracteres).');
        if (row.phone === undefined || String(row.phone).trim() === '') throw new Error('Telefone obrigatório.');
        const phone = this.normalizePhone(String(row.phone));
        if (phone.length < 10 || phone.length > 15) throw new Error('Telefone inválido. Revise DDI, DDD e número.');
        if (row.dueDate === undefined || String(row.dueDate).trim() === '') throw new Error('Vencimento obrigatório.');
        const dueDate = this.parseFlexibleDate(row.dueDate);
        const rawRecurrence = String(row.recurrence || 'MENSAL').trim().toUpperCase();
        if (!['MENSAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL'].includes(rawRecurrence)) throw new Error('Recorrência inválida.');
        const recurrence = this.normalizeRecurrence(rawRecurrence);
        const amount = this.parseFlexibleAmount(row.amount);
        if (row.amount !== null && row.amount !== undefined && row.amount !== '' && amount === null) throw new Error('Valor inválido.');
        const rawStatus = String(row.status || 'ACTIVE').trim().toUpperCase();
        if (!['ACTIVE', 'INACTIVE', 'ATIVO', 'INATIVO'].includes(rawStatus)) throw new Error('Status inválido.');
        const status = this.normalizeStatus(rawStatus);
        const originRaw = String(row.originNumber || row.origin || 'UNKNOWN').trim().toUpperCase();
        const originNumber = ['ONE', '1', 'NUMERO 1', 'NÚMERO 1'].includes(originRaw) ? 'ONE'
          : ['TWO', '2', 'NUMERO 2', 'NÚMERO 2', 'NUMERO 2-BACKUP', 'NÚMERO 2-BACKUP'].includes(originRaw) ? 'TWO'
            : ['UNKNOWN', 'DESCONHECIDO', ''].includes(originRaw) ? 'UNKNOWN' : null;
        if (!originNumber) throw new Error('Origem inválida. Use ONE, TWO ou UNKNOWN.');
        const stableId = row.id && /^[A-Za-z0-9_-]{5,64}$/.test(String(row.id)) ? String(row.id) : undefined;
        const fileKey = `${phone}:${originNumber}`;
        if (seen.has(fileKey) || (stableId && seen.has(`id:${stableId}`))) throw new Error('Contato duplicado dentro do arquivo. Revise o ID, telefone e origem.');
        seen.add(fileKey);
        if (stableId) seen.add(`id:${stableId}`);

        let existing = stableId ? existingById.get(stableId) : undefined;
        if (existing && (this.normalizePhone(existing.phone) !== phone || (originNumber !== 'UNKNOWN' && existing.originNumber !== originNumber))) {
          plans.push({ rowNumber: index + 1, row, action: 'CONFLICT', reason: 'O ID do backup já existe e aponta para outro telefone ou origem.' });
          continue;
        }
        if (!existing) {
          const phoneMatches = existingCustomers.filter((customer) => this.normalizePhone(customer.phone) === phone);
          const originMatches = originNumber === 'UNKNOWN' ? phoneMatches : phoneMatches.filter((customer) => customer.originNumber === originNumber);
          if (originMatches.length > 1 || (originNumber === 'UNKNOWN' && phoneMatches.length > 1)) {
            plans.push({ rowNumber: index + 1, row, action: 'CONFLICT', reason: 'Há mais de um contato com este telefone. O sistema não vai mesclar registros ambíguos.' });
            continue;
          }
          existing = originMatches[0];
        }

        let whatsappId: string | null = null;
        const rowWaId = String(row.whatsappId || '').trim();
        const rowWaName = String(row.whatsappName || '').trim().toLowerCase();
        const rowWaPhone = row.whatsappPhone ? this.normalizePhone(String(row.whatsappPhone)) : '';
        if (rowWaId && instanceById.has(rowWaId)) whatsappId = rowWaId;
        else if (rowWaName && instanceByName.has(rowWaName)) whatsappId = instanceByName.get(rowWaName)!.id;
        else if (rowWaPhone && instanceByPhone.has(rowWaPhone)) whatsappId = instanceByPhone.get(rowWaPhone)!.id;

        const parsedOptOut = row.optOutAt ? new Date(String(row.optOutAt)) : null;
        if (parsedOptOut && Number.isNaN(parsedOptOut.getTime())) throw new Error('Data de opt-out inválida.');
        const data = {
          ...(stableId && !existing ? { id: stableId } : {}),
          name, phone, normalizedPhone: phone, dueDate, recurrence, amount, status,
          whatsappId: existing ? undefined : whatsappId,
          customMessage: row.customMessage ? String(row.customMessage).trim() : null,
          notes: row.notes ? String(row.notes).trim() : null,
          originNumber,
          channel: 'MANUAL',
          migrationStatus: 'NOT_MIGRATED',
          migratedAt: null,
          optInAt: null,
          optInSource: null,
          ...(existing ? {} : { optOutAt: parsedOptOut, optOutSource: parsedOptOut ? String(row.optOutSource || 'backup import').slice(0, 120) : null })
        };
        if (!existing) plans.push({ rowNumber: index + 1, row, action: 'CREATE', data });
        else if (params.duplicateMode === 'update') plans.push({ rowNumber: index + 1, row, action: 'UPDATE', customerId: existing.id, data });
        else plans.push({ rowNumber: index + 1, row, action: 'SKIP', customerId: existing.id, reason: 'Contato já existe; padrão é manter o cadastro atual.' });
      } catch (error) {
        plans.push({ rowNumber: index + 1, row, action: 'INVALID', reason: error instanceof Error ? error.message : 'Dados inválidos.' });
      }
    }
    return plans;
  }

  async previewCustomers(params: { rawContent?: string; format?: 'json' | 'csv'; contacts?: any[]; duplicateMode?: 'skip' | 'update' }) {
    const plans = await this.analyzeImport(params);
    return {
      total: plans.length,
      create: plans.filter((item) => item.action === 'CREATE').length,
      skip: plans.filter((item) => item.action === 'SKIP').length,
      update: plans.filter((item) => item.action === 'UPDATE').length,
      conflict: plans.filter((item) => item.action === 'CONFLICT').length,
      invalid: plans.filter((item) => item.action === 'INVALID').length,
      rows: plans.map(({ rowNumber, row, action, reason, customerId }) => ({ row: rowNumber, id: row.id || null, name: String(row.name || '').slice(0, 120), action, reason: reason || null, customerId: customerId || null }))
    };
  }

  async importCustomers(params: {
    rawContent?: string; format?: 'json' | 'csv'; contacts?: any[];
    duplicateMode?: 'skip' | 'update'; assignMode?: 'preserve' | 'override';
  }) {
    const plans = await this.analyzeImport(params);
    let created = 0; let updated = 0; let skipped = 0; let failed = 0;
    const errors: Array<{ row: number; name?: string; reason: string }> = [];
    for (const item of plans) {
      if (item.action === 'INVALID' || item.action === 'CONFLICT') {
        failed++;
        errors.push({ row: item.rowNumber, name: String(item.row.name || '').slice(0, 120), reason: item.reason || 'Conflito de importação.' });
        continue;
      }
      if (item.action === 'SKIP') { skipped++; continue; }
      try {
        if (item.action === 'CREATE') {
          const result = await prisma.$transaction(async (tx) => {
            const id = item.data!.id as string | undefined;
            if (id && await tx.customer.findUnique({ where: { id }, select: { id: true } })) return 'skip';
            const phoneMatches = await tx.customer.findMany({ where: { normalizedPhone: item.data!.normalizedPhone as string }, select: { id: true, originNumber: true } });
            const sameOrigin = phoneMatches.filter((customer) => customer.originNumber === item.data!.originNumber);
            if (sameOrigin.length) return 'skip';
            await tx.customer.create({ data: item.data as Prisma.CustomerUncheckedCreateInput });
            return 'created';
          });
          if (result === 'created') created++; else skipped++;
        } else if (item.action === 'UPDATE' && item.customerId) {
          const result = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${item.customerId} FOR UPDATE`;
            const current = await tx.customer.findUnique({ where: { id: item.customerId! } });
            if (!current || current.channel !== 'MANUAL' && item.data!.channel === 'MANUAL') return 'skip';
            await tx.customer.update({ where: { id: current.id }, data: {
              name: item.data!.name, phone: item.data!.phone, normalizedPhone: item.data!.normalizedPhone,
              dueDate: item.data!.dueDate, recurrence: item.data!.recurrence, amount: item.data!.amount,
              status: item.data!.status, customMessage: item.data!.customMessage, notes: item.data!.notes
            } });
            return 'updated';
          });
          if (result === 'updated') updated++; else skipped++;
        }
      } catch (error) {
        failed++;
        errors.push({ row: item.rowNumber, name: String(item.row.name || '').slice(0, 120), reason: error instanceof Error ? error.message : 'Não foi possível importar este contato.' });
      }
    }
    return { totalProcessed: plans.length, created, updated, skipped, failed, errors };
  }
}

export const customerService = new CustomerService();

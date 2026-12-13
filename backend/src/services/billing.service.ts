import { prisma } from '../config/index.js';
import { differenceInCalendarDays, startOfDay } from 'date-fns';
import { formatDateToBr } from '../utils/date.util.js';

interface BillingConfigMap {
  DEFAULT_MESSAGE_BEFORE: string;
  DEFAULT_MESSAGE_DUE: string;
  DEFAULT_MESSAGE_AFTER: string;
  PIX_KEY: string;
  COMPANY_NAME: string;
  PAYMENT_LINK: string;
}

export class BillingService {
  async loadSettings(): Promise<BillingConfigMap> {
    const settings = await prisma.setting.findMany();
    const map = new Map(settings.map((setting) => [setting.key, setting.value]));
    return {
      DEFAULT_MESSAGE_BEFORE: map.get('DEFAULT_MESSAGE_BEFORE') || 'Olá {nome}, sua fatura vence em {vencimento}.',
      DEFAULT_MESSAGE_DUE: map.get('DEFAULT_MESSAGE_DUE') || 'Olá {nome}, sua fatura vence hoje ({vencimento}).',
      DEFAULT_MESSAGE_AFTER: map.get('DEFAULT_MESSAGE_AFTER') || 'Olá {nome}, seu pagamento com vencimento em {vencimento} consta pendente.',
      PIX_KEY: map.get('PIX_KEY') || '',
      COMPANY_NAME: map.get('COMPANY_NAME') || 'Nossa empresa',
      PAYMENT_LINK: map.get('PAYMENT_LINK') || ''
    };
  }

  private renderMessage(template: string, customer: { name: string; phone: string; dueDate: Date; amount: unknown }, settings: BillingConfigMap): string {
    const cleanName = customer.name.trim();
    const capitalize = (value: string) => value.toLowerCase().replace(/(?:^|\s)\S/g, (letter) => letter.toUpperCase());
    const amount = customer.amount === null || customer.amount === undefined
      ? '0,00'
      : Number(customer.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const overdueDays = Math.max(0, differenceInCalendarDays(startOfDay(new Date()), startOfDay(new Date(customer.dueDate))));

    return template
      .replace(/{nome}/g, capitalize(cleanName))
      .replace(/{primeiro_nome}/g, capitalize(cleanName.split(/\s+/)[0] || cleanName))
      .replace(/{telefone}/g, customer.phone)
      .replace(/{vencimento}/g, formatDateToBr(customer.dueDate))
      .replace(/{valor}/g, amount)
      .replace(/{dias_atraso}/g, String(overdueDays))
      .replace(/{chave_pix}/g, settings.PIX_KEY)
      .replace(/{empresa}/g, settings.COMPANY_NAME)
      .replace(/{link_pagamento}/g, settings.PAYMENT_LINK)
      .replace(/{link_cartao}/g, settings.PAYMENT_LINK);
  }

  private normalizeWhatsAppPhone(phone: string): string {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
    if (digits.length < 10 || digits.length > 15) {
      throw new Error('Telefone inválido para abrir o WhatsApp. Informe DDI, DDD e número.');
    }
    return digits;
  }

  async prepareManualContact(customerId: string, customText?: string) {
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new Error('Cliente não encontrado.');

    const settings = await this.loadSettings();
    const today = startOfDay(new Date());
    const dueDate = startOfDay(new Date(customer.dueDate));
    const daysUntilDue = differenceInCalendarDays(dueDate, today);
    const defaultTemplate = daysUntilDue < 0
      ? settings.DEFAULT_MESSAGE_AFTER
      : daysUntilDue === 0
        ? settings.DEFAULT_MESSAGE_DUE
        : settings.DEFAULT_MESSAGE_BEFORE;
    const template = customText?.trim() || customer.customMessage?.trim() || defaultTemplate;
    const message = this.renderMessage(template, customer, settings);
    const phone = this.normalizeWhatsAppPhone(customer.phone);

    const history = await prisma.messageHistory.create({
      data: {
        customerId: customer.id,
        phone: customer.phone,
        message,
        stage: 'MANUAL',
        status: 'OPENED',
        openedAt: new Date()
      }
    });

    const encodedMessage = encodeURIComponent(message);
    return {
      history,
      whatsappUrl: 'https://wa.me/' + phone + '?text=' + encodedMessage,
      whatsappWebUrl: 'https://web.whatsapp.com/send?phone=' + phone + '&text=' + encodedMessage
    };
  }

  async confirmManualContact(historyId: string) {
    const existing = await prisma.messageHistory.findUnique({ where: { id: historyId } });
    if (!existing) throw new Error('Registro de contato não encontrado.');
    if (existing.status === 'SENT') return existing;
    if (existing.status !== 'OPENED') {
      throw new Error('Somente contatos com WhatsApp acionado podem ser confirmados como realizados.');
    }

    const updated = await prisma.messageHistory.updateMany({
      where: { id: historyId, status: 'OPENED' },
      data: { status: 'SENT', sentAt: new Date() }
    });

    if (updated.count === 0) {
      const latest = await prisma.messageHistory.findUnique({ where: { id: historyId } });
      if (latest?.status === 'SENT') return latest;
      throw new Error('O status do contato foi alterado. Atualize o histórico e tente novamente.');
    }

    return prisma.messageHistory.findUnique({ where: { id: historyId } });
  }
}

export const billingService = new BillingService();
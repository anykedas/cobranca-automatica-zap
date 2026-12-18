import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../config/index.js';
import { MessageStatus, BillingStage } from '../types/index.js';
import { billingService } from '../services/billing.service.js';

const openContactSchema = z.object({ message: z.string().max(5000).optional() });

export class HistoryController {
  async list(req: Request, res: Response): Promise<void> {
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const skip = (page - 1) * limit;
    const { status, stage, customerId, search } = req.query;
    const where: any = {};

    if (status) where.status = status as MessageStatus;
    if (stage) where.stage = stage as BillingStage;
    if (customerId) where.customerId = customerId as string;

    if (search && (search as string).trim()) {
      const term = (search as string).trim();
      const digits = term.replace(/\\D/g, '');
      where.OR = [
        { message: { contains: term, mode: 'insensitive' } },
        { customer: { name: { contains: term, mode: 'insensitive' } } },
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])
      ];
    }

    const [total, items] = await Promise.all([
      prisma.messageHistory.count({ where }),
      prisma.messageHistory.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          whatsapp: { select: { id: true, name: true } }
        }
      })
    ]);

    res.json({ items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  }

  async openContact(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const { message } = openContactSchema.parse(req.body || {});
    const customer = await prisma.customer.findUnique({ where: { id }, select: { id: true, originNumber: true, channel: true } });
    if (!customer) { res.status(404).json({ error: 'Cliente não encontrado.' }); return; }
    const officialAccount = await prisma.whatsAppAccount.findUnique({ where: { scope: 'ONE' }, select: { active: true } });
    if (customer.channel === 'OFFICIAL' || (customer.originNumber === 'ONE' && officialAccount?.active)) {
      res.status(409).json({ code: 'USE_OFFICIAL_INBOX', error: 'Este contato deve ser tratado pela conversa do número oficial no sistema.' });
      return;
    }
    const result = await billingService.prepareManualContact(id, message);
    res.status(201).json(result);
  }

  async confirmSent(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const history = await billingService.confirmManualContact(id);
    res.json({ message: 'Contato marcado como realizado.', history });
  }
}

export const historyController = new HistoryController();

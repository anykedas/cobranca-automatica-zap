import { Request, Response } from 'express';
import { prisma } from '../config/index.js';
import { MessageStatus, BillingStage } from '../types/index.js';

export class HistoryController {
  async list(req: Request, res: Response): Promise<void> {
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit as string, 10) || 20);
    const skip = (page - 1) * limit;

    const { status, stage, customerId, search } = req.query;

    const where: any = {};

    if (status) {
      where.status = status as MessageStatus;
    }

    if (stage) {
      where.stage = stage as BillingStage;
    }

    if (customerId) {
      where.customerId = customerId as string;
    }

    if (search && (search as string).trim() !== '') {
      const searchClean = (search as string).trim();
      const phoneDigits = searchClean.replace(/\D/g, '');
      const hasLetters = /[a-zA-Z]/.test(searchClean);

      const orConditions: any[] = [
        { message: { contains: searchClean, mode: 'insensitive' } },
        { customer: { name: { contains: searchClean, mode: 'insensitive' } } }
      ];

      // Apenas pesquisa no telefone se NÃO tiver letras e tiver ao menos 4 dígitos
      if (!hasLetters && phoneDigits.length >= 4) {
        orConditions.push({ phone: { contains: phoneDigits } });
      }

      where.OR = orConditions;
    }

    const [total, items] = await Promise.all([
      prisma.messageHistory.count({ where }),
      prisma.messageHistory.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: {
            select: { id: true, name: true, phone: true }
          },
          whatsapp: {
            select: { id: true, name: true }
          }
        }
      })
    ]);

    res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  }
}

export const historyController = new HistoryController();

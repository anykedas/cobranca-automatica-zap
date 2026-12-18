import { Request, Response } from 'express';
import { prisma } from '../config/index.js';

const customerSelection = {
  id: true,
  name: true,
  phone: true,
  dueDate: true,
  status: true,
  amount: true,
  originNumber: true,
  channel: true
} as const;

export class ContactCenterController {
  async list(_req: Request, res: Response): Promise<void> {
    // Inclui todos os clientes, ativos e inativos. Registros novos entram pendentes
    // automaticamente; o progresso desta central não depende do histórico de mensagens.
    const customers = await prisma.customer.findMany({ select: { id: true } });
    if (customers.length) {
      await prisma.contactProgress.createMany({
        data: customers.map((customer) => ({ customerId: customer.id })),
        skipDuplicates: true
      });
    }

    const items = await prisma.contactProgress.findMany({
      include: { customer: { select: customerSelection } }
    });

    items.sort((a, b) => {
      const dateDiff = new Date(a.customer.dueDate).getTime() - new Date(b.customer.dueDate).getTime();
      if (dateDiff !== 0) return dateDiff;
      return a.customer.name.localeCompare(b.customer.name, 'pt-BR');
    });

    const summary = {
      total: items.length,
      pending: items.filter((item) => item.status === 'PENDING').length,
      opened: items.filter((item) => item.status === 'OPENED').length,
      completed: items.filter((item) => item.status === 'COMPLETED').length
    };

    res.json({ items, summary });
  }

  async open(req: Request, res: Response): Promise<void> {
    const customerId = req.params.customerId;
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: customerSelection
    });

    if (!customer) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    const current = await prisma.contactProgress.findUnique({ where: { customerId } });
    if (current?.status === 'COMPLETED') {
      res.status(409).json({ error: 'Este contato já foi concluído. Reabra-o antes de iniciar outro contato.' });
      return;
    }

    const progress = await prisma.contactProgress.upsert({
      where: { customerId },
      create: { customerId, status: 'OPENED', openedAt: new Date() },
      update: { status: 'OPENED', openedAt: new Date() }
    });

    res.json({ progress, customer });
  }

  async complete(req: Request, res: Response): Promise<void> {
    const customerId = req.params.customerId;
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true }
    });

    if (!customer) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    const progress = await prisma.contactProgress.upsert({
      where: { customerId },
      create: { customerId, status: 'COMPLETED', completedAt: new Date() },
      update: { status: 'COMPLETED', completedAt: new Date() }
    });

    res.json({ progress, message: 'Contato marcado como realizado.' });
  }

  async reopen(req: Request, res: Response): Promise<void> {
    const customerId = req.params.customerId;
    const current = await prisma.contactProgress.findUnique({ where: { customerId } });

    if (!current) {
      res.status(404).json({ error: 'Progresso deste cliente não encontrado.' });
      return;
    }

    const progress = await prisma.contactProgress.update({
      where: { customerId },
      data: {
        status: current.openedAt ? 'OPENED' : 'PENDING',
        completedAt: null
      }
    });

    res.json({ progress, message: 'Contato reaberto.' });
  }
}

export const contactCenterController = new ContactCenterController();

import { Request, Response } from 'express';
import { z } from 'zod';
import { customerService } from '../services/customer.service.js';
import { AuthenticatedRequest } from '../types/index.js';

const customerSchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres').max(160),
  phone: z.string().min(10, 'Telefone inválido'),
  dueDate: z.union([z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/), z.date()]),
  recurrence: z.enum(['MENSAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL']),
  amount: z.number().positive('O valor deve ser maior que zero').nullable().optional(),
  whatsappId: z.string().uuid('ID de WhatsApp inválido').optional(),
  customMessage: z.string().nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  notes: z.string().nullable().optional(),
  originNumber: z.enum(['ONE', 'TWO', 'UNKNOWN']).optional(),
  channel: z.enum(['MANUAL', 'OFFICIAL']).optional()
});

const consentSchema = z.object({ action: z.enum(['OPT_IN', 'OPT_OUT']), source: z.string().trim().min(2).max(120) }).strict();

const importCustomersSchema = z.object({
  rawContent: z.string().max(20 * 1024 * 1024).optional(),
  format: z.enum(['json', 'csv']).optional(),
  contacts: z.array(z.any()).optional(),
  defaultWhatsappId: z.string().uuid().optional().or(z.literal('')),
  assignMode: z.enum(['preserve', 'override']).optional(),
  duplicateMode: z.enum(['skip', 'update']).optional()
}).strict();

export class CustomerController {
  async list(req: Request, res: Response): Promise<void> {
    const { search, status, dueFilter, contactFilter, whatsappId, originNumber, channel, page, limit } = req.query;

    const result = await customerService.listCustomers({
      search: search as string,
      status: status as any,
      dueFilter: dueFilter as any,
      contactFilter: contactFilter as any,
      whatsappId: whatsappId as string,
      originNumber: originNumber as any,
      channel: channel as any,
      page: page ? parseInt(page as string, 10) : 1,
      limit: limit ? parseInt(limit as string, 10) : 20
    });

    res.json(result);
  }

  async getById(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const customer = await customerService.getCustomerById(id);
    res.json({ customer });
  }

  async create(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validatedData = customerSchema.parse(req.body);
    const source = req.get('X-Client-App') === 'MOBILE' ? 'MOBILE' : 'WEB';
    const customer = await customerService.createCustomer(validatedData as any, req.user!.userId, source);
    res.status(201).json({ customer });
  }

  async update(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { id } = req.params;
    const validatedData = customerSchema.partial().parse(req.body);
    const source = req.get('X-Client-App') === 'MOBILE' ? 'MOBILE' : 'WEB';
    const customer = await customerService.updateCustomer(id, validatedData as any, req.user!.userId, source);
    res.json({ customer });
  }

  async delete(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { id } = req.params;
    const source = req.get('X-Client-App') === 'MOBILE' ? 'MOBILE' : 'WEB';
    await customerService.deleteCustomer(id, req.user!.userId, source);
    res.json({ message: 'Cliente excluído com sucesso.' });
  }

  async consent(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = consentSchema.parse(req.body);
    const source = req.get('X-Client-App') === 'MOBILE' ? 'MOBILE' : 'WEB';
    const customer = await customerService.setConsent(req.params.id, data.action, data.source, req.user!.userId, source);
    res.json({ customer, message: data.action === 'OPT_OUT' ? 'Opt-out registrado. Disparos pendentes foram cancelados.' : 'Consentimento registrado por ação explícita do operador.' });
  }

  async exportBackup(req: Request, res: Response): Promise<void> {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const result = await customerService.exportCustomers({ format });
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.send(result.content);
  }

  async importBackup(req: Request, res: Response): Promise<void> {
    const data = importCustomersSchema.parse(req.body);
    const result = await customerService.importCustomers({
      rawContent: data.rawContent,
      format: data.format,
      contacts: data.contacts,
      assignMode: data.assignMode,
      duplicateMode: data.duplicateMode
    });

    res.json({
      message: 'Processamento de importação concluído.',
      result
    });
  }

  async previewBackup(req: Request, res: Response): Promise<void> {
    const data = importCustomersSchema.parse(req.body);
    const result = await customerService.previewCustomers({
      rawContent: data.rawContent, format: data.format, contacts: data.contacts,
      duplicateMode: data.duplicateMode
    });
    res.json(result);
  }
}

export const customerController = new CustomerController();

import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../types/index.js';
import { OfficialApiError, officialService } from '../services/official.service.js';
import { paymentService } from '../services/payment.service.js';

function handle(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof OfficialApiError) {
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  next(error);
}

const listSchema = z.object({
  search: z.string().max(100).optional(),
  unread: z.enum(['true', 'false']).optional(),
  pending: z.enum(['true', 'false']).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional()
}).strict();

const messagesQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
}).strict();

const createConversationSchema = z.object({ customerId: z.string().uuid() }).strict();
const readSchema = z.object({ lastReadMessageId: z.string().uuid().optional() }).strict();
const sendSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TEXT'), clientRequestId: z.string().min(12).max(128).regex(/^[A-Za-z0-9._:-]+$/), text: z.string().trim().min(1).max(4096) }).strict(),
  z.object({ kind: z.literal('MEDIA'), clientRequestId: z.string().min(12).max(128).regex(/^[A-Za-z0-9._:-]+$/), mediaId: z.string().min(1).max(256), caption: z.string().max(1024).optional() }).strict(),
  z.object({ kind: z.literal('TEMPLATE'), clientRequestId: z.string().min(12).max(128).regex(/^[A-Za-z0-9._:-]+$/), templateName: z.string().regex(/^[a-z][a-z0-9_]{1,511}$/), parameters: z.array(z.string().max(1024)).max(10) }).strict()
]);

export class OfficialController {
  async templates(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await officialService.listApprovedTemplates()); }
    catch (error) { handle(error, res, next); }
  }

  async listConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = listSchema.parse(req.query);
      const result = await officialService.listConversations({ ...query, unread: query.unread === 'true', pending: query.pending === 'true' });
      res.json(result);
    } catch (error) { handle(error, res, next); }
  }

  async messages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = messagesQuerySchema.parse(req.query);
      res.json(await officialService.getMessages(req.params.id, query.cursor, query.limit));
    } catch (error) { handle(error, res, next); }
  }

  async createConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = createConversationSchema.parse(req.body);
      res.status(201).json(await officialService.openConversation(body.customerId));
    } catch (error) { handle(error, res, next); }
  }

  async read(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = readSchema.parse(req.body);
      res.json(await officialService.markRead(req.params.id, body.lastReadMessageId));
    } catch (error) { handle(error, res, next); }
  }

  async send(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = sendSchema.parse(req.body);
      const result = await officialService.sendMessage({ ...body, userId: req.user!.userId, conversationId: req.params.id });
      res.status(result.duplicate ? 200 : 201).json(result);
    } catch (error) { handle(error, res, next); }
  }

  async upload(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) throw new OfficialApiError(422, 'FILE_REQUIRED', 'Selecione um arquivo para enviar.');
      res.status(201).json(await officialService.uploadMedia(req.user!.userId, req.file));
    } catch (error) { handle(error, res, next); }
  }

  async media(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = await officialService.readMedia(req.params.id);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, no-store');
      if (file.size !== null) res.setHeader('Content-Length', String(file.size));
      file.stream.on('error', () => {
        if (!res.headersSent) res.status(404).json({ code: 'MEDIA_NOT_FOUND', error: 'Arquivo não encontrado.' });
        else res.destroy();
      });
      file.stream.pipe(res);
    } catch (error) { handle(error, res, next); }
  }

  async due(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = z.object({ days: z.enum(['7', '30']).default('7'), overdue: z.enum(['true', 'false']).default('false') }).strict().parse(req.query);
      res.json(await officialService.listDue(Number(query.days) as 7 | 30, query.overdue === 'true'));
    } catch (error) { handle(error, res, next); }
  }

  async report(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).strict().parse(req.query);
      res.json(await officialService.report(query.month));
    } catch (error) { handle(error, res, next); }
  }

  async markCustomerPaid(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = z.object({
        amount: z.number().positive(),
        dueDateReference: z.string().or(z.date()),
        notes: z.string().trim().max(500).optional()
      }).strict().parse(req.body);
      const result = await paymentService.markAsPaid(req.params.id, { ...body, recordedByUserId: req.user!.userId });
      res.status(result.duplicate ? 200 : 201).json({
        message: result.duplicate ? 'Este pagamento já estava registrado; nenhuma cobrança foi duplicada.' : 'Pagamento registrado e próximo ciclo atualizado.',
        ...result
      });
    } catch (error: any) {
      if (error?.status === 409) {
        res.status(409).json({ code: 'PAYMENT_CYCLE_CHANGED', error: error.message });
        return;
      }
      handle(error, res, next);
    }
  }

  async migrate(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(202).json(await officialService.migrateCustomer(req.params.id, req.user!.userId));
    } catch (error) { handle(error, res, next); }
  }
}

export const officialController = new OfficialController();

import { Request, Response, NextFunction } from 'express';
import { SchedulerMode } from '@prisma/client';
import { z } from 'zod';
import { AuthenticatedRequest } from '../types/index.js';
import { config } from '../config/index.js';
import { metaConfigurationService } from '../services/meta/config.service.js';
import { prisma } from '../config/index.js';

const templateSchema = z.object({ name: z.string().trim().min(2).max(512), language: z.string().regex(/^[a-z]{2}_[A-Z]{2}$/) }).strict();
const saveSchema = z.object({
  phoneNumberId: z.string().trim().min(1).max(128),
  wabaId: z.string().trim().min(1).max(128),
  displayNumber: z.string().trim().max(40).nullable().optional(),
  alias: z.string().trim().min(1).max(80).optional(),
  accessToken: z.string().max(4096).optional(),
  appSecret: z.string().max(1024).optional(),
  templates: z.object({
    lembrete_vencimento: templateSchema,
    aviso_vencido: templateSchema,
    retomada_contato: templateSchema,
    aviso_novo_numero: templateSchema
  }).strict()
}).strict();

export class AdminMetaController {
  async get(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await metaConfigurationService.getPublicConfiguration();
      const webhookUrl = config.publicBaseUrl ? new URL('/webhooks/whatsapp', config.publicBaseUrl).toString() : null;
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ ...data, webhookUrl, transport: config.metaTransport, policyEligible: config.metaBillingEligible });
    } catch (error) { next(error); }
  }

  async save(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = saveSchema.parse(req.body);
      const result = await metaConfigurationService.saveConfiguration(body, req.user!.userId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ...result, configuration: await metaConfigurationService.getPublicConfiguration() });
    } catch (error) { next(error); }
  }

  async test(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await metaConfigurationService.testConnection(req.user!.userId);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (error) { next(error); }
  }

  async generateVerifyToken(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await metaConfigurationService.generateAndSaveVerifyToken(req.user!.userId);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.json({ ...result, warning: 'Copie este token agora. Ele não será mostrado novamente.' });
    } catch (error) { next(error); }
  }

  async setMode(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = z.object({ mode: z.nativeEnum(SchedulerMode) }).strict().parse(req.body);
      const result = await metaConfigurationService.setMode(body.mode, req.user!.userId);
      res.json(result);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Envio ativo bloqueado:')) {
        res.status(409).json({ code: 'ACTIVATION_BLOCKED', error: error.message });
        return;
      }
      next(error);
    }
  }

  async dispatches(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit ?? 50);
      const items = await prisma.billingDispatch.findMany({
        take: limit, orderBy: { createdAt: 'desc' },
        where: { account: { scope: 'ONE' }, type: { in: ['D_MINUS_1', 'D_PLUS_1'] } },
        include: { customer: { select: { id: true, name: true, phone: true, originNumber: true } } }
      });
      res.json({ dispatches: items });
    } catch (error) { next(error); }
  }

  async simulations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = z.coerce.number().int().min(1).max(200).default(100).parse(req.query.limit ?? 100);
      const items = await prisma.billingSimulation.findMany({ take: limit, orderBy: { createdAt: 'desc' } });
      res.json({ simulations: items });
    } catch (error) { next(error); }
  }

  async audit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit ?? 50);
      res.json({ audit: await metaConfigurationService.getAudit(limit) });
    } catch (error) { next(error); }
  }
}

export const adminMetaController = new AdminMetaController();

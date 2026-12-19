import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../types/index.js';
import { getPushStatus, listDevices, PushServiceError, registerDevice, removeDevice, sendTestPush, validateFcmConfiguration } from '../services/push.service.js';

function handle(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof PushServiceError) {
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  next(error);
}

const registrationSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(['ANDROID', 'IOS', 'WEB']).default('ANDROID')
}).strict();

export class DeviceController {
  async status(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try { res.setHeader('Cache-Control', 'private, no-store'); res.json(await getPushStatus(req.user!.userId)); }
    catch (error) { handle(error, res, next); }
  }

  async validate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try { res.setHeader('Cache-Control', 'no-store'); res.json(await validateFcmConfiguration()); }
    catch (error) { handle(error, res, next); }
  }

  async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try { res.setHeader('Cache-Control', 'private, no-store'); res.json({ devices: await listDevices(req.user!.userId) }); }
    catch (error) { handle(error, res, next); }
  }

  async register(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const body = registrationSchema.parse(req.body);
      res.status(201).setHeader('Cache-Control', 'no-store').json({ device: await registerDevice(req.user!.userId, body.token, body.platform) });
    } catch (error) { handle(error, res, next); }
  }

  async remove(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try { await removeDevice(req.user!.userId, z.string().uuid().parse(req.params.id)); res.status(204).end(); }
    catch (error) { handle(error, res, next); }
  }

  async test(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try { res.json(await sendTestPush(req.user!.userId, z.string().uuid().parse(req.params.id))); }
    catch (error) { handle(error, res, next); }
  }
}

export const deviceController = new DeviceController();

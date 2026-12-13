import { Request, Response } from 'express';
import { billingService } from '../services/billing.service.js';

export class BillingController {
  async getSettings(_req: Request, res: Response): Promise<void> {
    const settings = await billingService.loadSettings();
    res.json({ settings });
  }
}

export const billingController = new BillingController();
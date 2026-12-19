import { Request, Response } from 'express';
import { prisma } from '../config/index.js';
import { z } from 'zod';

const updateSettingsSchema = z.record(z.string(), z.string());
const PUBLIC_SETTING_KEYS = new Set([
  'DEFAULT_MESSAGE_BEFORE', 'DEFAULT_MESSAGE_DUE', 'DEFAULT_MESSAGE_AFTER',
  'PIX_KEY', 'COMPANY_NAME', 'PAYMENT_LINK', 'CONTACT_CENTER_MESSAGE'
]);

export class SettingsController {
  async getAll(_req: Request, res: Response): Promise<void> {
    const settings = await prisma.setting.findMany({
      where: { key: { in: [...PUBLIC_SETTING_KEYS] } },
      orderBy: { key: 'asc' }
    });
    res.json({ settings });
  }

  async updateBulk(req: Request, res: Response): Promise<void> {
    const updates = updateSettingsSchema.parse(req.body);
    const invalid = Object.keys(updates).filter((key) => !PUBLIC_SETTING_KEYS.has(key));
    if (invalid.length) {
      res.status(422).json({ error: 'Algumas configurações não são editáveis por esta tela.', fields: invalid });
      return;
    }

    const promises = Object.entries(updates).map(([key, value]) =>
      prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value }
      })
    );

    await Promise.all(promises);

    const updatedSettings = await prisma.setting.findMany({
      where: { key: { in: [...PUBLIC_SETTING_KEYS] } },
      orderBy: { key: 'asc' }
    });

    res.json({
      message: 'Configurações atualizadas com sucesso.',
      settings: updatedSettings
    });
  }
}

export const settingsController = new SettingsController();

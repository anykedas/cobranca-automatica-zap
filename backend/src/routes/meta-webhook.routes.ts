import { Router, Request, Response, NextFunction } from 'express';
import { acceptSignedWebhook, verifyWebhookChallenge } from '../services/meta/webhook.service.js';

const router = Router();

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const challenge = await verifyWebhookChallenge(req.query['hub.mode'], req.query['hub.verify_token'], req.query['hub.challenge']);
    if (challenge === null) {
      res.status(403).type('text/plain').send('Verificação do webhook recusada.');
      return;
    }
    res.status(200).type('text/plain').send(challenge);
  } catch (error) {
    next(error);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Corpo do webhook inválido.' });
      return;
    }
    const result = await acceptSignedWebhook(req.body, req.header('X-Hub-Signature-256'));
    if (!result.ok) {
      res.status(result.status).json({ error: result.status === 401 ? 'Assinatura do webhook inválida.' : 'Evento do webhook inválido.' });
      return;
    }
    res.status(200).json({ received: true, ignored: result.ignored });
  } catch (error) {
    next(error);
  }
});

export default router;

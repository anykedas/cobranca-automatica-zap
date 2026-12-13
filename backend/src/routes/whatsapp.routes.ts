import { Router } from 'express';
import { prisma } from '../config/index.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';

const router = Router();
router.use(authMiddleware);

// Mantém leitura dos vínculos antigos para relatórios e backups.
// Não há rotas de conexão, webhook ou envio pelo WhatsApp.
router.get('/', async (_req, res, next) => {
  try {
    const instances = await prisma.whatsAppInstance.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { customers: true, messages: true } } }
    });
    res.json({ instances });
  } catch (error) {
    next(error);
  }
});

export default router;
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { authMiddleware, requireAdminMiddleware } from '../middlewares/auth.middleware.js';
import { officialController } from '../controllers/official.controller.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const interactionLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });

function parseUpload(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ code: 'MEDIA_TOO_LARGE', error: 'O arquivo precisa ter até 8 MiB.' });
      return;
    }
    if (error) {
      res.status(422).json({ code: 'MEDIA_INVALID', error: 'Não foi possível ler o arquivo enviado.' });
      return;
    }
    next();
  });
}

router.use(authMiddleware, interactionLimiter);
router.get('/templates', (req, res, next) => officialController.templates(req, res, next));
router.get('/conversations', (req, res, next) => officialController.listConversations(req, res, next));
router.get('/conversations/:id/messages', (req, res, next) => officialController.messages(req, res, next));
router.post('/conversations', (req, res, next) => officialController.createConversation(req, res, next));
router.post('/conversations/:id/messages', (req, res, next) => officialController.send(req, res, next));
router.patch('/conversations/:id/read', (req, res, next) => officialController.read(req, res, next));
router.post('/media', parseUpload, (req, res, next) => officialController.upload(req, res, next));
router.get('/media/:id', (req, res, next) => officialController.media(req, res, next));
router.get('/due', (req, res, next) => officialController.due(req, res, next));
router.get('/report', (req, res, next) => officialController.report(req, res, next));
router.post('/customers/:id/pay', requireAdminMiddleware, (req, res, next) => officialController.markCustomerPaid(req, res, next));

export default router;

import { Router } from 'express';
import { historyController } from '../controllers/history.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (req, res, next) => historyController.list(req, res).catch(next));
router.post('/customer/:id/open', (req, res, next) => historyController.openContact(req, res).catch(next));
router.patch('/:id/confirm-sent', (req, res, next) => historyController.confirmSent(req, res).catch(next));

export default router;
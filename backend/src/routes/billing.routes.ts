import { Router } from 'express';
import { billingController } from '../controllers/billing.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';

const router = Router();
router.use(authMiddleware);
router.get('/settings', (req, res, next) => billingController.getSettings(req, res).catch(next));

export default router;
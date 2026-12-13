import { Router } from 'express';
import { contactCenterController } from '../controllers/contact-center.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';

const router = Router();
router.use(authMiddleware);

router.get('/', (req, res, next) => contactCenterController.list(req, res).catch(next));
router.post('/:customerId/open', (req, res, next) => contactCenterController.open(req, res).catch(next));
router.post('/:customerId/complete', (req, res, next) => contactCenterController.complete(req, res).catch(next));
router.post('/:customerId/reopen', (req, res, next) => contactCenterController.reopen(req, res).catch(next));

export default router;
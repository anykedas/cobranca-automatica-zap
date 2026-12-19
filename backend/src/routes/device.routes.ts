import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { deviceController } from '../controllers/device.controller.js';

const router = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
router.use(authMiddleware, limiter);
router.get('/status', (req, res, next) => deviceController.status(req, res, next));
router.post('/validate', (req, res, next) => deviceController.validate(req, res, next));
router.get('/', (req, res, next) => deviceController.list(req, res, next));
router.post('/', (req, res, next) => deviceController.register(req, res, next));
router.delete('/:id', (req, res, next) => deviceController.remove(req, res, next));
router.post('/:id/test', (req, res, next) => deviceController.test(req, res, next));
export default router;

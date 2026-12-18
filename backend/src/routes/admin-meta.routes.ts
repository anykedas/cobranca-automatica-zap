import { Router } from 'express';
import { adminMetaController } from '../controllers/admin-meta.controller.js';
import { authMiddleware, requireAdminMiddleware } from '../middlewares/auth.middleware.js';

const router = Router();
router.use(authMiddleware, requireAdminMiddleware);
router.get('/', (req, res, next) => adminMetaController.get(req, res, next));
router.put('/', (req, res, next) => adminMetaController.save(req, res, next));
router.post('/test', (req, res, next) => adminMetaController.test(req, res, next));
router.post('/verify-token', (req, res, next) => adminMetaController.generateVerifyToken(req, res, next));
router.patch('/mode', (req, res, next) => adminMetaController.setMode(req, res, next));
router.get('/dispatches', (req, res, next) => adminMetaController.dispatches(req, res, next));
router.get('/simulations', (req, res, next) => adminMetaController.simulations(req, res, next));
router.get('/audit', (req, res, next) => adminMetaController.audit(req, res, next));

export default router;

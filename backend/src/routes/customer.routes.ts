import { Router } from 'express';
import { customerController } from '../controllers/customer.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { officialController } from '../controllers/official.controller.js';

const router = Router();

router.use(authMiddleware);

router.get('/', (req, res, next) => customerController.list(req, res).catch(next));
router.get('/export', (req, res, next) => customerController.exportBackup(req, res).catch(next));
router.post('/import/preview', (req, res, next) => customerController.previewBackup(req, res).catch(next));
router.post('/import', (req, res, next) => customerController.importBackup(req, res).catch(next));
router.post('/:id/migrate', (req, res, next) => officialController.migrate(req, res, next));
router.patch('/:id/consent', (req, res, next) => customerController.consent(req, res).catch(next));
router.post('/', (req, res, next) => customerController.create(req, res).catch(next));
router.get('/:id', (req, res, next) => customerController.getById(req, res).catch(next));
router.put('/:id', (req, res, next) => customerController.update(req, res).catch(next));
router.delete('/:id', (req, res, next) => customerController.delete(req, res).catch(next));

export default router;

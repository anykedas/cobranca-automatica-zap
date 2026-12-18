import { Router } from 'express';
import authRoutes from './auth.routes.js';
import whatsappRoutes from './whatsapp.routes.js';
import customerRoutes from './customer.routes.js';
import billingRoutes from './billing.routes.js';
import paymentRoutes from './payment.routes.js';
import historyRoutes from './history.routes.js';
import statsRoutes from './stats.routes.js';
import settingsRoutes from './settings.routes.js';
import financeRoutes from './finance.routes.js';
import contactCenterRoutes from './contact-center.routes.js';
import officialRoutes from './official.routes.js';
import adminMetaRoutes from './admin-meta.routes.js';
import deviceRoutes from './device.routes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/whatsapp', whatsappRoutes);
router.use('/customers', customerRoutes);
router.use('/billing', billingRoutes);
router.use('/payments', paymentRoutes);
router.use('/history', historyRoutes);
router.use('/stats', statsRoutes);
router.use('/settings', settingsRoutes);
router.use('/finance', financeRoutes);
router.use('/contact-center', contactCenterRoutes);
router.use('/official', officialRoutes);
router.use('/admin/meta', adminMetaRoutes);
router.use('/devices', deviceRoutes);

export default router;

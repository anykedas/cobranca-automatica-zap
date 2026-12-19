import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { config } from './config/index.js';
import routes from './routes/index.js';
import metaWebhookRoutes from './routes/meta-webhook.routes.js';
import { errorHandler } from './middlewares/error.middleware.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      const corsError = new Error('Origem não autorizada pela política CORS.') as Error & { status?: number };
      corsError.status = 403;
      callback(corsError);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Hub-Signature-256', 'X-Client-App'],
    credentials: false
  }));

  // Lê os bytes originais para validar o HMAC antes de qualquer parse ou log.
  app.use('/webhooks/whatsapp', express.raw({ type: 'application/json', limit: '1mb' }), metaWebhookRoutes);

  app.use('/api/customers/import', express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  const requestLogger = morgan(config.nodeEnv === 'production' ? 'combined' : 'dev', {
    skip: (req) => (req.url || '').split('?')[0].startsWith('/webhooks/whatsapp')
  });
  app.use(requestLogger);

  app.get(['/health', '/api/health'], (_req, res) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'Muitas tentativas de acesso. Tente novamente mais tarde.' }
  });
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/mobile/login', authLimiter);
  app.use('/api', routes);
  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;

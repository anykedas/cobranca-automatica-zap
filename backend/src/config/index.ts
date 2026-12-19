import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || '';

if (nodeEnv === 'production' && jwtSecret.length < 64) {
  throw new Error('JWT_SECRET deve conter pelo menos 64 caracteres em produção.');
}

const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const metaGraphVersion = process.env.META_GRAPH_VERSION || 'v26.0';
if (!/^v\d+\.\d+$/.test(metaGraphVersion)) {
  throw new Error('META_GRAPH_VERSION inválida. Use o formato vNN.N.');
}
const metaTransport = process.env.META_TRANSPORT || (nodeEnv === 'production' ? 'live' : 'mock');
if (metaTransport !== 'mock' && metaTransport !== 'live') {
  throw new Error('META_TRANSPORT deve ser mock ou live.');
}
const publicBaseUrl = process.env.PUBLIC_BASE_URL || '';
// A origem do próprio sistema (painel web) é sempre permitida no CORS:
// sem isto, trocar o domínio derruba o login web com "Origem não autorizada".
if (publicBaseUrl) {
  try {
    const publicOrigin = new URL(publicBaseUrl).origin;
    if (!corsOrigins.includes(publicOrigin)) corsOrigins.push(publicOrigin);
  } catch { /* validação abaixo reporta PUBLIC_BASE_URL inválida */ }
}
if (publicBaseUrl) {
  try {
    const publicUrl = new URL(publicBaseUrl);
    if ((nodeEnv === 'production' && publicUrl.protocol !== 'https:') || publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash) {
      throw new Error();
    }
  } catch {
    throw new Error('PUBLIC_BASE_URL deve ser uma URL pública válida e HTTPS em produção.');
  }
}

export const config = {
  port: Number.parseInt(process.env.PORT || '4000', 10),
  jwtSecret: jwtSecret || 'development-only-secret-change-before-deployment',
  nodeEnv,
  corsOrigins,
  metaGraphVersion,
  metaTransport,
  metaBillingEligible: process.env.META_BILLING_ELIGIBLE === 'true',
  publicBaseUrl: publicBaseUrl.replace(/\/$/, ''),
  fcmProjectId: process.env.FCM_PROJECT_ID || '',
  googleCredentialsFile: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
  metaConfigKey: process.env.META_CONFIG_KEY || '',
  metaConfigKeyVersion: Number.parseInt(process.env.META_CONFIG_KEY_VERSION || '1', 10),
  metaConfigKeyPrevious: process.env.META_CONFIG_KEY_PREVIOUS || '',
  metaConfigKeyPreviousVersion: Number.parseInt(process.env.META_CONFIG_KEY_PREVIOUS_VERSION || '0', 10),
  mediaStorageDir: path.resolve(process.env.MEDIA_STORAGE_DIR || './var/media')
};

export const prisma = new PrismaClient();

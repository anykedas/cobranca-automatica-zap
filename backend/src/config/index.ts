import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';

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

export const config = {
  port: Number.parseInt(process.env.PORT || '4000', 10),
  jwtSecret: jwtSecret || 'development-only-secret-change-before-deployment',
  nodeEnv,
  corsOrigins
};

export const prisma = new PrismaClient();
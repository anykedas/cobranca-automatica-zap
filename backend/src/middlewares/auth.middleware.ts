import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config, prisma } from '../config/index.js';
import { AuthenticatedRequest, AuthUserPayload } from '../types/index.js';

export async function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Acesso não autorizado. Token ausente.' });
      return;
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, config.jwtSecret) as AuthUserPayload;
    if (!decoded.userId) {
      res.status(401).json({ error: 'Token inválido ou expirado.' });
      return;
    }
    if (decoded.sessionId) {
      const session = await prisma.authSession.findUnique({ where: { id: decoded.sessionId }, select: { userId: true, expiresAt: true, revokedAt: true } });
      if (!session || session.userId !== decoded.userId || session.revokedAt || session.expiresAt <= new Date()) {
        res.status(401).json({ error: 'Sessão encerrada ou expirada.' });
        return;
      }
      await prisma.authSession.update({ where: { id: decoded.sessionId }, data: { lastUsedAt: new Date() } });
    }
    const user = await prisma.user.findUnique({ where: { id: decoded.userId }, select: { id: true, email: true, role: true } });
    if (!user) {
      res.status(401).json({ error: 'Usuário não encontrado.' });
      return;
    }
    req.user = { userId: user.id, email: user.email, role: user.role, ...(decoded.sessionId ? { sessionId: decoded.sessionId } : {}) };
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido ou expirado.' });
    return;
  }
}

export async function requireAdminMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.user?.userId
      ? await prisma.user.findUnique({ where: { id: req.user.userId }, select: { role: true } })
      : null;
    if (!user || user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Acesso permitido somente a administradores.' });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Não foi possível validar a permissão de administrador.' });
  }
}

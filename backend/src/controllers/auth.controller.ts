import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma, config } from '../config/index.js';
import { AuthenticatedRequest } from '../types/index.js';

const loginSchema = z.object({
  email: z.string().email('E-mail em formato inválido'),
  password: z.string().min(1, 'A senha é obrigatória')
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Senha atual é obrigatória'),
  newPassword: z.string().min(12, 'Nova senha deve ter pelo menos 12 caracteres')
});

const updateProfileSchema = z.object({
  name: z.string().min(2, 'O nome deve ter pelo menos 2 caracteres').optional(),
  email: z.string().email('E-mail em formato inválido')
});

const mobileRefreshSchema = z.object({ refreshToken: z.string().min(32).max(256) }).strict();

const hashRefreshToken = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

function signMobileAccessToken(user: { id: string; email: string; role: string }, sessionId: string): string {
  return jwt.sign({ userId: user.id, email: user.email, role: user.role, sessionId }, config.jwtSecret, { expiresIn: '15m' });
}

export class AuthController {
  async login(req: Request, res: Response): Promise<void> {
    const { email, password } = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() }
    });

    if (!user) {
      res.status(401).json({ error: 'Credenciais inválidas. Verifique seu e-mail e senha.' });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      res.status(401).json({ error: 'Credenciais inválidas. Verifique seu e-mail e senha.' });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      config.jwtSecret,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  }

  async loginMobile(req: Request, res: Response): Promise<void> {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      res.status(401).json({ error: 'Credenciais inválidas. Verifique seu e-mail e senha.' });
      return;
    }
    const refreshToken = randomBytes(32).toString('base64url');
    const session = await prisma.authSession.create({
      data: {
        userId: user.id, refreshHash: hashRefreshToken(refreshToken), familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), lastUsedAt: new Date()
      }
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      accessToken: signMobileAccessToken(user, session.id), refreshToken, expiresIn: 900,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    });
  }

  async refreshMobile(req: Request, res: Response): Promise<void> {
    const { refreshToken } = mobileRefreshSchema.parse(req.body);
    const tokenHash = hashRefreshToken(refreshToken);
    const session = await prisma.authSession.findUnique({ where: { refreshHash: tokenHash } });
    if (!session) {
      res.status(401).json({ error: 'Sessão inválida. Entre novamente no aplicativo.' });
      return;
    }
    if (session.revokedAt) {
      await prisma.authSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      res.status(401).json({ error: 'Token de renovação reutilizado. Entre novamente no aplicativo.' });
      return;
    }
    if (session.expiresAt <= new Date()) {
      await prisma.authSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      res.status(401).json({ error: 'Sessão expirada. Entre novamente no aplicativo.' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, name: true, email: true, role: true } });
    if (!user) {
      await prisma.authSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      res.status(401).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const nextRefreshToken = randomBytes(32).toString('base64url');
    const nextSession = await prisma.$transaction(async (tx) => {
      const rotated = await tx.authSession.updateMany({
        where: { id: session.id, refreshHash: tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { revokedAt: new Date(), lastUsedAt: new Date() }
      });
      if (!rotated.count) return null;
      return tx.authSession.create({
        data: {
          userId: session.userId, refreshHash: hashRefreshToken(nextRefreshToken), familyId: session.familyId,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), lastUsedAt: new Date()
        }
      });
    });
    if (!nextSession) {
      await prisma.authSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      res.status(401).json({ error: 'A sessão já foi renovada. Entre novamente no aplicativo.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ accessToken: signMobileAccessToken(user, nextSession.id), refreshToken: nextRefreshToken, expiresIn: 900, user });
  }

  async logoutMobile(req: AuthenticatedRequest, res: Response): Promise<void> {
    const sessionId = req.user?.sessionId;
    if (sessionId) {
      const session = await prisma.authSession.findUnique({ where: { id: sessionId }, select: { familyId: true } });
      if (session) await prisma.authSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    res.status(204).send();
  }

  async me(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) {
      res.status(401).json({ error: 'Não autenticado' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { id: true, name: true, email: true, role: true, createdAt: true }
    });

    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado' });
      return;
    }

    res.json({ user });
  }

  async changePassword(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId }
    });

    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado' });
      return;
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      res.status(400).json({ error: 'A senha atual informada está incorreta.' });
      return;
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: newHash }
    });
    await prisma.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });

    res.json({ message: 'Senha alterada com sucesso.' });
  }

  async updateProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { name, email } = updateProfileSchema.parse(req.body);
    const userId = req.user!.userId;

    const normalizedEmail = email.toLowerCase().trim();

    const existing = await prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        id: { not: userId }
      }
    });

    if (existing) {
      res.status(400).json({ error: 'Este e-mail já está em uso por outro usuário.' });
      return;
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        email: normalizedEmail,
        ...(name ? { name: name.trim() } : {})
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true
      }
    });
    await prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });

    const newToken = jwt.sign(
      { userId: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      config.jwtSecret,
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Perfil e e-mail atualizados com sucesso.',
      user: updatedUser,
      token: newToken
    });
  }
}

export const authController = new AuthController();

import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const isMetaWebhook = req.originalUrl.split('?')[0] === '/webhooks/whatsapp';
  if (isMetaWebhook) {
    console.error('[Webhook Meta] Falha ao processar evento.', err?.name || 'erro interno');
    const status = err?.status === 413 ? 413 : err?.status === 400 ? 400 : 500;
    res.status(status).json({ error: status === 413 ? 'O evento excede o tamanho permitido.' : 'Não foi possível processar o evento do webhook.' });
    return;
  }
  console.error('[Erro na Aplicação]', err);

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Dados inválidos fornecidos.',
      details: err.issues.map(e => ({
        campo: e.path.join('.'),
        mensagem: e.message
      }))
    });
    return;
  }

  if (err.name === 'PrismaClientKnownRequestError') {
    if (err.code === 'P2002') {
      res.status(409).json({
        error: 'Registro duplicado. Já existe um item com estes dados únicos.'
      });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({
        error: 'Registro não encontrado.'
      });
      return;
    }
  }

  const message = err.message || 'Ocorreu um erro interno no servidor.';
  res.status(err.status || 500).json({ error: message, ...(err.code ? { code: err.code } : {}) });
}

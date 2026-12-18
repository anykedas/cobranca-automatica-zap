import { createApp } from './app.js';
import { config, prisma } from './config/index.js';
import { processPendingMediaJobs, processPendingWebhookEvents } from './services/meta/webhook.service.js';

const app = createApp();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Sistema de cobranca iniciado na porta ${config.port} (${config.nodeEnv}).`);
});

let webhookWorkerBusy = false;
let mediaWorkerBusy = false;
const activeWorkers = new Set<Promise<void>>();

const webhookWorker = setInterval(() => {
  if (webhookWorkerBusy) return;
  webhookWorkerBusy = true;
  const work = processPendingWebhookEvents(5)
    .then(() => undefined)
    .catch((error: unknown) => console.error('[Webhook Meta] Worker interrompido.', error instanceof Error ? error.name : 'erro interno'))
    .finally(() => { webhookWorkerBusy = false; activeWorkers.delete(work); });
  activeWorkers.add(work);
}, 3_000);
webhookWorker.unref();

const mediaWorker = setInterval(() => {
  if (mediaWorkerBusy) return;
  mediaWorkerBusy = true;
  const work = processPendingMediaJobs(1)
    .then(() => undefined)
    .catch((error: unknown) => console.error('[Mídia Meta] Worker interrompido.', error instanceof Error ? error.name : 'erro interno'))
    .finally(() => { mediaWorkerBusy = false; activeWorkers.delete(work); });
  activeWorkers.add(work);
}, 5_000);
mediaWorker.unref();

async function gracefulShutdown(signal: string) {
  console.log(`Sinal de parada recebido (${signal}). Encerrando...`);
  clearInterval(webhookWorker);
  clearInterval(mediaWorker);
  server.close(async () => {
    await Promise.allSettled([...activeWorkers]);
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('Erro assíncrono não tratado:', reason);
});

export default app;

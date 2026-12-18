import { createApp } from './app.js';
import { config, prisma } from './config/index.js';
import { processPendingMediaJobs, processPendingWebhookEvents } from './services/meta/webhook.service.js';
import { isSchedulerWindow, processNextBillingDispatch, runBillingScheduler, saoPauloDateKey, saoPauloHour } from './services/billing-dispatch.service.js';
import { processNextPushJob } from './services/push.service.js';

const app = createApp();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Sistema de cobranca iniciado na porta ${config.port} (${config.nodeEnv}).`);
});

let webhookWorkerBusy = false;
let mediaWorkerBusy = false;
let billingWorkerBusy = false;
let pushWorkerBusy = false;
let schedulerLastWindow = '';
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

async function schedulerTick() {
  const now = new Date();
  if (!isSchedulerWindow(now)) return;
  const windowKey = `${saoPauloDateKey(now)}:${String(saoPauloHour(now)).padStart(2, '0')}`;
  if (schedulerLastWindow === windowKey) return;
  const result = await runBillingScheduler(now);
  if (!result.skipped || result.mode === 'LOCKED') schedulerLastWindow = windowKey;
}

void schedulerTick().catch((error: unknown) => console.error('[Scheduler de cobrança] Falha na execução.', error instanceof Error ? error.name : 'erro interno'));
const schedulerWorker = setInterval(() => {
  void schedulerTick().catch((error: unknown) => console.error('[Scheduler de cobrança] Falha na execução.', error instanceof Error ? error.name : 'erro interno'));
}, 60_000);
schedulerWorker.unref();

const billingOutboxWorker = setInterval(() => {
  if (billingWorkerBusy) return;
  billingWorkerBusy = true;
  const work = processNextBillingDispatch()
    .then(() => undefined)
    .catch((error: unknown) => console.error('[Fila de cobrança] Worker interrompido.', error instanceof Error ? error.name : 'erro interno'))
    .finally(() => { billingWorkerBusy = false; activeWorkers.delete(work); });
  activeWorkers.add(work);
}, 5_000);
billingOutboxWorker.unref();

const pushWorker = setInterval(() => {
  if (pushWorkerBusy) return;
  pushWorkerBusy = true;
  const work = processNextPushJob()
    .then(() => undefined)
    .catch((error: unknown) => console.error('[Push] Worker interrompido.', error instanceof Error ? error.name : 'erro interno'))
    .finally(() => { pushWorkerBusy = false; activeWorkers.delete(work); });
  activeWorkers.add(work);
}, 3_000);
pushWorker.unref();

async function gracefulShutdown(signal: string) {
  console.log(`Sinal de parada recebido (${signal}). Encerrando...`);
  clearInterval(webhookWorker);
  clearInterval(mediaWorker);
  clearInterval(schedulerWorker);
  clearInterval(billingOutboxWorker);
  clearInterval(pushWorker);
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

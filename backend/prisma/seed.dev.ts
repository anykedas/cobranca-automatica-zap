import { PrismaClient, CustomerOriginNumber, CustomerChannel, RecurrenceType } from '@prisma/client';

const prisma = new PrismaClient();

function dueDateFromToday(daysAhead: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, 12));
}

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Seed de demonstração bloqueado. Use somente em banco local com ALLOW_DEMO_SEED=true.');
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL ausente.');
  const host = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', 'postgres'].includes(host)) {
    throw new Error('Seed de demonstração permitido somente em localhost ou no serviço local postgres.');
  }

  const account = await prisma.whatsAppAccount.upsert({
    where: { scope: 'ONE' },
    update: {},
    create: { scope: 'ONE', alias: 'Número oficial fictício', active: false }
  });

  await prisma.metaConfig.upsert({
    where: { accountId: account.id },
    update: {},
    create: { accountId: account.id, mode: 'SIMULATION', templates: {} }
  });

  const examples = [
    {
      id: 'demo-customer-one-before', name: 'Cliente fictício D-1', phone: '5511999000001',
      originNumber: CustomerOriginNumber.ONE, channel: CustomerChannel.OFFICIAL, dueDate: dueDateFromToday(1)
    },
    {
      id: 'demo-customer-one-after', name: 'Cliente fictício D+1', phone: '5511999000002',
      originNumber: CustomerOriginNumber.ONE, channel: CustomerChannel.OFFICIAL, dueDate: dueDateFromToday(-1)
    },
    {
      id: 'demo-customer-two-manual', name: 'Cliente fictício número 2', phone: '5511999000003',
      originNumber: CustomerOriginNumber.TWO, channel: CustomerChannel.MANUAL, dueDate: dueDateFromToday(2)
    }
  ];

  for (const customer of examples) {
    await prisma.customer.upsert({
      where: { id: customer.id },
      update: {
        name: customer.name, phone: customer.phone, dueDate: customer.dueDate,
        originNumber: customer.originNumber, channel: customer.channel
      },
      create: {
        ...customer, recurrence: RecurrenceType.MENSAL, amount: 39.9,
        normalizedPhone: customer.phone, status: 'ACTIVE', whatsappId: null
      }
    });
  }

  console.log('Dados fictícios de demonstração criados ou atualizados. Nenhum consentimento foi presumido.');
}

main()
  .catch((error) => {
    console.error('Falha no seed fictício:', error instanceof Error ? error.message : 'erro desconhecido');
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());

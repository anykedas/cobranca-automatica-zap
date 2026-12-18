import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';

  if (!adminEmail) {
    throw new Error('ADMIN_EMAIL é obrigatório.');
  }

  const existingAdmin = await prisma.user.findUnique({
    where: { email: adminEmail }
  });

  if (!existingAdmin) {
    if (adminPassword.length < 20) {
      throw new Error('ADMIN_PASSWORD forte (mínimo 20 caracteres) é obrigatório para criar o administrador inicial.');
    }
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.create({
      data: {
        name: 'Administrador',
        email: adminEmail,
        password: passwordHash,
        role: 'ADMIN'
      }
    });
    console.log(`[Seed] Conta administrativa inicial criada: ${adminEmail}`);
  } else {
    console.log('[Seed] Conta administrativa existente preservada.');
  }

  const defaultSettings = [
    {
      key: 'DEFAULT_MESSAGE_BEFORE',
      value: '*LEMBRETE DE FATURA* 🔔\nOlá, *{nome}*! Sua fatura de *R$ {valor}* vence em *{vencimento}*.\nPIX: {chave_pix}\nPagamento: {link_pagamento}\n_{empresa}_',
      description: 'Mensagem padrão enviada antes do vencimento'
    },
    {
      key: 'DEFAULT_MESSAGE_DUE',
      value: '*AVISO DE VENCIMENTO*\nOlá, *{nome}*! Sua fatura vence hoje, *{vencimento}*.\nValor: R$ {valor}\nPIX: {chave_pix}\nPagamento: {link_pagamento}\n_{empresa}_',
      description: 'Mensagem padrão enviada no dia do vencimento'
    },
    {
      key: 'DEFAULT_MESSAGE_AFTER',
      value: '*AVISO DE FATURA PENDENTE*\nOlá, *{nome}*! Não identificamos o pagamento de R$ {valor}, vencido em {vencimento}.\nPIX: {chave_pix}\nPagamento: {link_pagamento}\n_{empresa}_',
      description: 'Mensagem padrão enviada após o vencimento'
    },
    { key: 'PIX_KEY', value: '', description: 'Chave PIX da empresa' },
    { key: 'PAYMENT_LINK', value: '', description: 'Link de pagamento da empresa' },
    { key: 'COMPANY_NAME', value: 'Sua empresa', description: 'Nome da empresa nas mensagens' }
  ];

  for (const setting of defaultSettings) {
    await prisma.setting.upsert({
      where: { key: setting.key },
      update: {},
      create: setting
    });
  }
}

main()
  .catch((error) => {
    console.error('[Seed] Falha ao inicializar dados padrão:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

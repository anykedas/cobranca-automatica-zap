# Especificação técnica — Cobrança WhatsApp (Contato Manual)

## Objetivo

Gerenciar clientes, vencimentos, pagamentos e histórico de contatos. A aplicação prepara mensagens e abre o WhatsApp no dispositivo do operador. Não existe envio automatizado, bot, sessão de WhatsApp ou API de envio.

## Arquitetura aprovada

- Frontend: React + TypeScript + Tailwind + Vite.
- Backend: Node.js + Express + TypeScript + Zod.
- Banco: PostgreSQL 16 com Prisma.
- Infraestrutura: Docker Compose + Nginx.
- Integração de contato: link oficial Click to Chat (`https://wa.me/{telefone}?text={mensagem_codificada}`).

O tráfego do WhatsApp sai do computador/dispositivo onde o link é aberto. O backend não envia mensagens nem conecta ao WhatsApp.

## Funcionalidades

1. Cadastro, edição, exclusão, pesquisa e filtros de clientes.
2. Vencimentos: vencidos, hoje e próximos dias.
3. Registro de pagamentos e avanço do vencimento conforme recorrência.
4. Modelos de mensagens antes do vencimento, no vencimento e após o vencimento.
5. Variáveis de mensagem: nome, primeiro nome, telefone, vencimento, valor, dias de atraso, PIX, empresa e link de pagamento.
6. Ação **Abrir WhatsApp** com texto pré-preenchido.
7. Confirmação manual **Marcar contato como realizado**.
8. Histórico de contatos com data, mensagem, telefone, estágio e status.
9. Dashboard com vencimentos e métricas de contato.
10. Backup e restauração do PostgreSQL.

## Estados do histórico

- `PENDING`: registro legado pendente, quando existir.
- `OPENED`: operador acionou a abertura do link do WhatsApp; não significa mensagem enviada.
- `SENT`: operador confirmou manualmente que enviou a mensagem.
- Estados legados `DELIVERED`, `FAILED` e `CANCELLED` permanecem para preservar histórico antigo.

Para cada contato manual:
1. `POST /api/history/customer/:id/open` cria o registro `MANUAL/OPENED` e retorna o link oficial.
2. O frontend abre o link no dispositivo do usuário.
3. `PATCH /api/history/:id/confirm-sent` altera para `SENT` e grava `sentAt`.

A confirmação é idempotente para registros já marcados como `SENT`. O sistema não afirma que o WhatsApp confirmou a entrega.

## Modelo de dados e migração

- `Customer.whatsappId` torna-se opcional. Registros existentes mantêm o vínculo antigo.
- `MessageStatus` recebe o estado `OPENED`.
- `MessageHistory.openedAt` registra quando o link foi acionado.
- `MessageHistory.sentAt` é preenchido somente após confirmação manual para novos contatos.
- Instâncias antigas e histórico legado são preservados para auditoria, mas não possuem rotas de conexão, QR code, webhook ou envio.
- Scheduler, Evolution API e Redis são removidos do caminho operacional.

## Segurança

- Rotas de histórico protegidas por autenticação.
- Validação do texto e do identificador do cliente.
- Normalização do telefone para formato internacional somente com dígitos.
- Não há credenciais de WhatsApp nem endpoints de envio.
- O frontend abre links em nova aba/janela e oferece fallback clicável para WhatsApp Web.
- Respeitar consentimento e opt-out; o uso manual não garante ausência de bloqueios.

## Etapas de execução

- [x] Planejamento e aprovação do escopo.
- [x] Backup validado do banco e dos arquivos.
- [x] Desativação da Evolution API em execução.
- [x] Backend convertido para preparação e confirmação manual.
- [x] Schema Prisma ajustado para histórico e vínculo legado opcional.
- [x] Frontend adaptado para abrir WhatsApp e confirmar contato.
- [x] Executar migração Prisma no banco local.
- [x] Recriar containers sem Evolution API e Redis.
- [x] Testar autenticação, histórico, links Click to Chat, fallback Web e confirmação manual.
- [x] Verificar saúde HTTP, containers, logs e preservação dos dados.


## Central de Contatos PWA

- A Central possui progresso próprio em `contact_progress`; não altera `message_histories` nem pagamentos.
- Todos os clientes existentes são inicializados como `PENDING`, independentemente de ACTIVE/INACTIVE.
- Clientes novos recebem progresso pendente automaticamente na próxima consulta da Central.
- Ordenação: vencimento ascendente; desempate por nome.
- Estados: `PENDING`, `OPENED` e `COMPLETED`.
- Modo automático retoma o primeiro contato não concluído; o estado OPENED permanece em primeiro lugar até confirmação.
- Modo manual permite pesquisar, filtrar, abrir e reabrir contatos.
- Rotas autenticadas: GET `/api/contact-center`, POST `/:customerId/open`, POST `/:customerId/complete`, POST `/:customerId/reopen`.
- WhatsApp é aberto por link oficial `wa.me`; nenhuma mensagem é enviada automaticamente.
- PWA: manifest, ícones 192/512, service worker com cache do shell e exclusão explícita de chamadas /api do cache.
- Instalação Android exige origem HTTPS; publicação deve disponibilizar certificado válido antes de orientar a instalação.
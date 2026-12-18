# PLANO DE EXECUÇÃO AUTÔNOMA — Cobrança oficial Meta + app Android

> Este arquivo é a ordem de serviço completa. Quem executa (Codex/Luna) lê
> este plano inteiro antes de começar e executa **todas as etapas em
> sequência, sem pedir confirmação ao Rosano**. As decisões já estão tomadas
> neste documento. Ao final de cada etapa, registrar evidência em
> `STATUS-EXECUCAO.md` (criar na raiz do projeto) e fazer commit.

## 1. Missão

Evoluir o sistema atual de cobrança para:

1. **Cobrança automática pela API oficial da Meta** (WhatsApp Business
   Platform / Cloud API), **somente no número 1** (o de mais clientes,
   único com chip físico para receber SMS). O segundo número (~80
   contatos) perdeu o chip, vive só no aparelho e **não migra**: continua
   manual no celular, como hoje. Não tentar registrar esse número.
2. Cada cliente recebe **no máximo 2 mensagens automáticas por ciclo**:
   **1 dia antes do vencimento** e **1 dia depois do vencimento** (se não
   constar pagamento do ciclo). Nada além disso. Sem marketing.
3. Se o cliente responder, a automação **não responde de volta**. Ela só
   registra a conversa e dispara o alerta. Quem responde é a pessoa, pelo
   aplicativo, e a resposta sai pelo número oficial da conversa.
4. **Aplicativo Android** (APK final, **sem Android Studio**) externo —
   funciona em qualquer celular/internet — monitorando o número oficial:
   alerta forte de resposta, conversa e resposta pelo app, relatório,
   próximos vencimentos e iniciar conversa pela lista de contatos.
5. **Contatos dos dois números no sistema/app**: todos os clientes (número
   1 e número 2) cadastrados com a origem marcada. O número 2 fica como
   backup/manual, mas o app enxerga os contatos dele e o **número 1 pode
   conversar com os clientes do número 2** para migrá-los aos poucos para
   o número oficial (ação "migrar cliente" com template de apresentação/
   aviso de novo número de cobrança; depois de migrado, o cliente entra
   no automático D-1/D+1 pelo número 1).
6. **Backup de contatos no app e no painel (requisito importante)**:
   exportar todos os contatos de uma vez em **JSON** (backup completo,
   reimportável) e em **Excel/CSV** (para abrir e conferir), com nome,
   telefone, valor, vencimento, origem (número 1/2), status e observações.
   Importação do JSON de volta com conferência de duplicados. Arquivo
   gerado sob demanda, compartilhável/salvável pelo Android.
7. Fluxo de entrega: **configurar e testar local → GitHub → atualizar o
   VPS** de produção, com backup e rollback.

## 2. Contexto de referência (2026-12-18 — conferir, não presumir além disto)

- Projeto local: `C:\projetos\cobranca-whatsapp` (projeto "cobranca-zap" no
  Codex). Stack: React 18 + TypeScript + Vite + Tailwind (frontend),
  Node 22 + Express + Prisma + PostgreSQL 16 (backend), Docker Compose,
  Nginx, PWA. Hoje o envio é manual via link `wa.me`.
- GitHub: `github.com/anykedas/cobranca-automatica-zap`, branch `main`.
  Na verificação havia ~30 arquivos modificados não commitados — a Etapa 0
  resolve isso antes de qualquer código novo.
- Produção: VPS Oracle **fraco** (2 vCPU, ~1 GB RAM, disco 45 GB) em
  `~/cobranca-automatica-zap`, acesso SSH `ubuntu@147.15.81.42` com a chave
  `C:\VPS\id_rsa` deste PC. Containers `cobranca_frontend` (80/3080),
  Caddy HTTPS 443, `cobranca_backend`, `cobranca_postgres` (saudável).
  Banco com 122 clientes, 109 pagamentos, 2 instâncias de WhatsApp.
  A cobrança usa só ~44 MB de RAM: **o desenho novo continua leve**.
- Tabelas atuais relevantes: `customers` (name, phone, amount, dueDate,
  recurrence, status, whatsappId), `payments`, `settings`,
  `whatsapp_instances`, `message_histories`, `billing_logs`,
  `contact_progress`, `users`, `supplier_expenses`.
- Consultar [preços oficiais](https://business.whatsapp.com/products/platform-pricing) na ativação. Sem assinatura. Estimar entregas tarifáveis por mercado e categoria × tarifa vigente. Mensagens de serviço e utilidade na janela gratuita aplicável não entram na conta. Sem franquia presumida.
- No mesmo VPS rodam `~/noticias/cnn.py` e
  `~/alexa-app-android/tarefas.py` (Alexa/tarefas). **Não derrubar, não
  mexer.** Também não tocar na Central local (`central-local`, outro
  projeto) nem em outros projetos deste PC.

## 3. Decisões já tomadas (não perguntar, não reabrir)

| Tema | Decisão |
|---|---|
| Rota Meta | **Direta na Meta (Cloud API), sem parceiro/BSP.** **Só o número 1 migra** (tem chip/SMS). O segundo número não tem chip, não migra nunca nesta tarefa e segue manual no aparelho. |
| Horário do envio | **09:00 America/Sao_Paulo**, com conferência horária de recuperação (se o servidor estava fora às 9h, envia quando voltar, no mesmo dia). |
| Mensagens | Só D-1 e D+1, templates de **utilidade** pt-BR (textos na Etapa 2). Quem pagou o ciclo não recebe D+1. Opt-out registrado nunca recebe. |
| Resposta automática | **Nenhuma.** Cliente respondeu → alerta + conversa no app. |
| App Android | **React Native + Expo (TypeScript), sem Android Studio.** APK gerado pelo **EAS Build** (nuvem) em perfil `preview` (APK instalável direto). Se o EAS exigir conta/login do Rosano, gerar também o caminho local por CLI (JDK + Android SDK command-line + Gradle) e deixar o comando pronto — registrar em STATUS o que faltou. |
| Push | **Firebase Cloud Messaging (FCM)**, prioridade alta. |
| Fila/worker | Sem Redis/serviço novo: fila e travas no PostgreSQL, worker dentro do backend. VPS fraco manda. |
| Deploy | Imagem construída **fora do VPS** (neste PC ou GitHub Actions). No VPS só pull/up. Backup do banco antes de migration/deploy, rollback documentado e testado. |
| Envio real | Só liga com credenciais Meta reais configuradas pelo painel **e** templates aprovados. Sem isso, tudo roda em **modo simulação** (gera a lista, não envia) e a ativação vira pendência externa registrada — nunca fingir envio. |

## 4. Regras inegociáveis

1. **Não pedir confirmação.** Decidir pelo plano; decisão nova necessária →
   escolher a opção mais simples/segura, registrar em `STATUS-EXECUCAO.md`
   e seguir.
2. **Nunca** religar API não oficial de WhatsApp, nunca enviar mensagem
   real de teste para cliente, nunca usar dado real de cliente em ambiente
   local/teste (seed fictício).
3. Segredos (token Meta, segredo de webhook, chave FCM, `.env`) **fora do
   Git**, fora de logs, fora de prints. Só nomes de variáveis no código.
4. Nunca `docker compose down -v`, nunca apagar volume/banco, nunca
   migration sem backup antes.
5. VPS fraco: **nenhum build no VPS**, nenhum serviço pesado novo, logs com
   rotação/limite.
6. Cada etapa termina com: testes rodados (resultado real), commit com
   mensagem clara, linha de evidência em `STATUS-EXECUCAO.md`. Teste que
   falhou não se apaga nem se desativa — corrige-se a causa.
7. Se algo externo travar (conta Meta, verificação da empresa, template
   aguardando aprovação, conta Expo/Firebase), **não parar a tarefa**:
   concluir tudo que depende de código com mock/ambiente de teste, registrar
   a pendência externa exata em STATUS e seguir para as próximas etapas.

## 5. Etapas

### Etapa 0 — Base limpa e checkpoint
- Investigar os arquivos modificados (`git diff`): separar fim-de-linha de
  mudança real; preservar mudança real em commit próprio, descartar só
  ruído comprovado. Working tree limpa ao final.
- Rodar a suíte atual (backend `npm test` + build, frontend build) e
  registrar o resultado como linha de base.
- Backup do banco de produção (script existente) guardado fora do VPS ou em
  pasta de backups do VPS com data; registrar caminho/tamanho em STATUS.
- Criar branch `codex/whatsapp-oficial` e atualizar `STATUS-EXECUCAO.md`.
- **Aceite:** tree limpa, testes de base registrados, backup feito, branch
  criada. Commit.

**Implementação e verificação da etapa 0**

- Referência local 18/12/2026, main 8614267. Antes de editar, criar codex/whatsapp-oficial a partir do estado revisado, registrar HEAD, origin, status, diff staged/unstaged, modos e git ls-files --eol. Os 31 rastreados modificados deram zero linhas com git diff --ignore-cr-at-eol --numstat. Conferir byte a byte normalizando apenas CRLF, preservar originais e mudanças do usuário separadamente. Não usar reset/clean nem adicionar PROMPT-ASTRA.txt e PROMPT-TAREFA.txt. Se necessário usar worktree limpo, levar ambos os MD e alterações pertinentes. Garantir LF de *.sh via .gitattributes. Trabalhar com staging explícito.
- Node 22, npm ci por pasta, backend npm run prisma:generate antes do build (hoje tsc vem primeiro), npm test (hoje só backend/test/date.util.test.ts), npm run build em ambos e npm audit como na CI. Separar .env de teste, portas, nomes fixos de containers e volume. Conferir arquitetura, espaço, projeto Compose, proxy e contagens agregadas no VPS quando acessível. Dados do servidor abaixo são histórico, não evidência atual.
- scripts/backup.sh produz backups/backup_*.tar.gz com database.dump -Fc e purga após 30 dias. Proteger acesso, reservar cópia fora da rotação, verificar SHA-256, tar e pg_restore -l. Ensaiar restauração isolada com dados fictícios. Sem acesso, seguir localmente e bloquear só mudanças remotas.

### Etapa 1 — Modelo de dados (Prisma + migration)
Novas tabelas (nomes finais a critério do executor, mantendo o sentido):
- `whatsapp_accounts`: número oficial (phoneNumberId, wabaId, display
  number, apelido, ativo, piloto ou não). Token **não** vai no banco em
  texto puro — criptografia conforme abaixo.
- `conversations`: cliente (opcional), conta WhatsApp, telefone do cliente,
  última mensagem, janela de 24h expira em, não lidas, status.
- `messages`: conversa, direção (in/out), tipo (texto/mídia/template),
  corpo, mídia (id/url local), `wamid` único, status
  (queued/sent/delivered/read/failed/received), timestamps, erro.
- `billing_dispatches`: cliente, ciclo (vencimento completo), tipo
  (D_MENOS_1/D_MAIS_1), conta, template, status
  (enfileirado/enviado/entregue/lido/falhou/cancelado_pago/
  cancelado_optout), `wamid`, tentativas. **Unique (cliente, ciclo, tipo)**
  — é a trava anti-duplicidade.
- `webhook_events`: payload bruto, tipo, processado em, erro (auditoria e
  reprocesso).
- `devices`: usuário, token FCM, plataforma, último uso (push do app).
- Opt-out no cliente: campo/flag + data + origem.
- Migration aditiva (não quebra o sistema manual atual), seed fictício de
  desenvolvimento. Testes da migration em banco descartável.
- **Aceite:** migration e rollback da aplicação testados em ambiente de teste, sistema atual
  continua funcionando local. Commit.

**Implementação e verificação da etapa 1**

- Em backend/prisma/migrations há apenas 20261210030000_contact_center, dependente de customers. scripts/install.sh e update.sh usam db push. Congelar schema anterior, inspecionar _prisma_migrations e comparar estrutura real com prisma migrate diff. Criar baseline anterior a 20261210 a partir do schema legado sem ContactProgress e seu enum. Reproduzir sequência vazia → baseline → contact_center → oficial. Em banco existente usar migrate resolve --applied só para migrações sem registro cujos efeitos completos já estejam comprovados. Preservar SQL e checksum da antiga. Divergência exige reconciliação aditiva ensaiada antes de deploy. Proibir db push/reset em produção. Testar também clone estrutural gerado via db push legado com fixtures e comparar contagens, FKs, índices e diff final vazio.
- Separar origem histórica de canal atual. Manter Customer.whatsappId e WhatsAppInstance para filtros, histórico, despesas e relatórios. Mapear IDs estáveis pelos dados da linha e conferir contagens (1 maior com chip, 2 manual), nunca pela ordem do GET /api/whatsapp. Adicionar originNumber (ONE/TWO/UNKNOWN), channel (MANUAL/OFFICIAL), migrationStatus, migratedAt, normalizedPhone indexado, optInAt/Source, optOutAt/Source. Backfill idempotente e auditável, 1 identificado oficial, 2 manual, nulos ou ambíguos em revisão sem disparo. Não inferir consentimento. Não apagar instâncias (cascade em despesas). Bloquear exclusão que perderia histórico financeiro ou de envio, oferecer inativação.
- Conta lógica única ONE ligada à instância 1, IDs Meta únicos anuláveis em simulação. Conversa unique(accountId,peerWaId), lastInboundAt, lastReadMessageId, pendingReply. Mensagem com clientRequestId único por conta, autor, providerTimestamp, dispatchId único opcional e índice (conversationId,createdAt,id). Usar enums próprios, preservar MessageHistory, BillingLog e ContactProgress manuais. Fila com nextAttemptAt, leaseUntil, attemptId, lastErrorCode, índice (status,nextAttemptAt). Eventos com hash e itens deduplicáveis. Criar auth_sessions (userId, refreshHash, expiresAt, revokedAt), push_jobs unique(messageId,deviceId), registro de migração único por cliente ligado à mensagem e auditoria de alterações com usuário/data. FKs restritivas para auditoria. Seed fictício separado de prisma/seed.ts executado em todo startup.
- O schema real usa `whatsapp_accounts` para `scope=ONE`, `phoneNumberId`, `wabaId`, número/apelido, `active` e `pilotAt`; `meta_config` guarda `accountId` único, `version`, `mode` padrão `SIMULATION`, `templates` JSON, `testedVersion`, `testedTransport`, `testedAt`, `webhookVerifiedAt`, `updatedBy`, `createdAt` e `updatedAt` (não há `pilotAt` nessa tabela); `meta_secrets` guarda tipo, ciphertext, nonce, tag, `keyVersion` e `updatedAt`, único por conta/tipo; `meta_audit` guarda `actorId`, ação, nomes dos campos, resultado e `createdAt`. A migration deve preservar esses papéis e não duplicar `pilotAt`.
- Implementação atual: AES-256-GCM, chave Base64 de 32 bytes somente no ambiente do servidor, nonce novo por gravação e AAD ligado ao accountId/tipo do segredo; `keyVersion` seleciona a chave atual ou anterior durante rotação. Falha de chave bloqueia integração sem apagar ciphertext; rotação transacional verifica leitura antes de remover a chave antiga. Mudança e auditoria são atômicas; auditoria registra quem, quando, ação, nomes de campos e resultado, nunca valores secretos. `settings.controller.ts` lista configurações genéricas: não guardar credenciais Meta ali e manter restritas as chaves públicas conhecidas.

### Etapa 2 — Módulo Meta Cloud API + templates
- Cliente Graph API tipado: enviar template, enviar texto (janela 24h),
  enviar mídia, marcar como lida, baixar mídia recebida. Timeout, retry com
  backoff só em erro transitório, erro da Meta mapeado e registrado.
- Modo **mock** completo para desenvolvimento/teste (sem rede), controlado
  por variável de ambiente; produção nunca usa mock sem aviso em STATUS.
- Templates pt-BR categoria utilidade, variáveis nome/valor/vencimento e
  Pix/link das configurações existentes:
  - `lembrete_vencimento`: aviso educado de vencimento amanhã.
  - `aviso_vencido`: aviso educado de vencimento ontem, com Pix/link.
  - `retomada_contato`: para iniciar conversa fora da janela de 24h.
  - `aviso_novo_numero`: apresentação do número 1 aos clientes do número 2
    (aviso de que a cobrança passa a vir deste número). Texto neutro de
    serviço; se a Meta classificar como marketing, conferir tarifa e permissão específicas e usar só na migração, uma vez por cliente.
  Textos neutros, sem promoção (não virar marketing). Arquivo
  `docs/whatsapp/templates.md` com os textos exatos e o passo a passo de
  submissão/aprovação na Meta.
- **Aceite:** testes unitários do cliente (mock) verdes; templates
  documentados. Commit.

**Implementação e verificação da etapa 2**

- Arquivos reais: `backend/src/services/meta/config.service.ts`, `encryption.service.ts`, `cloud-api.client.ts` e `templates.ts`; configuração em `backend/src/config/index.ts`/`.env.example`. O painel recebe token de acesso e App Secret por `PUT /api/admin/meta`; omitir um segredo mantém o valor anterior. O token de verificação é gerado e cifrado imediatamente por `POST /api/admin/meta/verify-token`, que o retorna uma única vez com a URL pública do webhook, `Cache-Control: no-store` e `Pragma: no-cache`; a tela permite copiar ambos. Não existe segundo salvamento do token por PUT. Se for perdido, gerar substituto e atualizar a Meta: isso invalida a verificação anterior e volta a configuração para simulação. `GET /api/admin/meta` devolve apenas `configured` e máscara, jamais o segredo completo; depois de recarregar, o token gerado também só aparece mascarado. Não guardar valores no `localStorage`, telemetria, logs ou cache.
- `POST /api/admin/meta/test` consulta somente metadados pela Graph API (número, associação à WABA e modelos paginados), compara nome/idioma/categoria/status e explica o resultado em pt-BR; não envia mensagem. Em `META_TRANSPORT=mock`, o resultado identifica simulação e não prova conexão Meta. O teste valida acesso de leitura/token e IDs, não valida o App Secret nem entrega de webhook; o App Secret é usado para HMAC SHA-256 do corpo recebido e a validação de evento/assinatura ocorre no webhook. Alteração da configuração incrementa versão, volta para `SIMULATION` e invalida os testes/webhook anteriores. Não aceitar resultado obsoleto após edição.
- Os arquivos reais do cliente/mock são `backend/src/services/meta/cloud-api.client.ts` (inclui `MockMetaCloudApiClient`) e `templates.ts`; transporte/versão/chaves/base pública e Firebase vêm de `backend/src/config/index.ts`, `.env.example` e Compose. Fixar `META_GRAPH_VERSION` suportada, `META_CONFIG_KEY`, `PUBLIC_BASE_URL`, `META_TRANSPORT=mock|live`, `FCM_PROJECT_ID` e `GOOGLE_APPLICATION_CREDENTIALS` montado somente leitura. Validar configuração no início e mostrar o motivo de bloqueio. Separar transporte, permissão de envio humano e modo da rotina. Mock não usa rede; simulação do scheduler não chama transporte. Nenhuma rota recebe remetente ou token do cliente.
- POST /{phoneNumberId}/messages, upload /{phoneNumberId}/media, GET /{mediaId} e download autenticado restrito à origem Meta validada. Testar payload, idioma pt_BR, ordem de parâmetros, erros 4xx, 429, 5xx, timeout e resposta sem ID. Política de repetição da etapa 4 vale para todo POST de mensagem.
- Propostas para submissão em docs/whatsapp/templates.md, com exemplos fictícios, categoria efetiva, idioma, ID, versão e aprovação por modelo. Vincular BillingService.loadSettings em backend/src/services/billing.service.ts, PIX_KEY e PAYMENT_LINK. Nunca enviar placeholders vazios ou mensagem livre das regras manuais. Se faltar parâmetro, bloquear e explicar ou usar variante previamente aprovada.
  - lembrete_vencimento — “Olá, {{1}}. Sua fatura de R$ {{2}} vence amanhã, {{3}}. Se já pagou, desconsidere este lembrete.”
  - aviso_vencido — “Olá, {{1}}. Ainda não identificamos o pagamento de R$ {{2}} com vencimento ontem, {{3}}. Pix {{4}} ou link {{5}}. Se já pagou, desconsidere.”
  - retomada_contato — “Olá, {{1}}. Podemos continuar o atendimento sobre sua fatura de {{2}} por aqui?” Usar só com contexto real.
  - aviso_novo_numero — “Olá, {{1}}. Este é o novo número de atendimento da {{2}} para suas faturas. Salve este contato para falar conosco.” Usar nome da empresa. Os dois últimos exigem ação humana individual, nunca cron.

### Etapa 3 — Webhook de entrada
- `GET /webhooks/whatsapp` (verificação com token salvo cifrado) e
  `POST /webhooks/whatsapp` (HMAC SHA-256 com o App Secret salvo cifrado) com
  validação de assinatura `X-Hub-Signature-256`; sem assinatura válida,
  rejeita.
- Responde 200 rápido, grava `webhook_events`, processa: mensagem recebida
  (cria/atualiza conversa, salva mensagem, janela de 24h, não lidas++,
  dispara push), status de saída (atualiza `messages` e
  `billing_dispatches`), mídia recebida (baixa e guarda local com limite de
  tamanho/tipo).
- Idempotente por `wamid`/id do evento: reenvio da Meta não duplica
  conversa, mensagem nem push.
- **Aceite:** testes com payloads de exemplo da Meta (texto, mídia, status,
  duplicado, assinatura inválida) verdes. Commit.

**Implementação e verificação da etapa 3**

- Extrair criação de app para backend/src/app.ts sem listen e deixar servidor e ciclo de workers em index.ts. Montar routes/meta-webhook.routes.ts antes de express.json e morgan. GET compara hub.mode e hub.verify_token e devolve hub.challenge puro ou 403. POST express.raw limitado, HMAC SHA-256 com App Secret decriptado nos bytes originais, tamanho e comparação em tempo constante antes do parse. 401 assinatura ruim, 400 inválido, 5xx se persistência falhar. Não logar query de verificação em Caddy, frontend/nginx.conf ou Express. Validar WABA e phone_number_id, ignorar conta alheia sem efeitos.
- Processar todos entry/changes/messages/statuses. Em transação inserir inbound único por wamid, atualizar janela pelo maior timestamp recebido +24h, incrementar só não lidas novas, enfileirar um alerta por dispositivo. Número desconhecido abre conversa sem cadastrar devedor. Status por wamid+estado+timestamp, reconciliar órfãos antes/depois do retorno Graph, não regredir lido para enviado. Tratar falha separada. Retomar eventos interrompidos e isolar erros após limite. Nenhum caminho de entrada envia resposta. SAIR/PARAR inequívoco bloqueia telefone e cancela fila sem mensagem. Permitir registro manual de outras solicitações.
- Backend read_only, /tmp efêmero. Montar volume persistente privado gravável por node, nomes aleatórios, validar bytes/MIME e extensão, streaming até 8 MiB por arquivo, download via endpoint autenticado, quota e limpeza programada (30 dias para mídia e bruto, manter metadados e deduplicação). Falha de mídia não perde texto ou alerta. Testar lote misto, replay concorrente, ordem invertida, mídia inválida, disco cheio e falha entre gravação e processamento.

### Etapa 4 — Scheduler de cobrança D-1/D+1
- Job diário 09:00 America/Sao_Paulo + conferência horária de recuperação;
  trava por advisory lock no Postgres (uma execução por vez).
- Regras: cliente ativo, telefone válido, sem opt-out; D-1 se vence amanhã;
  D+1 se venceu ontem **e** sem pagamento do ciclo; respeitar recorrência e
  o `dueDate` existentes; canal atual do cliente (campo novo no cadastro;
  só clientes do canal oficial, inclusive migrados, entram no automático, os do segundo número
  seguem no fluxo manual atual).
- Modos: `desligado`, `simulacao` (grava simulação separada, não envia),
  `ativo`. Padrão de instalação: **simulação**. Interruptor no painel.
- Falha de envio: retry limitado com registro; erro permanente (número
  inválido/opt-out da Meta) marca e não insiste.
- **Aceite:** testes cobrindo D-1, D+1, já pagou, opt-out, duplicidade,
  recuperação de horário, virada de mês/ano e fevereiro. Commit.

**Implementação e verificação da etapa 4**

- Criar services/billing-dispatch.service.ts e workers/{scheduler,outbox}.ts em backend/src. Iniciar após banco pronto, parar aquisição e aguardar tarefas no gracefulShutdown. Relógio injetável, dia civil em São Paulo, datas de negócio normalizadas a 12 UTC por utils/date.util.ts. Rodar às 09h, nas horas seguintes e no boot após 09h, até 23h59 locais. Sem recuperar dias anteriores. pg_try_advisory_xact_lock em transação curta para seleção e inserção. unique(customerId,dueDateReference,stage), referência é vencimento civil completo, não paidAt nem mês do envio. Usar só BEFORE_DUE e AFTER_DUE no domínio oficial. Quando não há linha `MetaConfig`, o scheduler usa `SIMULATION` (padrão seguro coerente com schema/painel); apenas `OFF` explícito interrompe a simulação.
- PaymentService.markAsPaid já salva Payment.dueDateReference e avança Customer.dueDate em 1/3/6/12 meses. Não avançar no job. Levar leitura para dentro da transação com trava de cliente e referência esperada na baixa para evitar duplo avanço. Cancelar dispatch não enviado do ciclo junto com MessageHistory pendente. Indexar payments(customerId,dueDateReference). Comparar data civil inclusive registros legados com hora diferente. Revalidar antes do POST modo, dia, vencimento, canal, consentimento, telefone único, status ACTIVE, valor, bloqueios e ausência de pagamento nos dois casos. Edição/inativação/opt-out invalidam pendências. Registrar corrida se pagamento ocorrer após início do POST.
- Simulação registra candidato e motivos de exclusão sem consumir a chave real (tabela billing_simulations separada com data e execução). Em ativo selecionar de novo, nunca promover lote simulado. OFF interrompe aquisição inclusive retentativas. Worker pequeno com FOR UPDATE SKIP LOCKED e lease, marcar SENDING antes da rede e persistir wamid ao aceitar. Repetir somente rejeição comprovadamente transitória sem aceite, máximo 3 tentativas no dia com espera crescente e Retry-After. Timeout ambíguo, queda após POST ou lease vencido em SENDING → UNKNOWN, reconciliar via webhook e referência opaca de correlação, sem reenvio cego. Não prometer entrega exatamente uma vez. Testar duas réplicas, restart, pausa, troca de modo, alteração de data, pagamento concorrente, telefone compartilhado e todas recorrências.

### Etapa 5 — API para o aplicativo
Endpoints autenticados (mesmo login do painel, token renovável, revogável):
- conversas (número oficial, busca, não lidas),
  conversa detalhada, enviar resposta (texto/mídia; valida janela de 24h e
  devolve erro claro + opção de template fora dela), marcar lida;
- contatos/clientes (busca, iniciar conversa), próximos vencimentos
  (7/30 dias + vencidos), relatório (a vencer, vencidos, pagos no mês,
  disparos por status, respostas pendentes);
- registrar/remover token FCM do aparelho; teste de push;
- exportar contatos (JSON completo e CSV/Excel), importar JSON com
  deduplicação, e ação de migrar cliente do número 2 para o número 1
  (registra origem, data e status da migração).
- Rate limit, validação Zod, sem vazar dado de um número no outro.
- **Aceite:** testes de API verdes, contrato documentado em
  `docs/whatsapp/api-app.md`. Commit.

**Implementação e verificação da etapa 5**

Contrato sob /api em backend/src/routes/index.ts, novos arquivos official.routes.ts e admin-meta.routes.ts, controllers e services correspondentes. Validar Zod estrito, limites por usuário/IP, paginação por cursor, erros pt-BR com código estável. 401 sessão, 403 permissão, 409 conflito/janela, 413 tamanho, 422 dados, 429 limite. Verificar vínculo conta/recurso no servidor, nunca aceitar URL Graph arbitrária.
- Hoje auth.controller.ts emite JWT 7d em login e updateProfile e auth.middleware.ts confia no payload. Manter login web compatível, criar POST /auth/mobile/login, /auth/refresh e /auth/logout, acesso curto com sessionId, renovar com token aleatório rotativo armazenado por hash, invalidar reutilização, logout, troca de senha e dispositivo. Validar sessão e usuário atuais. Para administração exigir ADMIN consultado no banco em cada ação inclusive leitura e teste, independentemente do JWT. Testar rebaixamento, sessão expirada, acesso cruzado e concorrência na renovação.
- GET /official/conversations?search=&unread=&cursor=, GET /official/conversations/:id/messages, POST /official/conversations com customerId (abre sem enviar), POST /official/conversations/:id/messages com clientRequestId mais texto, mídia ou template permitido, PATCH /official/conversations/:id/read até mensagem indicada. POST /official/media multipart e GET /official/media/:id. Janela aberta só enquanto agora < lastInboundAt +24h, conferir novamente no worker. Retornar expiresAt e templates válidos. Lida não significa respondida. Pendente se última entrada ainda sem resposta humana aceita. Atualizar por polling incremental com pausa em background.
- Reusar GET /customers com filtros originNumber/channel e busca, PUT /customers/:id com schemas ampliados, PATCH /customers/:id/consent com data e fonte. POST /customers/:id/migrate por operador cria aviso único pela conta 1, estado pendente até delivered/read, então transação muda canal e grava migratedAt, preserva origem TWO e whatsappId. Falha mantém manual, ambíguo aguarda conciliação. Conversar não migra. Mock só muda fixtures locais. GET /official/due?days=7|30&overdue=true (hoje inclusive, limite superior exclusivo, vencidos à parte), GET /official/report?month=YYYY-MM com quantidades e somas decimais por canal, pagamentos por paidAt local, fila e pendências separadas de simulação. PUT/DELETE /devices/:id e POST /devices/:id/test do usuário atual, renovar token FCM e inativar inválidos.
- API real sob `backend/src/routes/admin-meta.routes.ts` e `backend/src/controllers/admin-meta.controller.ts`; o router aplica `authMiddleware` e `requireAdminMiddleware` em todas as rotas, e a navegação/renderização web também oculta essas telas a não administradores. Contrato conferido no controller: `GET /api/admin/meta` retorna estado sanitizado, versão, IDs, URL pública, nomes/idiomas, status de transporte/elegibilidade e somente `configured`/máscara dos segredos; `PUT /api/admin/meta` valida esquema estrito e salva IDs, número exibido/apelido e os quatro pares nome/idioma; segredo omitido mantém o valor cifrado anterior. `POST /api/admin/meta/test` consulta metadados da configuração já salva, sem enviar mensagem; `POST /api/admin/meta/verify-token` gera, cifra e persiste o token antes de retorná-lo uma única vez junto da URL; `PATCH /api/admin/meta/mode` controla `OFF`/`SIMULATION`/`ACTIVE` e valida pré-requisitos no servidor. `GET /api/admin/meta/dispatches`, `/simulations` e `/audit` mostram fila, simulações e auditoria sem valores secretos. Não há endpoint genérico de decriptação. Toda rota administrativa exige ADMIN no servidor; ocultar navegação é apenas apresentação, nunca controle de acesso.
- O painel visual é para Rosano preencher na ativação, sem editar arquivo nem operar servidor: token de acesso da API, ID do número de telefone (`phoneNumberId`), ID da conta WhatsApp Business (`wabaId`), App Secret (usado no HMAC de `X-Hub-Signature-256` do POST de webhook), quatro nomes/idiomas (`lembrete_vencimento`, `aviso_vencido`, `retomada_contato`, `aviso_novo_numero`), URL do webhook com botão copiar, token de verificação gerado pelo sistema e copiável uma única vez, botão “Testar conexão”, indicador pt-BR e modo de envio. O GET nunca devolve segredos completos; os campos secretos usam entrada vazia após salvar, com apenas indicação de configurado/máscara e opção de deixar vazio para manter. O token de verificação aparece só na resposta sem cache e na memória temporária da tela; não fica no navegador. O modo inicial é `SIMULATION`; a chave AES-256-GCM permanece provisionada somente no ambiente do servidor e nunca é um campo do painel.
- Modelo conferido no Prisma: `WhatsAppAccount` guarda `phoneNumberId`, `wabaId`, `displayNumber`, `alias`, `active` e `pilotAt`; `MetaConfig` guarda modo, versão, templates JSON, teste/versão/transporte, validação do webhook e `updatedBy`; `MetaSecret` guarda somente ciphertext/nonce/tag/keyVersion por conta e tipo (`ACCESS_TOKEN`, `APP_SECRET`, `VERIFY_TOKEN`); `MetaAudit` guarda ator, ação, lista de nomes de campos, resultado e data. Save, geração/rotação do verify token e mudança de modo registram auditoria sem valores. O teste de conexão confirma leitura/associação/número/modelos; não valida o App Secret (isso acontece pela assinatura real do webhook) nem envia mensagem.
- Evoluir customer.routes.ts, customer.controller.ts, customer.service.ts e ContactsBackupPanel.tsx. GET /customers/export?format=json|csv sem filtros retorna TODOS em uma operação, inclusive inativos, migrados e sem vínculo, sem paginação. JSON 2.0 mantém version/exportedAt/total/contacts da 1.0, inclui ID estável, nome, telefone original/normalizado, amount decimal textual ou null, dueDate YYYY-MM-DD, recurrence, status, notes, customMessage, whatsappId/Name/Phone, origem, canal, migração, consentimento e bloqueios. Só contatos, sem chats, credenciais ou pagamentos. CSV UTF-8 BOM separado por ponto e vírgula, aspas, quebras, acentos, telefone como texto e proteção contra fórmulas. CSV compatível com Excel atende ao requisito.
- POST /customers/import/preview e POST /customers/import usando mesmo parser para contacts, rawContent, JSON antigo/lista e CSV existente, preserve/override e skip/update. Validar versão, limites, total, campos e duplicados dentro do arquivo e banco. Hoje Map por telefone sobrescreve colisões. Usar ID estável com conferência de telefone, depois telefone normalizado + origem inequívoca, nunca fundir pessoas ambíguas. Preservar registros distintos com IDs próprios em restauração vazia. Resolver instância por mapeamento seguro, não impor default nem impedir importação sem instância. Revisar normalizePhone e testar DDD 55, com/sem DDI e números incertos sem alterar originais. Prévia sem escrita com contagens, conflitos e erros por linha, padrão pular. Revalidar no commit transacional, impedir sobrescrever baixa recente, remover opt-out, fabricar consentimento ou ativar disparo por upload. Em base nova guardar metadados restaurados sob revisão antes de habilitar. Testar ida e volta campo a campo e reimportação idempotente. Ajustar limite atual 1 MB apenas na rota e proxy, processar arquivos maiores em lotes internos com uma ação e resumo final.

### Etapa 6 — Painel web
- Telas novas no painel atual: Conversas (número oficial), status da
  integração (contas, modo do scheduler, últimos disparos/erros), fila de
  disparos D-1/D+1 com simulação, opt-out no cadastro do cliente, conta
  WhatsApp por cliente.
- Visual consistente com o painel existente, pt-BR, responsivo.
- **Aceite:** build verde, telas conferidas no navegador local com seed
  fictício (screenshot em STATUS). Commit.

**Implementação e verificação da etapa 6**

- frontend/src/App.tsx usa currentTab. Atualizar mapa de títulos, components/Sidebar.tsx, Header.tsx, types/index.ts, services/api.ts e context/AuthContext.tsx. Criar pages/Conversations.tsx, MetaIntegration.tsx e Dispatches.tsx. Busca, não lidas, pendências, detalhe, anexo, janela e erro recuperável. Fila por data/etapa/status, motivos de exclusão e simulação destacada. Separar BillingRules.tsx e MessageHistory.tsx manuais de templates e eventos reais.
- Tela real `frontend/src/pages/MetaIntegration.tsx`, montada por `frontend/src/App.tsx`, somente para `ADMIN` também no backend. Campos visuais confirmados no código: token de acesso da API; `phoneNumberId`; `wabaId`; App Secret (HMAC do webhook); número exibido opcional e apelido; nome exato e idioma dos quatro modelos; URL do webhook com botão copiar; botão gerar token de verificação e exibir/copiar uma única vez; botão “Testar conexão”; indicador, última verificação, modo e elegibilidade; controles `Desligado` (`OFF`), `Simulação` (`SIMULATION`) e `Ativo` (`ACTIVE`). Mensagens e erros devem permanecer em português simples. Após salvar, os inputs secretos são limpos; a API só devolve estado configurado/máscara. O token gerado só existe integralmente na resposta `no-store` e na memória temporária da tela. Salvar, testar e alterar modo são ações separadas. O teste consulta a configuração salva e não envia mensagem. Gerar um token substituto invalida o teste/verificação anteriores, força `SIMULATION` e exige atualizar a Meta antes de validar webhook de novo. A URL só pode ser copiada quando `PUBLIC_BASE_URL` formar a URL HTTPS pública. Sem persistência em `localStorage`, telemetria ou cache.
- Auditoria real aparece em `frontend/src/pages/Dispatches.tsx` e vem de `GET /api/admin/meta/audit`: ator, horário, ação, nomes dos campos e resultado, sem conteúdo secreto. Em mudança de credencial/ID/template, salvar incrementa a versão, põe o modo em `SIMULATION` e invalida conexão/webhook anteriores. A geração do token faz o mesmo. Revisar qualquer mudança sensível antes de tentar modo ativo; a chave `META_CONFIG_KEY` não é configurada pelo painel.
- Customers.tsx deve editar origem no cadastro, mostrar canal, consentimento, opt-out, migração e conflitos. Backup.tsx e Customers.tsx já montam ContactsBackupPanel, retirar promessa de exportar conversas e trava whatsapps.length === 0. Botões “Todos em JSON” e “Todos em Excel/CSV” ignoram filtros. Conferir Dashboard, Financial.tsx (wa.me direto), ContactCenter, App e serviços de histórico. Redirecionar contato oficial para conversa interna. Manter wa.me só como ação manual apropriada, sinalizar aparelho 2 pois o link não escolhe remetente. Proteger também /history/customer/:id/open e /contact-center/:customerId/open. Testar navegação móvel/desktop, teclado, estados vazios, erro, perfil comum e administrador, inspecionar rede sem segredos nas respostas salvas.

### Etapa 7 — App Android (Expo/React Native, sem Android Studio)
Pasta `app-android/` no repositório. TypeScript, Expo Router e abas:
- **Conversas**: lista do número oficial, não lidas, busca; conversa com envio de texto e foto/anexo, indicador da
  janela de 24h e aviso + template quando fora dela.
- **Vencimentos**: próximos e vencidos, tocar abre/inicia conversa.
- **Contatos**: clientes dos dois números com selo de origem (número 1 /
  número 2-backup), iniciar conversa pelo número 1 com qualquer um deles,
  ação "migrar para o número 1" nos clientes do número 2.
- **Backup** (na aba Contatos): botão exportar todos os contatos em JSON e
  em Excel/CSV, salvar/compartilhar pelo Android; importar JSON ou CSV com
  prévia do servidor antes de confirmar.
- **Relatório**: resumo do mês e pendências.
- **Alertas (requisito nº 1)**: FCM prioridade alta, canal de notificação
  de importância máxima com som/vibração, toque abre a conversa certa;
  tela "Saúde do alerta" guiando permissão de notificação, isenção de
  bateria e ajustes do canal, com botão de teste. App fechado tem que alertar.
- Login persistente e renovável; funciona em qualquer internet (HTTPS para
  o VPS); tratamento de offline/erro sem perder mensagem digitada.
- Build: **EAS Build perfil `preview` gerando APK**; `eas.json` e
  `docs/whatsapp/app-android.md` com o passo a passo de gerar/instalar/
  atualizar o APK sem Android Studio. Se faltar conta Expo/Firebase do
  Rosano, deixar tudo pronto e registrar a pendência exata.
- **Aceite:** typecheck/lint/Expo Doctor verdes e configuração pública
  válida; APK assinado gerado, instalado e abertura verificada quando
  houver projeto EAS, assinatura e dispositivo. Se esses acessos externos
  faltarem, registrar que o APK e o teste físico não foram entregues,
  indicar o bloqueio e deixar os comandos reprodutíveis em STATUS. Commit.

**Implementação e verificação da etapa 7**

- Implementação atual: `app-android/App.tsx` concentra login, contatos, conversas, envio humano, vencimentos/relatório, alertas e backup; `src/api.ts` guarda sessão, URL, rascunhos e IDs idempotentes com SecureStore e renova access token. `src/app/_layout.tsx`, `index.tsx` e `[tab].tsx` registram Expo Router. A tela de backup fica dentro de Contatos, percorre a exportação completa do servidor e importa JSON/CSV após prévia. Não existem pastas `src/screens/navigation/services/storage`; não criar essa estrutura sem necessidade.
- `app.config.ts` associa `firebase/google-services.json` somente quando esse arquivo local existir e `.gitignore` exclui Firebase e contas de serviço. `expo-notifications` registra token FCM nativo, canal de alta importância e notificação genérica; toque abre conversa pelo ID. A saúde do alerta explica permissão, bateria e a limitação de parada forçada. Push real depende das credenciais Firebase no app e servidor.
- `eas.json` usa perfil `preview` e `android.buildType: apk`; `package.json` tem `build:apk`, lint e typecheck. O APK requer vincular o projeto Expo existente (falta `extra.eas.projectId`), login EAS e assinatura remota. Não há build local alternativo neste PC (sem Java, SDK Android ou ADB). Não substituir o APK por AAB, Expo Go, bundle ou apenas comando.
- Guia operacional e fluxograma em `docs/whatsapp/app-android.md`; instruções curtas em `app-android/README.md`. O estado atual confirma lint, typecheck, Expo config e Doctor, mas nenhum APK foi emitido ou instalado. Sem autenticação EAS/Firebase e sem aparelho, assinatura, push com app encerrado e atualização ficam pendentes, não aprovados.

### Etapa 8 — Teste ponta a ponta local
- Docker local completo (backend, frontend, Postgres) com mock da Meta:
  simular webhook de resposta → conversa aparece → push registrado →
  resposta pelo app/API sai pelo mock → status atualiza.
- Scheduler em simulação com seed fictício cobrindo os casos da Etapa 4;
  conferir a lista gerada manualmente contra o seed.
- Suíte completa verde (backend, frontend, app typecheck). Registrar
  comandos e resultados em STATUS. Commit.

**Implementação e verificação da etapa 8**

- Estrutura real está em `backend/test/*.test.ts`: testes unitários de datas/telefones/Meta/cifra/webhook e integrações isoladas `api.test.ts`, `auth.test.ts`, `dispatch.test.ts`, `webhook.test.ts`. Não criar uma falsa suíte de componentes: a inspeção web visual e os seus fixtures foram registrados na Etapa 6. Para mobile, a validação disponível é lint, typecheck, Expo config/Doctor; não há framework de componentes/emulador configurado.
- CI `.github/workflows/ci.yml`: PostgreSQL 16, cinco bancos isolados, `migrate deploy` + diff Prisma, testes unitários, integrações HTTP de API/auth/dispatch/webhook/rotação de chave, builds/audits de backend e frontend, lint/typecheck/Expo config/Doctor/audit Android. Após todos verdes em `main`, `publish-images` constrói e publica backend/frontend por SHA completo no GHCR em runner GitHub, arquitetura `linux/amd64`. O YAML foi parseado localmente; somente o GitHub pode fornecer o resultado oficial dos jobs.
- Integração local contra o container descartável `cobranca-official-migration-test-20261218` passou: API 1/1 (permissões, segredos mascarados, teste Meta mock sem mensagem, importação/exportação e bloqueios ONE/TWO/UNKNOWN), auth 1/1, dispatch 5/5, webhook 3/3 e rotação 1/1. `npm test`: 16 passaram, 7 integrações condicionais corretamente puladas sem flags. Builds backend/frontend passaram; mobile lint/typecheck/config passou; auditorias encontraram zero vulnerabilidades. Nenhum teste chamou Meta ou FCM externos.
- O APK/FCM em aparelho e a sequência completa com app em primeiro plano, fundo, processo encerrado e inicialização fria não podem ser atestados enquanto faltarem vínculo/login EAS, Firebase e aparelho. A integração HTTP simulada comprova o contrato de backend; não substitui essa validação física. Não declarar a etapa nativa ponta a ponta aprovada sem esse artefato.
- Oráculo D-1/D+1 e bloqueios estão descritos e já foram exercitados pela integração da Etapa 4; datas civis SP, virada de mês/ano, fevereiro bissexto, faixa 09:00–23:59, pagamento concorrente, opt-out, consentimento, canal manual e telefone duplicado têm evidência nessa etapa. Webhook repetido/status e conteúdo FCM genérico foram cobertos nas Etapas 3 e 5. Testes usam clientes injetados e bases descartáveis.

### Etapa 9 — GitHub e deploy no VPS (envio ainda em simulação)
- Push da branch, CI verde, merge em `main` (ou PR mergeado) e publicação das imagens imutáveis com o SHA completo; o workflow atual não exige tag de versão.
- Imagem construída fora do VPS; deploy por SSH com o procedimento do
  projeto: backup do banco → pull → migration → up → healthcheck → conferir
  painel e webhook público HTTPS → rollback pronto e descrito.
- Scheduler sobe em **simulação**; conferir a lista real gerada (sem
  enviar) e registrar quantos receberiam D-1/D+1.
- Não derrubar Alexa/tarefas nem outros containers; conferir `docker ps`
  e memória depois.
- **Aceite:** produção no ar com o código novo, envio desligado/simulado,
  rollback documentado. Commit de documentação.

**Implementação e verificação da etapa 9**

- Workflow continua em PR, `main`, `release/**` e `workflow_dispatch`; imagens só publicam depois dos quatro jobs passarem num push/disparo em `main`. `.github/workflows/ci.yml` constrói backend/frontend no runner e usa SHA completo imutável, sem tag `latest`. `docker-compose.yml` permanece para desenvolvimento; `docker-compose.release.yml` remove os campos `build`, exige SHA e faz pull. `scripts/install.sh`, `update.sh` e `prepare-migrations.sh` usam esse overlay; update não compila código no VPS. `scripts/rollback.sh <SHA>` reverte somente as imagens e não altera migrations/dados. `docs/whatsapp/deploy.md` registra credencial de pull do GHCR, arquitetura, backup e healthchecks.
- `scripts/backup.sh` inclui dump PostgreSQL e o volume nomeado de mídia, calcula SHA-256 e exclui `.env`. Em backend ligado ou parado, localizar e validar o volume e montá-lo somente leitura em helper `postgres:16-alpine`, sem rede, credenciais ou capabilities, como UID `1000:1000` (usuário `node`, dono do diretório `0700`). Não tentar ler `/data/media` com `docker exec --user 0`: o backend remove capabilities e root também não consegue atravessar esse diretório. Se container/volume não puder ser identificado, falhar fechado. O teste mock valida volume com arquivo nos dois estados e ausência de backup final sem volume. `scripts/restore.sh` valida entradas/tipos e catálogo, pede confirmação e mantém suporte a backup antigo sem mídia. A chave Meta fica fora do dump e tem recuperação documentada separadamente.
- `scripts/ensure-meta-key.sh` gera uma chave Base64 de 32 bytes uma vez, restringe `.env` a 600, preserva chave válida e falha fechado se não consegue conferir banco existente ou encontra ciphertext sem chave. A consulta direta ao container deve usar `docker exec` (sem `-T`, opção exclusiva de `docker compose exec`); validar esse caminho com mock no CI. `scripts/rotate-meta-key.sh <admin-id>` faz backup, para só o backend, preserva a chave anterior temporariamente, recriptografa em transação, audita autor/campos sem valores, força SIMULATION e só remove a chave antiga após sucesso. `backend/src/ops/rotate-meta-key.ts` é compilado na imagem e o teste isolado cobre os três segredos, invalidação de verificações e auditoria.
- Configuração Meta (IDs, tokens, App Secret, modelos, webhook e modo `OFF/SIMULATION/ACTIVE`) é feita no painel visual após publicação; Rosano não edita arquivos nem opera servidor para cadastrar esses dados. A chave `META_CONFIG_KEY` é provisionada uma vez pelo script operacional no ambiente do backend e permanece fora do painel, banco em claro e APK; não pode ser perdida/trocada no restart. Esta etapa ainda não publica nem provisiona credenciais Meta/Firebase nem domínio. Nunca imprimir/copiar segredos em logs. `APP_IMAGE_TAG` é sobrescrito com o SHA validado no `main`; `DEPLOY_IMAGE_TAG` permite selecionar o SHA explicitamente.
- `docker compose config --quiet` passou nos modos local e release com `.env.example`; os YAMLs de Actions/Compose foram parseados e `bash -n` dos scripts operacionais passou com Git Bash. Builds Docker locais backend/frontend passaram fora do VPS; a imagem backend contém o CLI de rotação. Depois do merge, CI remota e publicação GHCR são evidência separada registrada em `STATUS-EXECUCAO.md`.
- PRs #3–#5 foram integrados em `main` (`d0a179c`, `d3fb043`, `a74abde`); CI run 14 e run 16 passaram e publicaram imagens imutáveis backend/frontend, acessíveis por pull anônimo. O preflight confirmou `x86_64`, 18 GB livres, PostgreSQL saudável e Caddy fora do projeto Compose. `cobranca_redis` e `cobranca_evolution` estão parados, mas compartilham o projeto Compose; por isso os scripts não podem usar `--remove-orphans`. O backend legado não tinha `/data/media`; o backup cria um `media.tar.gz` vazio válido.
- Antes de publicar, confira checkout limpo, SHA/digests, arquitetura, acesso ao GHCR, espaço, `.env` e diretório `backups/` protegido, saúde do banco e estado de containers vizinhos. Em 18/12/2026 foi validado no VPS o backup `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_110359.tar.gz` (1,7 MB; SHA-256 `fdf0b8a0ad5c305f8a06de3b27d0efe465c86017eba6267c6bc133d2fe417274`): tem somente `database.dump` e `media.tar.gz`, passou `pg_restore --list`, e o arquivo de mídia tem zero entradas. O diretório precisou de propriedade `ubuntu:ubuntu` e modo `700` para o script conseguir gravar; `.env` não foi incluído.
- PR #5 corrigiu `docker exec -T`, acrescentou mock no CI e foi mergeado no SHA `a74abde`; os run 15/16 passaram e as imagens foram publicadas. O VPS validou a chave gerada com `.env` modo `600` e iniciou o update pelo SHA `a74abde`. O backup imediatamente anterior às migrations é `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_111747.tar.gz`, 1,7 MB, SHA-256 `dc8e8e172be02a381e697d9dd0855565a21d57126aaedd1478a1ff6c50cec2a3`; contém somente dump PostgreSQL e arquivo de mídia vazio válido, e seu catálogo passou `pg_restore --list`.
- PR #6 (`b930d5f`) corrigiu o seed legado para preservar ADMIN existente; PR #7 (`b0b82ef`) corrigiu backup da mídia com backend parado. CI run 21 passou em seis jobs e publicou imagens backend/frontend imutáveis pelo SHA completo. O deploy de `b0b82ef` ocorreu em 18/12/2026: baseline e migrations já estavam aplicadas, `migrate deploy` foi no-op, chave Meta existente foi validada e não houve mudança de schema.
- Backup de recuperação pré-deploy `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_113651.tar.gz` SHA-256 `1760b65bfb17050b6c808eac4d5a24da62bf6425fb5ac14f1d3ddc990d60ee7c`; backup automático pós-deploy `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_114342.tar.gz` SHA-256 `869d915e1298f0a8f4eac6e97884b91a0ed48ccb55b1cf2e1ed3185571c764b3`. Ambos contêm somente dump PostgreSQL+mídia, passaram `pg_restore --list` e não contêm arquivos de mídia nem `.env`.
- O primeiro boot do SHA novo encontrou `JWT_SECRET` de 48 caracteres, abaixo do mínimo de 64 em produção. O backend foi parado; foi gerada nova chave aleatória com 64 caracteres, `.env` manteve permissão `600`, nenhuma chave foi exibida ou commitada. Isso revoga tokens de login anteriores; autenticação ADMIN foi refeita com sucesso. Nenhum outro serviço foi removido ou reconfigurado.
- Primeira verificação pós-deploy (`b0b82ef`, antes de gravar uma linha de configuração explícita): backend/frontend/PostgreSQL healthy; frontend e `/api/health` HTTP 200; login ADMIN e GET autenticado `/api/admin/meta` e `/api/customers` retornaram 200; GET do webhook inválido 403 e POST sem assinatura 401. Contagens agregadas: 122 customers, 109 payments e 2 WhatsApp instances; sete migrations; zero `meta_secrets`, `meta_config`, `billing_dispatches` e envios. O modo seguro implícito era `SIMULATION`, conta ONE inativa. Redis/Evolution foram preservados; Caddy/EvePulse não foram alterados. Não houve chamada live à Meta. Estado atualizado após PR #10/#11 consta logo abaixo.
- `gh auth status` não tem sessão CLI local; os PRs foram enviados/geridos pela integração GitHub conectada. Após deploy, conferidos `/api/health`, login e consultas autenticadas, rejeição de GET webhook inválido e POST sem assinatura, zero envios, espaço e containers vizinhos. Rollback de software fica documentado em `scripts/rollback.sh` e `docs/whatsapp/deploy.md`, volta apenas imagens pelo SHA anterior e preserva migrations aditivas; não fazer rollback em produção apenas para exercitá-lo.
- O preflight de produção confirmou arquitetura `amd64`, espaço, manifests de imagens, `.env` e diretório de backups protegido, saúde PostgreSQL e estado dos containers vizinhos. O backup de ambas as etapas foi restaurado em modo catálogo por `pg_restore --list`; uma restauração destrutiva no banco ativo não foi feita.
- PR #10 (`1ebb6d6`, merge `7c7290f`) corrigiu a divergência entre UI/schema e scheduler: sem registro `MetaConfig`, o scheduler agora usa `SIMULATION`; somente `OFF` explícito interrompe a simulação. O CI run `50323787851` passou nos quatro jobs de validação e publicou as imagens imutáveis. A primeira tentativa de implantar esse SHA parou no backup porque root sem `CAP_DAC_OVERRIDE` não podia atravessar `/data/media` modo `0700`; ela não chegou a atualizar o checkout, migrar ou reiniciar serviços.
- PR #11 (`35329c3`, merge `4b09f69`) fez o backup ler o volume nomeado por helper restrito, tanto com backend ligado quanto parado. O CI run `50324884864` passou nos quatro jobs e publicou as imagens. CI Linux cobriu mídia com arquivo nos dois estados e ausência de volume. O helper também foi comprovado no VPS em modo somente leitura.
- Deploy de `4b09f69a81bfc2557721a43a38fcdf9e8f3ca896`: backup pré-deploy `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_122030.tar.gz`, 1,8 MB, SHA-256 `eb235509ae226cb6324e963296073983db93e0792607d9fe718ec9d37a701c0e`; contém só dump PostgreSQL e mídia, `pg_restore --list` passou, arquivo de mídia sem arquivos e nenhum `.env`. `migrate deploy` confirmou sete migrations e nenhuma pendente; `META_CONFIG_KEY` foi preservada. A checagem de health imediata do script encontrou o frontend em `starting` e retornou 1; na conferência posterior, depois de dez segundos, os três serviços estavam `healthy`, as imagens backend/frontend mostravam o SHA completo e o frontend e `/api/health` responderam HTTP 200. O aviso de containers órfãos refere-se a Redis/Evolution parados, preservados sem `--remove-orphans`.
- Estado agregado verificado depois do deploy: 122 clientes, 109 pagamentos, 2 instâncias, `MetaConfig=SIMULATION`, zero segredos Meta, zero dispatches, três simulações inelegíveis e zero elegíveis. Sem envio real ou chamada à Meta. A URL HTTPS do webhook continua indisponível enquanto `PUBLIC_BASE_URL` e domínio/TLS não existirem.
- Falha de saúde, drift ou disparo indevido interrompe avanço. Desabilitar worker e transporte, preservar eventos e desconhecidos, voltar digests anteriores mantendo esquema aditivo. Ensaiar localmente. Em desastre restaurar backup em banco/volume separados, validar e reconciliar escritas posteriores antes de troca. `scripts/restore.sh` substitui banco e mídia quando presentes e exige confirmação; nunca executar às cegas. Sem acesso remoto documentar exatamente até onde chegou.

### Etapa 10 — Ativação real (só com política e externos prontos)
Primeiro verificar novamente a política oficial e a elegibilidade do caso de cobrança. A consulta de 18/12/2026 encontrou cobrança de dívidas na lista proibida; isso é um bloqueio duro para registro, teste de uso, piloto, corte e envio até confirmação oficial escrita aplicável ou mudança de política. Enquanto bloqueado, não colar credenciais reais no painel, não registrar/desligar o número 1, não cadastrar cartão e manter scheduler `OFF`/`SIMULATION`. Se a elegibilidade for esclarecida no futuro, só então executar a sequência abaixo, pelo painel/portais, sem editar arquivos nem mexer no servidor:
- Conta Meta verificada, número 1 registrado na Cloud API, token
  de longa duração e segredos salvos pelo painel, templates
  aprovados, webhook assinado na Meta, Firebase configurado e APK instalado
  em pelo menos um celular.
- Teste real controlado: 1 mensagem para número do próprio Rosano, resposta
  dele, alerta no app, resposta pelo app. Só depois ligar o scheduler
  `ativo` no número 1. O segundo número não entra (sem chip).
- Se qualquer item externo faltar: deixar checklist exato em STATUS
  (o que falta, onde clica, o que colar onde) e **não** ligar envio real.
- **Não existe plano/assinatura para comprar na Meta**: paga-se por
  mensagem entregue. O cartão de crédito é
  cadastrado pelo Rosano em business.facebook.com → Configurações do
  negócio → Contas do WhatsApp → Configurações de pagamento → Formas de
  pagamento → Adicionar (país Brasil, conferir moeda disponível e condições antes de salvar). Nunca pedir o cartão no chat/código.
- **Só o número 1 migra** (decisão do Rosano em 2026-12-18): é o de mais
  clientes e o único com chip para receber o SMS de registro. O segundo
  número (~80 contatos) perdeu o chip, está só no aparelho e **não pode
  ser registrado na API** — continua manual no celular, fora do escopo.
  Na ativação do número 1: backup das conversas, excluir a conta dentro
  do aplicativo **somente na hora, com o Rosano presente e o chip
  recebendo SMS**, e registrar na Cloud API com o código recebido.
  Depois disso esse número não fica mais online no celular físico: vive
  na API da Meta + nosso sistema/app. Grupos, status e listas de
  transmissão não vão para a API. As Etapas 0–9 **não dependem** disso:
  executam já, com mock/simulação.

**Implementação e verificação da etapa 10**

- Antes de qualquer corte verificar elegibilidade na [política oficial em português](https://business.whatsapp.com/policy/preview?lang=pt_BR). Na consulta de 18/12/2026, a página lista cobrança de dívidas entre os produtos/serviços proibidos e informa que a proibição vale mesmo com licenças/registros locais. Como o sistema envia lembretes de cobrança D-1/D+1, a ativação e até o piloto de cobrança ficam bloqueados enquanto a Meta não confirmar por escrito que um uso específico é permitido ou a política mudar. Manter scheduler OFF/SIMULATION, `META_BILLING_ELIGIBLE=false`, sem mensagem real nem retirada do número 1 do aparelho. Nunca contornar a classificação.
- Só após o desbloqueio, deploy em simulação e APK/dispositivo prontos, conferir export/backup de todos os contatos e as conversas do número 1. Com Rosano presente e o chip recebendo SMS, registrar somente o número 1 na Cloud API (se exigir exclusão da conta no aplicativo, fazê-lo exclusivamente nesse momento e pelo titular); confirmar que deixa de ficar online no telefone físico. Em seguida, no painel visual, colar token da API, Phone Number ID, WABA ID e App Secret, ajustar nomes/idiomas dos modelos e salvar. Gerar o token de webhook, copiar o token exibido uma vez e a URL do painel para Meta for Developers → Webhooks; assinar `messages`, vincular app à WABA e validar desafio GET e evento POST com HMAC. Conferir no WhatsApp Manager os modelos e pagamento, confirmar que o número conectado é a linha 1 e então executar o teste de leitura de metadados. A ordem é obrigatória: se a Meta devolve `CONNECTED`, `testConnection` marca a conta ativa e muda para `OFFICIAL` todos os clientes `originNumber=ONE, channel=MANUAL`. Rollback de software não recupera a conta do celular.
- Apenas após elegibilidade oficial comprovada poderá haver piloto controlado para destino próprio, ida/retorno, alerta e resposta humana. Sem isso, não testar ao vivo. Só depois do piloto permitido, modelos aprovados, webhook/dispositivo saudáveis e consentimentos verificados poderá ser considerada ativação. Revalidar no worker, bloquear modelo suspenso e registrar incidentes. OFF bloqueia saídas e mantém entrada; SIMULATION não envia. O cartão permanece para o Rosano cadastrar somente na ativação permitida; não há assinatura/compra prévia.

### Etapa 11 — Fechamento
- Atualizar README e `docs/whatsapp/` (arquitetura, operação, templates,
  app, deploy/rollback, custos).
- `STATUS-EXECUCAO.md` completo: etapa por etapa, testes, commits, o que
  está no ar, o que está em simulação e pendências externas.
- Conferir o checklist de aceite abaixo item a item, com evidência.

**Implementação e verificação da etapa 11**

- Entregar também guia ilustrado sanitizado de ativação pelo painel, recuperação/rotação de chave, versão do APK e matriz de evidência com links para cada teste, release e pendência. Já há fluxogramas sanitizados em `docs/whatsapp/app-android.md`, `deploy.md` e `chaves-e-segredos.md`. Registrar commits em STATUS sem inventar tag ou SHA de artefato. Itens sem evidência externa continuam pendentes; não marcar APK, CI remota ou produção como entregues.

## 6. Checklist de aceite (todos, ou pendência externa registrada)

- [x] Primeira versão do plano/status/runbook integrada por PR #8 (`e5a454e`); quatro jobs de validação passaram e a publicação foi corretamente pulada por ser documentação.
- [x] Evidência final dos PRs #10/#11, dos CI runs `50323787851`/`50324884864`, do backup e do deploy com SHA foi acrescentada ao plano, status e runbook; o modo Meta continua em simulação.
- [x] Migrations aplicadas nas bases locais descartáveis e no VPS; backup PostgreSQL+mídia pré-deploy validado; backend/frontend do SHA `4b09f69a81bfc2557721a43a38fcdf9e8f3ca896` implantados e saudáveis; frontend e `/api/health` HTTP 200; scheduler em `SIMULATION` sem segredos, dispatches ou envios. Evidência e a checagem transitória de `starting` em `STATUS-EXECUCAO.md`.
- [x] Rollback de aplicação documentado e limitado a imagens imutáveis; migrations e dados permanecem aditivos. Não foi feito rollback em produção apenas para ensaio; recuperação de dados requer restauração isolada antes de troca.
- [x] Webhook valida assinatura, é idempotente e registra; integração HTTP passou em base descartável.
- [x] Scheduler D-1/D+1 passou nos testes de calendário/eligibilidade e simulação local e de produção. No primeiro deploy foram observadas duas simulações do candidato D-1 inelegível por `CHANNEL_NOT_OFFICIAL`; após PR #10/#11 há três linhas agregadas de simulação e zero elegíveis, com zero dispatches e zero envios.
- [x] Automação nunca responde cliente; respostas continuam humanas.
- [ ] APK assinado sem Android Studio e alerta com app fechado: vínculo/login/assinatura EAS, Firebase e aparelho pendentes e descritos em STATUS.
- [x] Resposta humana pela API/app usa conversa oficial ONE no teste mock; instalação física pendente.
- [ ] Relatório, vencimentos e início de conversa foram implementados, mas dependem de validação física do app.
- [x] Contatos TWO e ONE, backup JSON/CSV e migração individual estão cobertos por implementação e integração mock; validação física e abertura visual no Excel pendentes.
- [x] PostgreSQL, backend e frontend do VPS saudáveis após deploy; consultas agregadas confirmam 122 clientes, 109 pagamentos e 2 instâncias preservadas. Redis/Evolution continuam parados e preservados; Caddy e EvePulse não foram alterados. Configuração única explícita `SIMULATION` (`meta_config=1`), `meta_secrets=0`, `billing_dispatches=0`; três linhas de simulação, zero elegíveis e nenhuma mensagem real.
- [x] Nenhum segredo foi incluído no Git; nenhum envio real foi feito sem elegibilidade/template aprovado.

- [x] Tela visual de Integração Meta disponível no painel web, sem Rosano editar arquivo/servidor para cadastrar credenciais: token da API, Phone Number ID, WABA ID, App Secret, nomes/idiomas dos quatro modelos, controle para copiar URL, token de webhook gerado e mostrado/copiável uma vez, teste de conexão sem mensagem, status pt-BR e modos desligado/simulação/ativo.
- [ ] URL HTTPS do webhook disponível para copiar na produção: depende de domínio/DNS com TLS e `PUBLIC_BASE_URL` válido no ambiente do servidor. No estado atual não há domínio HTTPS configurado; não colar URL HTTP ou IP na Meta.
- [x] API administrativa exige ADMIN; segredo salvo fica cifrado no PostgreSQL (AES-256-GCM; chave apenas no ambiente do servidor), nunca volta inteiro após a gravação, e campos ficam mascarados. Auditoria tem ator/data/ação/campos/resultado sem valores; teste de API verificou 403 para operador, ciphertext sem texto claro, resposta sem credenciais e token de webhook ausente do GET posterior.
- [x] O teste Meta mock é explicitamente marcado como simulação e não libera ativação. O modo ACTIVE é recusado sem elegibilidade, número validado, teste live vigente, chave, credenciais, webhook e modelos aprovados. Nenhum teste fez chamada externa.
- [x] Configuração Meta visual revisada contra schema, rotas, controller, serviço e tela: token API, Phone Number ID, WABA ID e App Secret; nomes/idiomas de quatro templates; modo OFF/SIMULATION/ACTIVE; URL e verify token gerado/copiável; botão de conexão e indicador em português. O token de verificação é persistido cifrado antes da única exibição; substituir segredo/configuração invalida estado anterior e retorna a simulação.
- [x] Segurança/aceite do painel: apenas ADMIN nas rotas; campos de segredo nunca são preenchidos novamente nem retornados em claro após salvar; AES-256-GCM com chave somente no ambiente servidor; auditoria de ator, data, ação, nomes dos campos e resultado, sem valor; teste de conexão lê metadados e nunca envia; App Secret é verificado pelo HMAC do webhook, não pelo botão de conexão.
- [x] Número 2 continua manual e nunca foi registrado na Meta. Origem/migração individual preservadas; JSON reimportável repetido sem duplicar e CSV verificado pelo teste de contrato.
- [ ] Política vigente da Meta permite cobrança: a página oficial consultada lista cobrança de dívidas como proibida. Não ativar enquanto não existir confirmação oficial de permissão aplicável ou mudança da política.
- [ ] Antes de qualquer teste live, conferir escopo e elegibilidade: no código, uma resposta CONNECTED no `testConnection` também ativa o canal oficial para clientes `originNumber=ONE` que estejam manuais. Portanto o teste real só pode ocorrer após o gate de política, backup, conferência do número 1 e decisão de corte; o teste mock não reproduz nem valida esse efeito.

`[ ]` indica pendência real. STATUS deve registrar a evidência externa que falta; não converter ausência de credencial, aparelho, CI ou elegibilidade em aprovação.

## 7. Como terminar

Quando todas as etapas executáveis estiverem concluídas e o checklist
conferido (com pendências externas, se houver, listadas em
`STATUS-EXECUCAO.md`), responder **exatamente** com a frase abaixo,
seguida de um resumo curto do que foi entregue e das pendências externas:

✅ TAREFA FINALIZADA — cobrança oficial Meta + app Android entregues conforme o plano.

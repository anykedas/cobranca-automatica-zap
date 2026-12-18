# Status da execução — cobrança oficial e Android

**18/12/2026 · Execução ativa na branch `codex/whatsapp-oficial`.** As etapas seguem na ordem do plano. Nenhum envio real ou migration de produção foi feito.

## Registro de etapas

Para cada etapa, manter testes, comandos, resultados reais, correções, caminhos de evidência sem dados pessoais, decisões e commit. Diferenciar mock, simulação e produção.

| Etapa | Estado | Evidência e commit |
|---|---|---|
| 0 | Aprovado | Branch e checkpoint `b5e8c35`; backup verificado; baseline Node 22 aprovada |
| 1 | Aprovado | Schema e migration commit `8446343`; criptografia efetiva de segredos segue na etapa 2 |
| 2 | Aprovado | Cliente API, mock, AES-GCM, templates, migrations e 12/12 testes; commit `6928100` |
| 3 | Aprovado | Webhook e mídia commit `b385575`; 15/15 testes integrados, migrações vazia/legada sem drift |
| 4 | Aprovado | Scheduler e outbox commit `9763a89`; cenários de simulação e worker injetado passaram |
| 5 | Aprovado | API móvel e integrações locais; commits de código `c65fc66` e `85f0f94`; teste API 1/1 no banco descartável |
| 6 | Aprovado | Painel Meta, caixa oficial, origens/consentimento e backup JSON/CSV; commit `efbe56a`; build web e inspeção visual local |
| 7 | Pendente externo | App e guia commit `923face`; lint/typecheck/Expo config/Doctor verdes; falta projeto EAS vinculado, sessão e assinatura para APK, Firebase e aparelho para alerta físico |
| 8 | Aprovado local / CI externa pendente | Integrações locais, migrations, builds e audits passaram; workflow commit `9eaf812`; não foi possível executar Actions oficiais sem autenticação/push GitHub |
| 9 | Pendente | GitHub, imagem, backup, deploy e rollback |
| 10 | Pendente | Elegibilidade Meta, ativação e piloto |
| 11 | Pendente | Guias, checklist e fechamento |

## Etapa 0 · 18/12/2026

- HEAD de base `8614267cbce1f0b6c81e144e772eaff55ad17e1f`, igual a `origin/main`. Branch `codex/whatsapp-oficial`; commit de checkpoint `b5e8c35`.
- As 31 alterações rastreadas iniciais não tinham diferenças de conteúdo ao ignorar CRLF. `core.filemode=false` está configurado somente neste clone para evitar falsos diffs do Windows. `.env` segue ignorado. Os arquivos-fonte locais `ADENDO-PAINEL.txt`, `PROMPT-ASTRA.txt` e `PROMPT-TAREFA.txt` permanecem intocados e fora do Git via `.git/info/exclude`.
- SSH somente leitura confirmou VPS no commit `c23a846`, 45 GB na raiz, 28 GB usados e 18 GB livres. Frontend, backend e PostgreSQL da cobrança estavam em execução, PostgreSQL saudável. `evepulse-license-production-mysql-1` estava `unhealthy` e não foi tocado.
- Backup em `/home/ubuntu/backups/cobranca-whatsapp/backup_20261218_075340.tar.gz`, cópia local em `C:\VPS\backups\cobranca-whatsapp\backup_20261218_075340.tar.gz`, 1,7 MB. SHA-256 nos dois lados `384d439c9293d291c928f6cbcbe6308d1916709ede8d58a8462e0966e5bcbaf6`. Conteúdo tar e catálogo `pg_restore -l` validados dentro do PostgreSQL. Primeira chamada de `pg_restore` no host falhou porque o binário não está instalado ali. A validação foi refeita pelo container e passou.
- Produção no início tinha 122 clientes, 109 pagamentos, 2 instâncias. Baseline local Node 24.20/npm 11.19 e Node 22.24/npm 10.9: `npm ci`, backend `npm test` 5/5, builds backend e frontend e `npm audit` em ambos passaram sem vulnerabilidades. Prisma avisou sobre detecção de OpenSSL somente no container Alpine, mas a geração do cliente terminou. O CI usa Ubuntu.
- Arquivos de aplicação ainda não foram enviados à produção.

## Etapa 1 · 18/12/2026

- `backend/prisma/schema.prisma` ampliado com origem/canal/consentimento, conta Meta, conversas, mensagens, fila, simulações, eventos e itens de webhook, dispositivos, push, sessões, segredos cifrados, auditoria e migração individual. Índices únicos cobrem conversation/account, `wamid`, request id, push por dispositivo e `(cliente, vencimento, etapa)`. `Payment` indexa vencimento de referência. Customer mantém os relacionamentos manuais existentes.
- Criado `backend/test/fixtures/schema.legacy.prisma` e migration baseline `20261201000000_legacy_baseline`, antes da migration existente `20261210030000_contact_center`. O diff de schema conectado à produção, consultado dentro do container, resultou `-- This is an empty migration.`. Produção tem apenas a migration contact center marcada como aplicada. Nenhuma alteração foi feita na produção.
- Migration `20261218010000_official_meta_app` aditiva. Backfill identifica ONE e TWO somente quando as duas instâncias têm contagens distintas, deixa relações ambíguas como UNKNOWN, preserva todo canal como MANUAL e não cria consentimento. `normalizedPhone` é preenchido preservando a normalização usada pelo serviço existente.
- Banco descartável PostgreSQL 16, completamente separado da produção. Banco vazio recebeu as três migrations e `migrate diff` ficou vazio. Em banco legado criado do fixture com quatro clientes fictícios e um pagamento, `migrate resolve --applied` simulou o histórico existente e a nova migration preservou o pagamento. Backfill final classificou dois clientes ONE, um TWO e um UNKNOWN; diff final vazio. Um primeiro ensaio revelou referência SQL inválida na junção. O SQL foi corrigido e o cenário repetido com sucesso. O banco descartável de uma tentativa interrompida permanece isolado no contêiner local de teste.
- `backend/prisma/seed.dev.ts` cria apenas três contatos fictícios, sem consentimento. Exige `ALLOW_DEMO_SEED=true`, ambiente diferente de produção e host local (`localhost`, `127.0.0.1` ou serviço Compose `postgres`). Executado com sucesso na base vazia. Tentativa com `NODE_ENV=production` foi bloqueada antes de conectar.
- Commit da etapa 1 `8446343`. Depois da migration/schema/seed, `npx prisma generate`, `npm run build` e `npm test` passaram (5/5). O teste de dados reais permaneceu agregado.
- Divergência de inventário a resolver na importação: produção tem 99 clientes associados à instância com maior contagem, 22 à segunda e 1 sem instância. A referência do plano diz cerca de 80 contatos no número 2. Não foram fabricados os 58 registros possivelmente ausentes. O app precisa permitir importar contatos do aparelho/arquivo com revisão de origem.

## Etapa 2 · 18/12/2026

- Cliente Graph Cloud API em `backend/src/services/meta/cloud-api.client.ts`: teste de conexão faz somente GET para número e modelos; envio tipado de template/texto, upload, marcar lido e download autenticado. Timeout, hosts de mídia permitidos, redirecionamento bloqueado e teto de 8 MiB. Erros traduzidos sem guardar mensagem bruta. Metadata de retry fica disponível para a fila.
- `MockMetaCloudApiClient` não usa rede. Teste em modo mock é marcado como simulado e não preenche `testedVersion`, então não libera ativação real.
- Segredos usam AES-256-GCM com nonce aleatório de 96 bits, tag, AAD por conta/campo e chave Base64 de 32 bytes fornecida pelo servidor. Há versão atual e anterior durante rotação. Configuração pública retorna apenas máscara. Adicionada migration `20261218020000_meta_test_transport` para não confundir teste mock e live.
- Templates pt_BR propostos em `docs/whatsapp/templates.md`, iniciam não aprovados. Política atual [da Meta](https://business.whatsapp.com/policy) lista cobrança de dívidas entre atividades proibidas; nenhum template pode habilitar cobrança real até haver esclarecimento oficial de elegibilidade. Versão Graph fixada em `v26.0`, lançada pela Meta em julho de 2026, [changelog oficial](https://developers.facebook.com/docs/graph-api/changelog/versions).
- No banco descartável PostgreSQL 16, `migrate deploy` aplicou a nova migration em base vazia e legado, `migrate diff` ficou vazio em ambas. `npm run build` passou, `npm test` 12/12, `npm audit` 0 vulnerabilidades. Testes HTTP usam fetch simulado e não contatam a Meta. Cifra testada com chave errada e contexto trocado.
- Commit `6928100`. Sem envio externo, sem credenciais reais e sem alteração de produção.

## Etapa 3 · 18/12/2026

- Webhook montado antes dos parsers JSON e do logger Express. `GET /webhooks/whatsapp` compara o token criptografado em tempo constante. `POST /webhooks/whatsapp` calcula HMAC SHA-256 nos bytes originais, valida o número da conta e responde 200 somente depois de persistir o evento. Eventos de outras contas são ignorados sem efeitos. Nginx deixa de registrar URL/query do webhook.
- Worker interno busca eventos com lease e retentativa limitada; mensagens e itens são idempotentes por `wamid`, o alerta por dispositivo é único e a automação não gera resposta. Status de saída avançam sem regressão. Mídia usa allowlist de tipos, limite de 8 MiB, nome aleatório, volume separado e permissões restritas.
- Integração HTTP real contra Express em PostgreSQL descartável `webhook_test`: challenge correto/incorreto, assinatura inválida, POST assinado, evento duplicado, worker, contagem de não lidas, um push, status read/delivered/sent e mídia mock de 3 bytes. Resultado: `npm test` 15/15, build backend passou, `npm audit` 0 vulnerabilidades.
- Migration `20261218030000_media_jobs` aplicada em `empty_test_v2` e `legacy_test_v3`; `prisma migrate diff` sem diferenças nas duas. `docker compose config --quiet`, `nginx -t` e `git diff --check` passaram. Testes não fizeram chamadas à Meta.
- Commit de código `b385575`. Sem alteração de produção ou envio real. Ainda não há API de leitura da mídia; prevista na etapa 5.

## Etapa 4 · 18/12/2026

- `billing-dispatch.service.ts` agenda somente D-1 e D+1 com datas civis de São Paulo, faixa 09:00–23:59, recuperação no boot e lock advisory no PostgreSQL. A rotina `OFF` não cria itens; `SIMULATION` grava candidatos e motivo, sem criar dispatch; `ACTIVE` exige conta ativa, teste live da versão atual, chave de cifra e template pt_BR aprovado. Worker de outbox usa `FOR UPDATE SKIP LOCKED`, lease e revalidação imediatamente antes do envio.
- Elegibilidade exige cliente ACTIVE e canal OFFICIAL, número válido e exclusivo, opt-in registrado e ausência de opt-out/pagamento do ciclo. Exige valor e parâmetros completos; D+1 exige chave Pix e link. Nenhuma regra considera manual ou número 2 sem migração individual.
- Retentativa limita a três tentativas somente quando a resposta confirma rejeição transitória. Timeout/resultado ambíguo e lease vencido viram `UNKNOWN`, sem reenvio cego. Status não usa janela fora do horário. Mensagem e dispatch ligam pelo ID único. Baixa de pagamento agora trava cliente, compara referência opcional, bloqueia ciclo já pago, avança vencimento uma vez e cancela fila pendente; baixa durante `SENDING` fica sinalizada para conferência.
- PostgreSQL descartável `dispatch_test`: calendário inclui troca de mês/ano, fevereiro comum/bissexto, 08:59/09:00/23:59/00:00; simulação validou D-1, D+1, pago, opt-out, sem consentimento, canal manual e telefone duplicado, com zero dispatch real. Worker com cliente HTTP injetado verificou sucesso mock, retry seguro, timeout ambíguo e ausência de reenvio. Duas baixas concorrentes na mesma referência produziram um pagamento e um avanço de vencimento.
- O primeiro ensaio encontrou incompatibilidade de tipos no lock advisory (`bigint`/`integer`); SQL foi corrigido e a execução inteira repetida com sucesso. `npm test`: 19 passaram e um teste de webhook foi pulado por não ser o banco de webhook; o webhook já passou separado 15/15 na etapa 3. Build passou e auditoria encontrou 0 vulnerabilidades.
- Commit de código `9763a89`. Nenhuma mensagem foi enviada à Meta e produção segue inalterada; os testes do outbox usaram cliente injetado na base fictícia.
## Etapa 5 · 18/12/2026

- Implementada autenticação móvel com login/renovação/logout, refresh token rotativo guardado por hash, sessão revogável e autorização administrativa conferida no banco. Criados endpoints de conversas, mensagens humanas, templates aprovados, vencimentos, relatório, upload/leitura de mídia, migração individual, aparelhos/push e administração da Meta. A API bloqueia contato TWO manual até confirmação da migração e também bloqueia origem UNKNOWN; resposta livre e mídia obedecem à janela de 24 horas. Não existe resposta automática.
- Painel de API Meta limita acesso a ADMIN. `GET/PUT /api/admin/meta`, `POST /test`, `POST /verify-token`, `PATCH /mode`, e rotas de fila/simulação/auditoria retornam segredos apenas como máscara; token de verificação é mostrado uma vez. Segredos criptografados AES-GCM, chave somente no ambiente servidor; auditoria registra ator, instante e nomes de campos, sem valores. Ativação real exige elegibilidade explícita, conexão live atual, webhook validado, modelos aprovados e chave presente.
- Backup/restore de contatos: JSON v2 reimportável e CSV UTF-8 com BOM, telefone tratado como texto e proteção de fórmulas; exportação é de todos os contatos, sem filtro. Importação faz prévia e usa ID/telefone/origem com preservação de opt-out; não cria consentimento nem promove canal. Teste conferiu dupla importação, coluna, telefone e CSV de volta à prévia.
- FCM backend usa token nativo e credencial do servidor, conteúdo genérico sem PII, token mascarado e acesso por usuário; worker PostgreSQL com lease/retry e sem reivindicar tarefas sem configuração Firebase. `docs/whatsapp/api-app.md` descreve o contrato. Importação e envio continuam limitados à conta oficial ONE.
- Validação final: migrations 40000 e 50000 aplicadas nas seis bases PostgreSQL descartáveis e diff Prisma sem diferenças. `npm run build` passou; `npm test` passou 16, pulou 6 integrações condicionais. Integrações específicas: API 1/1, auth 1/1, dispatch 5/5 e webhook 3/3. API exercitou permissões, máscara, importação/exportação JSON/CSV, bloqueio TWO/UNKNOWN, janela de texto/mídia, mensagem humana, migração e auditoria. Teste webhook verificou push genérico. Nenhum teste acessou Meta/FCM externos.
- Um primeiro teste da API apontou import ausente de `Prisma` no próprio arquivo de teste; foi corrigido e repetido com sucesso. O primeiro disparo de integração foi separado por bancos para evitar que fixtures se cruzem. Sem alteração/deploy em produção, sem envio real.
- Commit principal `c65fc66`; correção de consistência de origem/canal, dados de origem no financeiro e ator legível na auditoria em `85f0f94`. `npx tsc --noEmit` passou após a correção e o teste HTTP da API passou 1/1 na repetição final, com autenticação, perfil sem permissão administrativa, configuração cifrada/máscara, preview/restore idempotente, export JSON/CSV, bloqueio de TWO e UNKNOWN, janela 24h de texto/mídia, resposta humana, migração e auditoria.
- A repetição do teste precisou remover dois contatos de visualização da base descartável `api_test`; nenhum dado real foi usado. Uma tentativa de `npm run build` após o follow-up foi impedida pelo Windows (`EPERM` ao substituir `query_engine-windows.dll.node` enquanto o backend de desenvolvimento estava em execução); o typecheck passou. Vou repetir o build depois de encerrar os servidores locais.

## Etapa 6 · 18/12/2026

- Implementadas `frontend/src/pages/MetaIntegration.tsx`, `OfficialInbox.tsx` e `Dispatches.tsx`, rotas na aplicação atual e navegação que oculta as telas administrativas de usuários não ADMIN. A tela Meta expõe campos visuais para access token, App Secret, Phone Number ID, WABA ID, templates/idioma, modos OFF/SIMULATION/ACTIVE, status em português, botão de conexão sem mensagem, URL copiável e token de webhook exibido uma vez. Os segredos permanecem em inputs vazios após salvar e a API devolve somente máscara. A tela exige salvar mudanças antes de testar os dados persistidos.
- A caixa oficial lista conversas do número 1, mostra origem correta (inclusive UNKNOWN), janela de 24h, não lidas e pendentes; as respostas são sempre iniciadas por pessoa. Respostas humanas aceitam texto, modelo aprovado ou anexo permitido de até 8 MiB dentro da janela. A migração individual do número 2 é ação explícita, com status aguardando confirmação; contatos TWO continuam manuais. A API recebeu filtro `pending=true`, documentado e integrado no teste.
- Cadastro de clientes agora mostra e edita origem, canal, consentimento e opt-out; links oficiais das telas Clientes/Financeiro/Central abrem a caixa interna, enquanto número 2 segue ação manual. Backup exporta todos os contatos, sem filtros, com botões JSON reimportável e CSV/Excel. Corrigida a descrição que prometia mensagens no backup de contatos; a tela agora explica que conversas/pagamentos estão no dump separado do banco. Importação não exige instância WhatsApp, preserva origem, informa que nunca concede opt-in e exige prévia do servidor antes de gravar.
- `npm run build` do frontend passou (1627 módulos); `npm audit --audit-level=high` encontrou zero vulnerabilidades e `git diff --check` passou. API integrada no PostgreSQL descartável passou 1/1, incluindo filtros não lidas/pendentes e transição de estado após resposta. Nenhuma chamada real à Meta/FCM.
- Inspeção visual no Chrome local `http://127.0.0.1:3000` usou somente fixtures fictícias `Contato Demonstração 1/2` e `visual-admin@example.invalid`: Dashboard, Integração Meta, Envios Meta, Clientes e modal de backup foram conferidos, incluindo etiquetas do número 2 como backup manual e estado sem consentimento. Capturas foram exibidas na sessão; não há arquivo de screenshot no repositório. Nenhuma credencial real foi inserida.
- Commit de código `efbe56a`. Nenhuma alteração na produção ou envio real.

## Etapa 7 · 18/12/2026

- App Expo/TypeScript commitado em `923face` (`feat: entregar app Android Expo e guia`). Telas implementadas em `app-android/App.tsx`: login persistente, contatos dos dois números, conversa oficial e resposta humana, vencimentos/relatório, saúde de alertas e backup de todos os contatos. Contatos TWO continuam manuais até migração individual confirmada. JSON/CSV é salvo/compartilhado pelo seletor Android; importação JSON/CSV usa prévia do servidor.
- Sessão, refresh token, URL, rascunho por usuário/conversa, token de dispositivo e ID idempotente ficam em SecureStore. API está em `app-android/src/api.ts`; navegação Expo Router em `src/app/{_layout.tsx,index.tsx,[tab].tsx}`. Push usa token Android nativo e canal de alta importância; aviso em tela bloqueada é genérico e o toque abre a conversa opaca. O app não responde automaticamente.
- Adicionado `expo-router` e dependências alinhadas ao Expo 58; `main=expo-router/entry`, `scheme`, typed routes e plugins configurados. Firebase é condicional em `app.config.ts`; `google-services.json` e conta de serviço foram adicionados ao `.gitignore`. Guia ilustrado/fluxo de ativação e APK sem Android Studio em `docs/whatsapp/app-android.md`.
- Verificações locais finais: `npm run lint` passou; `npm run typecheck` passou; `npx expo config --type public` passou; `npx expo-doctor` passou 20/20; `npm audit` encontrou zero vulnerabilidades. O par React/React DOM foi alinhado pelo `npx expo install` para resolver ERESOLVE; ESLint foi configurado pelo `expo lint`.
- **APK não produzido e etapa ainda pendente.** `npx eas-cli@latest whoami` respondeu `Not logged in`; o `app.json` não tem `extra.eas.projectId`; este computador não possui Java, Android SDK, ADB nem Android Studio. Também não há credenciais Firebase. A tentativa anterior de usar EAS CLI confirmou ausência de sessão. Portanto não existe artefato, SHA, instalação em aparelho, teste com app encerrado nem atualização assinada. Comandos e bloqueios estão registrados no guia; não substituí artefato por Expo Go/AAB.
- Nenhum segredo Firebase foi adicionado ao commit; `FIREBASE-SETUP.md` permanece fora do staging por conter informação local de configuração. Nenhuma notificação externa foi enviada.

## Etapa 8 · 18/12/2026

- CI commit `9eaf812` (`ci: validar integracoes e publicar imagens por SHA`): backend unit tests/build/audit; frontend build/audit; PostgreSQL 16, `prisma generate`, quatro bancos de integração, migrations e diff Prisma; integrações HTTP da API, auth, dispatch e webhook/push; Android `npm ci`, lint, typecheck, Expo config/Doctor e audit. Job opcional de publicação exige os quatro jobs concluídos e só publica em `main` imagens backend/frontend `linux/amd64` com SHA completo. `.gitattributes` fixa LF em scripts e YAML.
- `npm test` local: 16 passou, 6 pulou por exigirem flags/bancos de integração próprios. Com PostgreSQL descartável `cobranca-official-migration-test-20261218` e bancos `api_test`, `auth_test`, `dispatch_test`, `webhook_test`: resultados 1/1, 1/1, 5/5 e 3/3, respectivamente. `migrate diff --exit-code` nos quatro bancos: `No difference detected`.
- `npm run build` backend passou; `npm run build` frontend passou com 1627 módulos; `npm audit` backend/frontend/app encontrou zero vulnerabilidades. Após `npm ci` limpo do app: lint, typecheck, Expo config, Doctor 20/20 e audit passaram.
- Git Bash validou sintaxe (`bash -n`) de install/update/prepare-migrations/rollback. Parser YAML validou CI e Compose base/release. `docker compose config --quiet` passou para desenvolvimento e overlay release. `docker build` local construiu imagens backend e frontend fora do VPS; não houve push nem execução de containers dessas imagens em produção.
- Os testes usam bancos e clientes falsos locais; não chamaram Meta ou FCM reais. Não existe suíte de componentes mobile nem aparelho/emulador configurado. A inspeção visual web foi feita na etapa 6; integração nativa e alerta com processo encerrado continuam pendentes do APK/FCM.
- Limite da evidência: `gh auth status` confirmou que não há sessão GitHub; portanto o workflow foi apenas parseado localmente, sem check-run oficial, merge, imagem GHCR ou atestado de publicação. A etapa está aprovada localmente, não significa CI remota verde.

## Dependências externas e riscos observados

- Contagem identificada no banco não comprova todos os contatos guardados no aparelho 2. A origem de contatos novos deve permanecer UNKNOWN até classificação explícita.
- Conferir política Meta e consentimento antes de qualquer envio. Sem elegibilidade, manter desligado/simulação.
- Credenciais Meta, chave de criptografia, Firebase, conta Expo, assinatura do APK e SMS ficam fora deste registro. Nunca colar valores secretos neste arquivo.
- Ambiente externo permanece sem alterações, salvo o arquivo de backup adicional no caminho acima.

## Fechamento

A preencher com evidência da versão publicada, modo ativo/simulado, quantidades previstas, restauração, APK, alertas em dispositivo, checklist final e pendências externas.

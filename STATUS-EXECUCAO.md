# Status da execução — cobrança oficial e Android

**18/12/2026 · Execução iniciada na branch `codex/whatsapp-oficial`.** Registro atualizado continuamente.

HEAD base `8614267cbce1f0b6c81e144e772eaff55ad17e1f`, igual a `origin/main` no início. Criada `codex/whatsapp-oficial`. `core.filemode=false` local para impedir falsos diffs de modo do Windows. As 31 alterações rastreadas eram só CRLF/modo: `git diff --ignore-cr-at-eol --numstat` zerado. `.env` permanece ignorado. Arquivos de planejamento e prompts pré-existentes não foram staged.\n\nVPS consultado por SSH em leitura: checkout `c23a846`; disco raiz 45 GB, 28 GB usados, 18 GB livres. Containers cobrança front/backend saudáveis, PostgreSQL saudável. Contêiner externo `evepulse-license-production-mysql-1` aparece `unhealthy`, não tocado. Backup consistente gerado em `/home/ubuntu/backups/cobranca-whatsapp/backup_20261218_075340.tar.gz` e baixado para `C:\\VPS\\backups\\cobranca-whatsapp\\backup_20261218_075340.tar.gz`; 1,7 MB, SHA-256 `384d439c9293d291c928f6cbcbe6308d1916709ede8d58a8462e0966e5bcbaf6` confere nos dois lados. `pg_restore -l` validado dentro do container PostgreSQL. Contagens agregadas atuais 122 clientes, 109 pagamentos, 2 instâncias; `_prisma_migrations` existe. A primeira validação chamou `pg_restore` no host, onde o binário não está instalado; foi repetida com o binário do container e passou.\n\nBaseline local Node 24.20.0, npm 11.19.0: backend `npm test` 5/5, `npm run build` passou; frontend `npm run build` passou; `npm audit` passou em ambos, 0 vulnerabilidades. `npm ci` executado em ambos. Repetição em Node 22.24.0 via Docker está em andamento para corresponder à CI. Ainda não houve migration de aplicação, commit, envio ou ativação.

## Registro de etapas

Todas pendentes. Substituir o estado por em andamento, aprovado, parcial ou bloqueado conforme a evidência. Para cada etapa anexar data/hora SP, ambiente, comandos e resultados reais, falhas e correções, caminho de evidência sanitizada, decisão adicional, commit e pendência com próxima ação. Distinguir mock, simulação e produção.

| Etapa | Estado | Evidência exigida |
|---|---|---|
| 0 | Pendente | Branch e checkpoint, diff, suíte inicial e backup verificado |
| 1 | Pendente | Baseline vazia/legada, diff, vínculos e criptografia |
| 2 | Pendente | Mock Graph, templates, teste sem envio e chave inválida |
| 3 | Pendente | Assinatura, replay, mídia, status fora de ordem e zero respostas |
| 4 | Pendente | D-1/D+1, concorrência, pagamentos e simulação isolada |
| 5 | Pendente | Contrato API, sessão, ADMIN, migração e restauração v1/v2 |
| 6 | Pendente | Tela Meta, máscaras, copiar URL/token, teste pt-BR, modos, auditoria e backup total |
| 7 | Pendente | APK assinado, caminho, SHA-256, instalação e alertas por estado |
| 8 | Pendente | E2E com fixtures, CI local e contagens esperadas/obtidas |
| 9 | Pendente | PR, CI, tag, digests, backup, deploy, rollback, saúde e simulação real |
| 10 | Pendente | Elegibilidade, painel, registro exclusivo 1, webhook, piloto e modo efetivo |
| 11 | Pendente | README, guias, checklist com evidências e entrega |

## Dependências externas a verificar durante a execução

- GitHub, registry e SSH. Registrar acesso efetivamente disponível e versão publicada. Sem prova de backup e compatibilidade, manter banco remoto intacto.
- Implantação provisiona chave de criptografia e URL pública uma vez. Rosano configura Meta apenas pelo painel. Confirmar acesso ADMIN, segredos cifrados, leitura mascarada, auditoria sem valores, rotação e recuperação. Nunca colar credenciais aqui.
- Conferir política, opt-in, aprovação por modelo, cartão apenas na ativação e SMS do titular da linha 1. Linha 2 permanece manual. Sem piloto aprovado manter simulação.
- Verificar assinatura Android, Firebase e aparelho. Distinguir APK entregue de alerta físico comprovado. Para cada bloqueio registrar tela, campo, responsável, procedimento de retomada e teste faltante sem dados pessoais.

## Fechamento a preencher

Versão local e remota, modo efetivo, quantidades D-1/D+1 e exclusões, último teste de alerta, link do APK, resultado de restauração, itens do checklist e pendências externas ainda sem evidência.



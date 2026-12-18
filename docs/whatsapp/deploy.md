# Publicação e recuperação do sistema

## Caminho de uma versão

```mermaid
flowchart LR
  A[Branch codex] --> B[PR e CI]
  B -->|merge após revisão| C[main]
  C --> D[CI: testes, migrations, builds e auditorias]
  D -->|todas as dependências verdes| E[GHCR backend e frontend pelo SHA]
  E --> F[backup verificado no VPS]
  F --> G[pull + migration deploy + up sem build]
  G --> H[/api/health e painel]
```

O job `publish-images` no `.github/workflows/ci.yml` publica tags imutáveis usando o SHA completo do commit em `ghcr.io/anykedas/cobranca-automatica-zap-backend` e `...-frontend`. As imagens são construídas no runner GitHub para `linux/amd64`; nenhuma imagem é construída no VPS. A publicação só ocorre depois que os jobs backend, frontend, integração PostgreSQL e app Android passam em `main`.

O login do job usa `GITHUB_TOKEN` com escopo `packages: write`, conforme o [guia de publicação de imagens do GitHub](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images). O overlay de produção segue a composição documentada pelo [Docker Compose](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/).

O compose de desenvolvimento, `docker-compose.yml`, mantém os contextos de build locais. Os scripts de produção usam também `docker-compose.release.yml`, que remove `build` e exige o SHA publicado em `APP_IMAGE_TAG`. `scripts/update.sh` faz backup primeiro, atualiza scripts/compose, baixa a imagem SHA do commit atual, verifica baseline, aplica migrations com `migrate deploy` e inicia backend/frontend sem build. Se uma tag ainda não estiver disponível ou o registry não permitir pull, a execução para antes das migrations.

`scripts/backup.sh` lê o volume nomeado `media_store` com helper `postgres:16-alpine`, como UID `1000:1000`, montado somente leitura, sem rede, credenciais ou capabilities. Esse caminho é usado com backend ligado ou parado: o backend descarta capabilities e root dentro dele não consegue atravessar `/data/media` em modo `0700`. Se uma release alterar o próprio `backup.sh`, primeiro atualize somente o checkout (`git pull --ff-only origin main`); esse passo não reinicia containers. Depois rode `scripts/update.sh`, que cria e valida o backup preventivo antes de aplicar as imagens.

## Pré-requisitos para publicar no VPS

Antes de executar `scripts/install.sh` ou `scripts/update.sh`:

1. A branch precisa estar revisada e mergeada em `main`; aguarde o job `publish-images` terminar para o mesmo SHA.
2. Confirme que o pacote GHCR permite pull ao servidor. Se privado, configure uma credencial de leitura no Docker credential store do servidor, fora do repositório e sem colocá-la em `.env` versionado.
3. Confirme a arquitetura do VPS. O job atual publica `linux/amd64`; se o host não for x86-64, amplie e valide a publicação multi-arquitetura antes do deploy.
4. Confirme domínio/TLS, `PUBLIC_BASE_URL`, `META_CONFIG_KEY` persistente e os volumes/segredos existentes. Nunca gere nova chave de cifra num update. A recuperação e a rotação estão em [chaves-e-segredos.md](chaves-e-segredos.md).
5. Confirme espaço para dump e imagem anterior, saúde de PostgreSQL, `cobranca_backend` e `cobranca_frontend` e estado dos containers vizinhos. Não reinicie serviços alheios ao Compose do projeto.
6. Confira o arquivo criado por `scripts/backup.sh`: inclui PostgreSQL e volume de mídia, não `.env`; valide tamanho, SHA-256 e catálogo `pg_restore --list`. A cópia de recuperação da chave de cifra é guardada separadamente do dump.

O comando de update padrão usa o commit de `HEAD` depois de `git pull --ff-only origin main`. Para atualizar para um SHA específico ou reverter o código sem voltar migrations:

```bash
sudo DEPLOY_IMAGE_TAG=<sha-completo-de-40-caracteres> bash scripts/update.sh
sudo bash scripts/rollback.sh <sha-anterior-completo-de-40-caracteres>
```

O rollback troca apenas imagens de backend/frontend e aguarda healthcheck. Não desfaz migrations; estas devem continuar aditivas e compatíveis com a versão anterior. Os scripts não usam `--remove-orphans`: este servidor tem containers antigos Redis/Evolution parados no mesmo projeto Compose e eles devem ser preservados até revisão explícita dos serviços e dados. Se schema ou dados precisarem ser revertidos, interrompa o scheduler/transporte, preserve eventos e use o procedimento de recuperação testado em banco separado; não rode `restore.sh` no banco ativo sem validar o destino.

## Verificação após publicação

Verifique `/api/health`, login autenticado, leitura mínima de clientes e pagamentos, webhook GET com token incorreto e POST sem assinatura (ambos recusados), tela do painel, logs, memória, disco, containers vizinhos e scheduler em modo simulação. Compare lista D-1/D+1 com casos elegíveis e confirme zero mensagens de saída. O endpoint de saúde não substitui uma consulta autenticada nem prova entrega de webhook ou push.

## Situação deste ciclo

Em 18/12/2026, PR #10 foi integrado em `7c7290f` (scheduler default `SIMULATION`) e PR #11 em `4b09f69` (backup seguro do volume de mídia nos estados ligado/parado). CI runs `50323787851` e `50324884864` passaram em validação e publicação das imagens SHA-locked. VPS implantado no SHA completo `4b09f69a81bfc2557721a43a38fcdf9e8f3ca896`. Backup pré-deploy `/home/ubuntu/cobranca-automatica-zap/backups/backup_20261218_122030.tar.gz`, SHA-256 `eb235509ae226cb6324e963296073983db93e0792607d9fe718ec9d37a701c0e`; contém só `database.dump` e `media.tar.gz`, o catálogo `pg_restore --list` passou e a mídia está vazia. Migrations sem pendências e `META_CONFIG_KEY` existente preservada. Backend, frontend e PostgreSQL estão saudáveis; frontend e `/api/health` retornam 200; o scheduler está em `SIMULATION`, sem segredos Meta, dispatches ou envios (três simulações inelegíveis). Contagens preservadas: 122 clientes, 109 pagamentos, 2 instâncias. A primeira tentativa do SHA anterior parou antes de alterar serviços porque o backup não podia atravessar `/data/media`; PR #11 corrigiu usando helper isolado. No deploy final, o healthcheck inicial observou frontend `starting`, mas a checagem posterior confirmou todos saudáveis. Redis/Evolution seguem parados e preservados; Caddy/EvePulse não foram alterados. `PUBLIC_BASE_URL` continua vazia, e Caddy serve somente estático em `:80`; falta domínio/DNS/TLS para URL HTTPS do webhook e uso externo do app Android. `JWT_SECRET` foi previamente rotacionado para o mínimo de 64 caracteres, `.env` permaneceu em modo `600` e sessões antigas precisam de novo login. Consulte `STATUS-EXECUCAO.md` para verificações e bloqueios detalhados.

Atualização em 18/12/2026: PR #13 (`797d370f30f3b4f2d92383a067800e761302ca7c`) adicionou as cinco abas, relatório e baixa idempotente; PR #14 (`e9d1afb829db0974e61bf7bb318aea49678b8088`) registrou evidências e ambos os CI runs (`50407043728`, `50408685184`) passaram com publicação das imagens. Após Rosano disponibilizar uma chave SSH autorizada, o VPS foi atualizado para `e9d1afb829db0974e61bf7bb318aea49678b8088`. Antes da migration, o backup `/home/ubuntu/cobranca-automatica-zap/backups/mobile-tabs-20261218/backup_20261218_202152.tar.gz` (1.783.131 bytes, SHA-256 `a4e8a6cfbf243c7482c4fc8e7a336ef4e8e4cf059b849da043b2f8efe36b5006`) foi validado: contém somente `database.dump` e `media.tar.gz`, passou `pg_restore --list` e não inclui `.env`. `scripts/update.sh` aplicou a migration aditiva por `migrate deploy` e subiu as imagens pré-construídas sem build no VPS. Após o healthcheck inicial observar o frontend ainda `starting`, a conferência seguinte confirmou PostgreSQL/backend/frontend saudáveis e frontend/API HTTP 200. Dados preservados: 122 clientes, 109 pagamentos; `SIMULATION`, 0 segredos Meta, 0 IDs Meta registrados, 0 dispatches e 0 mensagens de saída. Redis/Evolution seguem preservados e parados. Detalhes e o segundo backup estão em `STATUS-EXECUCAO.md`.


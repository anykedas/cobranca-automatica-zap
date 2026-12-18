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

PRs #3–#6 estão em `main` até `b930d5f`; CI run 18 publicou imagens por SHA, ainda não implantadas. Backup anterior às migrations foi validado; o update aplicou baseline e as cinco migrations novas, mas o backend reiniciou porque o seed exigia senha forte mesmo com administrador existente. PR #6 corrigiu o seed e CI confirmou preservação do admin. O backend está parado, frontend apenas criado, PostgreSQL saudável, e Redis/Evolution/Caddy/EvePulse foram preservados. Antes de retomar, PR #7 corrige o backup da mídia quando backend está parado: monta só o volume nomeado como UID `1000:1000`, somente leitura, sem rede/capabilities, e falha fechado se indisponível. A leitura do volume real com esse UID foi conferida em modo read-only. Após CI/publicação, validar backup fresco, executar update e checar API/login/healthchecks.

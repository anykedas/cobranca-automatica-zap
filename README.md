# Cobrança WhatsApp — contatos, cobrança manual e canal oficial

Aplicação web e app Android para organizar contatos, vencimentos, pagamentos, conversas e o canal oficial do WhatsApp. O número 1 pode usar a Cloud API da Meta quando a conta e o uso forem elegíveis. O número 2 permanece manual no aparelho.

> **Transparência do produto:** o scheduler pode enviar somente lembretes D-1 e D+1 quando explicitamente habilitado, com consentimento, número 1, modelos aprovados e elegibilidade da conta. Ele nunca responde clientes. Respostas são escritas por uma pessoa na caixa oficial web ou no app Android. Contatos do número 2 continuam manuais até migração individual confirmada. Não registrar o número 2 na Meta.

## Recursos

- Painel financeiro com indicadores de clientes, cobranças e pagamentos.
- Cadastro e pesquisa de clientes, telefones, vencimentos, recorrências e valores.
- Registro de pagamentos e despesas.
- Modelos de mensagens por situação: antes do vencimento, no vencimento e após o vencimento.
- Personalização e revisão da mensagem antes de abrir o WhatsApp.
- Histórico de contatos com estados separados para link acionado e envio confirmado manualmente.
- Configurações da empresa, chave PIX e link de pagamento.
- Aplicação instalável como PWA em navegadores compatíveis.
- Painel visual de integração Meta, acessível somente a administrador, com teste de conexão sem envio, status em português, campos de credenciais mascarados, token/URL do webhook e modos desligado/simulação/ativo.
- Caixa oficial de conversas com janela de 24 horas e respostas humanas, mídia permitida e modelos aprovados.
- Identificação da origem ONE/TWO/UNKNOWN, opt-in/opt-out e migração individual para o número oficial.
- Backup de todos os contatos em JSON reimportável ou CSV que abre no Excel, sem filtro e com prévia de importação.
- App Android Expo para contatos, conversas, vencimentos/relatório, alertas e backups. O APK final depende do vínculo/login EAS, assinatura e configuração Firebase; veja o status atual abaixo.

## Tecnologias

| Camada | Tecnologia |
| --- | --- |
| Interface web | React, TypeScript, Vite e Tailwind CSS |
| API | Node.js 22, TypeScript, Express e Zod |
| Persistência | PostgreSQL 16 e Prisma ORM |
| Servidor web | Nginx |
| Execução | Docker e Docker Compose |
| App | React Native, Expo SDK 58, Expo Router e SecureStore |
| Qualidade | Node Test Runner, TypeScript e GitHub Actions |

## Executar localmente

Requisitos: Docker Desktop ou Docker Engine com o plugin Docker Compose.

1. Copie `.env.example` para `.env`.
2. Gere senhas exclusivas para administrador e banco e um segredo JWT aleatório com pelo menos 64 caracteres.
3. Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DB_PASSWORD` e `JWT_SECRET`.
4. Inicie os serviços:

```bash
docker compose config --quiet
docker compose up -d postgres
docker compose run --build --rm --no-deps --entrypoint prisma backend migrate deploy
docker compose up -d --build
docker compose ps
```

Acesse:

- Painel: [http://localhost:3000](http://localhost:3000)
- API health: [http://localhost:3000/api/health](http://localhost:3000/api/health)

O PostgreSQL e a API não publicam portas diretamente no host. O Nginx encaminha as chamadas da interface para a API na rede interna do Compose.

## Configuração

| Variável | Finalidade |
| --- | --- |
| `APP_PORT` | Porta HTTP do painel no host |
| `ADMIN_EMAIL` | E-mail da conta administrativa inicial |
| `ADMIN_PASSWORD` | Senha inicial forte (mínimo 20 caracteres) |
| `JWT_SECRET` | Segredo aleatório de assinatura dos tokens (mínimo 64 caracteres em produção) |
| `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Credenciais do PostgreSQL |
| `CORS_ORIGINS` | Origens autorizadas, separadas por vírgula |
| `TZ` | Fuso horário; padrão recomendado `America/Sao_Paulo` |
| `META_CONFIG_KEY` | Chave Base64 de 32 bytes; scripts de instalação/update criam uma vez se estiver ausente e recusam substituir uma chave que protegeria segredos existentes |
| `META_TRANSPORT` | `mock` ou `live`; comece pelo modo seguro e não ative envio real sem elegibilidade e validação |
| `META_BILLING_ELIGIBLE` | Precisa ser explicitamente confirmado no servidor antes de qualquer ativação real |
| `PUBLIC_BASE_URL` | URL pública HTTPS usada pelo webhook Meta |

O arquivo `.env` contém segredos e não deve ser versionado, enviado por e-mail ou incluído em backups compartilhados. A conta administrativa existente não é sobrescrita pelo seed em reinicializações.

Segredos Meta (token da API, App Secret e token de verificação) são cifrados no banco com a chave de ambiente do servidor. A interface não recebe o valor integral após salvar; a auditoria registra autor, instante e campos, sem valores. O app Android nunca recebe credenciais Meta ou Firebase.

## Canal oficial Meta e app Android

- A tela **Integração Meta** permite que um administrador insira credenciais e IDs visualmente, ajuste nome/idioma dos modelos, copie URL e token de webhook e teste conexão. O teste faz leitura de metadados, sem mensagem. A configuração começa desligada/simulada.
- A Meta cobra pelo uso conforme suas regras de mensagens; não há plano de assinatura a comprar neste projeto. O Rosano cadastra o cartão no portal Meta somente durante ativação. Não colocar dados de cartão em código, chat ou `.env`.
- A política da Meta para atividade de cobrança deve ser confirmada antes da ativação real; se o caso não for permitido ou permanecer incerto, manter simulação. Nunca alterar a classificação ou contornar a política.
- Ver [contrato de API e backup](docs/whatsapp/api-app.md), [guia do app/APK sem Android Studio](docs/whatsapp/app-android.md), [templates e aprovação](docs/whatsapp/templates.md), [chaves e recuperação](docs/whatsapp/chaves-e-segredos.md) e [publicação, deploy e rollback](docs/whatsapp/deploy.md).
- Situação do projeto: o código está integrado em `main` e passou na CI remota; imagens imutáveis foram publicadas. Ainda não há APK assinado ou deploy em produção. O status de execução registra os bloqueios da Meta e o preflight de produção.

## Testes e validação

Backend:

```bash
cd backend
npm ci
npm test
npm run build
npm audit --omit=dev
```

Frontend:

```bash
cd frontend
npm ci
npm run build
npm audit --omit=dev
```

O workflow do GitHub Actions executa testes, builds e auditorias em pushes e pull requests. Os três serviços Docker têm healthchecks; o backend aguarda o PostgreSQL saudável e o frontend aguarda a API saudável.

## Backup e restauração

Crie um backup do banco:

```bash
bash scripts/backup.sh
```

O arquivo contém o dump PostgreSQL e a mídia persistida; `.env`, chave Meta e credenciais Firebase não entram no pacote. O script registra SHA-256 e mantém permissões restritas. Armazene a cópia em local seguro e mantenha cópia externa criptografada. Backups antigos sem `media.tar.gz` ainda restauram o banco e deixam a mídia atual intacta.

A restauração substitui os dados atuais e exige confirmação explícita:

```bash
bash scripts/restore.sh ./backups/backup_arquivo.tar.gz
```

Teste periodicamente a restauração em um ambiente separado.

## Preparação para clientes

Antes de uma demonstração, configure o nome da empresa, chave PIX, link de pagamento e modelos de mensagem. Utilize cadastros fictícios para demonstrações e nunca exponha dados reais de clientes em apresentações.

Para disponibilização pública, publique atrás de um proxy HTTPS com certificado TLS, domínio próprio, política de firewall, backups externos e monitoramento. Não exponha diretamente as portas do PostgreSQL ou da API.

## Operação

```bash
docker compose ps
docker compose logs --tail=100 backend
docker compose logs --tail=100 frontend
docker compose restart backend frontend
```

## Privacidade e uso responsável

- Trate telefones, nomes, valores e histórico de cobrança como dados pessoais e restrinja o acesso.
- Registre apenas dados necessários à operação.
- Respeite consentimento, solicitações para interromper contatos e a frequência adequada de cobrança.
- O status “contato realizado” é uma confirmação manual do operador, não um recibo técnico do WhatsApp.

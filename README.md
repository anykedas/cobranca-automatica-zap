# Cobrança WhatsApp — Central de Contatos

Aplicação web para organizar clientes, vencimentos, pagamentos, despesas e o histórico de contatos de cobrança. O operador prepara e revisa a mensagem no painel e conclui o envio manualmente pelo WhatsApp Desktop ou WhatsApp Web.

> **Transparência do produto:** o sistema não dispara mensagens automaticamente, não lê conversas e não mantém uma sessão do WhatsApp conectada. O botão de contato abre o link oficial `wa.me`; o envio depende da confirmação do operador no próprio WhatsApp.

## Recursos

- Painel financeiro com indicadores de clientes, cobranças e pagamentos.
- Cadastro e pesquisa de clientes, telefones, vencimentos, recorrências e valores.
- Registro de pagamentos e despesas.
- Modelos de mensagens por situação: antes do vencimento, no vencimento e após o vencimento.
- Personalização e revisão da mensagem antes de abrir o WhatsApp.
- Histórico de contatos com estados separados para link acionado e envio confirmado manualmente.
- Configurações da empresa, chave PIX e link de pagamento.
- Aplicação instalável como PWA em navegadores compatíveis.

## Tecnologias

| Camada | Tecnologia |
| --- | --- |
| Interface | React 18, TypeScript, Vite e Tailwind CSS |
| API | Node.js 22, TypeScript, Express e Zod |
| Persistência | PostgreSQL 16 e Prisma ORM |
| Servidor web | Nginx |
| Execução | Docker e Docker Compose |
| Qualidade | Node Test Runner, TypeScript e GitHub Actions |

## Executar localmente

Requisitos: Docker Desktop ou Docker Engine com o plugin Docker Compose.

1. Copie `.env.example` para `.env`.
2. Gere senhas exclusivas para administrador e banco e um segredo JWT aleatório com pelo menos 64 caracteres.
3. Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DB_PASSWORD` e `JWT_SECRET`.
4. Inicie os serviços:

```bash
docker compose config --quiet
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

O arquivo `.env` contém segredos e não deve ser versionado, enviado por e-mail ou incluído em backups compartilhados. A conta administrativa existente não é sobrescrita pelo seed em reinicializações.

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

O arquivo contém apenas o dump PostgreSQL; credenciais não são copiadas para o pacote. Armazene o backup em local restrito e mantenha cópias externas criptografadas.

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
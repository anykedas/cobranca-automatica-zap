# Contrato do app Android

Base HTTPS: `/api`. Todas as rotas abaixo exigem `Authorization: Bearer <accessToken>` obtido por `/auth/mobile/login`; o app renova a sessão em `/auth/mobile/refresh` e encerra em `/auth/mobile/logout`. Tokens de renovação ficam no SecureStore do Android, nunca em AsyncStorage ou logs.

## Sessão e dispositivos

- `POST /auth/mobile/login`: e-mail e senha; entrega token curto e refresh token rotativo.
- `POST /auth/mobile/refresh`: troca refresh token e revoga o anterior.
- `POST /auth/mobile/logout`: revoga a família de sessões.
- `POST /devices`: `{ token, platform: "ANDROID" }`; token FCM é segredo operacional e só é aceito no servidor. Um token já associado a outro usuário retorna `409`.
- `GET /devices`: lista IDs e sufixo mascarado, nunca o token completo.
- `DELETE /devices/:id`: remove somente dispositivo do usuário autenticado.
- `POST /devices/:id/test`: envia notificação genérica ao próprio dispositivo. Retorna `503 FCM_NOT_CONFIGURED` quando o servidor ainda não tem credenciais.

No servidor, configure `FCM_PROJECT_ID` e monte a conta de serviço em `GOOGLE_APPLICATION_CREDENTIALS` como arquivo somente leitura. A chave privada não deve ir ao APK. O worker envia push genérico (“Nova resposta no WhatsApp”) com IDs opacos de conversa/mensagem; não inclui nome, telefone, corpo de mensagem ou cobrança na tela bloqueada. FCM inválido desativa o token. Falhas transitórias recebem backoff limitado; sem Firebase configurado, as tarefas permanecem na fila.

## Conversas e mensagens

- `GET /official/conversations?search=&unread=true&pending=true&limit=25&cursor=`: lista paginada do número oficial; `unread` filtra mensagens não lidas e `pending` filtra conversas aguardando resposta humana.
- `GET /official/conversations/:id/messages?limit=50&cursor=`: histórico e estado da janela de 24 horas.
- `POST /official/conversations` com `{ customerId }`: abre/recupera conversa sem enviar mensagem.
- `PATCH /official/conversations/:id/read`: marca leitura.
- `POST /official/conversations/:id/messages`: `kind` `TEXT`, `TEMPLATE` ou `MEDIA`, sempre com `clientRequestId` idempotente. Texto livre só dentro da janela de 24 horas; fora dela, usar modelo aprovado.
- `POST /official/media` multipart `file` e `GET /official/media/:id`: upload e acesso autenticado a mídia.
- `POST /customers/:id/migrate`: apenas cliente da origem TWO ainda MANUAL; envia modelo de apresentação individual e só atualiza canal após confirmação de entrega.
- `GET /official/due?days=7|30&overdue=true|false` e `GET /official/report?month=YYYY-MM`.

Webhook de entrada não gera resposta automática. A pessoa responde pela conversa no app; envio sempre usa a conta oficial ONE e respeita a janela/modelos. Contatos do número TWO continuam manuais até migração individual confirmada.

## Backup completo de contatos

- `GET /customers/export?format=json|csv`: exporta toda a base sem filtros de paginação. JSON v2 pode ser reimportado; CSV abre no Excel com BOM UTF-8, separador `;`, telefone preservado como texto e proteção contra fórmula.
- `POST /customers/import/preview` recebe `rawContent` e `format`, detecta conflitos e duplicados antes de gravar.
- `POST /customers/import` aplica a importação em transações por contato. Repetir o mesmo JSON exportado não duplica cadastro. Arquivo não pode conceder opt-in nem converter canal manual em oficial.

O compartilhamento e salvamento do arquivo no Android devem usar o seletor nativo do sistema. A exportação deve ser iniciada explicitamente pelo usuário e não armazenada no cache permanente do app.

# App Android Cobrança WhatsApp

Aplicativo React Native + Expo com TypeScript. Não exige Android Studio para executar nem para gerar APK na nuvem.

## Desenvolvimento

1. Instale Node.js 22 ou posterior.
2. `npm ci`
3. `npx expo start` para desenvolvimento com Expo Go. Conversas e relatórios funcionam; push remoto exige development build/APK e credenciais Firebase.
4. Antes do login, informe a URL pública HTTPS completa terminada em `/api`.

## Build APK sem Android Studio

1. Entre na conta Expo da organização configurada no `app.json` com `npx eas-cli@latest login`.
2. Vincule o projeto Expo existente `cobranca-whatsapp`; não crie outro projeto. O arquivo `app.json` ainda precisa receber o `extra.eas.projectId` confirmado pelo EAS antes do primeiro build autenticado.
3. Quando disponível, salve `google-services.json` em `firebase/google-services.json` e configure FCM no EAS; o arquivo é excluído do Git.
4. Gere o APK instalável: `npx eas-cli@latest build --platform android --profile preview`.
5. Baixe o `.apk` no link emitido pelo EAS e instale no Android. Registre SHA-256 do artefato no STATUS.

O perfil `preview` gera APK assinado para instalação direta. A chave privada Android fica no EAS; não a coloque no repositório. Sem projeto Firebase/arquivo `google-services.json`, o app ainda permite conversas e backups, mas notificações remotas e obtenção de token FCM ficam indisponíveis.

## Segurança e operação

- Access e refresh tokens ficam em SecureStore, com rotação do refresh token.
- URL do servidor fica em SecureStore. Credenciais Meta e Firebase nunca ficam no app.
- O app registra token FCM nativo no backend e remove o dispositivo ao sair da conta.
- Notificação não inclui nome, telefone, cobrança nem conteúdo da mensagem; toque abre a conversa pelo ID.
- Exportação JSON/CSV é solicitada pelo operador e compartilhada pelo seletor nativo; não fica em cache permanente.
- Mensagens de texto livre só podem ser enviadas dentro da janela de 24h. Fora dela, o app exige modelo de utilidade aprovado.

Ver o [guia detalhado do app e APK sem Android Studio](../docs/whatsapp/app-android.md), o [contrato da API](../docs/whatsapp/api-app.md) e o [status das credenciais e dependências externas](../STATUS-EXECUCAO.md).

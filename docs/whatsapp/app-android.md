# Aplicativo Android: operação e entrega

Este guia descreve o app Expo `app-android/`, a ativação de alertas e a geração do APK sem Android Studio. Valores secretos e credenciais reais não devem ser colocados neste documento.

## O que o app faz

```mermaid
flowchart LR
  A[Operador] --> B[App Android]
  B -->|HTTPS /api, sessão curta| C[Backend]
  C -->|conta ONE| D[Cloud API da Meta]
  D -->|webhook assinado| C
  C -->|FCM genérico| B
  E[Contatos ONE e TWO] --> B
  B -->|backup de todos| F[JSON reimportável ou CSV para Excel]
  B -. TWO permanece manual até migração individual confirmada .-> E
```

O app nunca responde automaticamente. Respostas são enviadas por uma pessoa pela conversa oficial. A automação do servidor continua restrita a D-1 e D+1. Só o número 1 usa a Cloud API; o número 2 permanece manual no aparelho.

## Navegação e telas implementadas

`src/app/_layout.tsx`, `src/app/index.tsx` e `src/app/[tab].tsx` usam Expo Router. As cinco abas, nesta ordem, são **Conversas**, **Chip 1**, **Chip 2**, **Relatório** e **Configurações**; o app abre em Conversas e o conteúdo fica em `App.tsx`.

- **Conversas** lista todas as conversas da API por paginação, com busca, mensagens recebidas, leitura e janela de 24 horas. Uma pessoa envia texto ou anexo dentro da janela; fora dela, seleciona um modelo aprovado. Um `clientRequestId` persistido reduz duplicação quando o resultado do envio fica incerto.
- **Chip 1** e **Chip 2** listam contatos por origem ONE/TWO, com busca e vencimento no cartão. UNKNOWN não é classificado automaticamente. Um contato TWO continua manual até a migração individual. O atalho **Conversar pelo Chip 1** usa mensagem normal quando a janela oficial está aberta ou o modelo aprovado quando está fechada; em simulação, nenhuma mensagem é enviada.
- **Relatório** mostra pagamentos e valores lidos diretamente da tabela `payments`, quantidade de clientes pagantes sem duplicar clientes, vencimentos de hoje e atrasados e os pagamentos do mês. ADMIN pode registrar pagamento para o ciclo do cliente; a operação é idempotente e audita o usuário responsável.
- **Configurações** reúne login/logout, URL do servidor com confirmação verde após salvar, troca de senha, exportação JSON reimportável, CSV UTF-8 com BOM/Excel, importação com prévia e deduplicação, além de saúde dos alertas, status de notificação, recomendações de bateria e teste genérico.
- Push FCM informa claramente que o Firebase não está configurado. O app não promete aviso de tela cheia; alertas usam a área de notificações do Android.

## Servidor, sessão e API

1. Instale o APK e informe ao primeiro acesso a URL pública HTTPS completa terminada em `/api`.
2. Entre com a conta de usuário criada no sistema.
3. O app usa `POST /auth/mobile/login`, renova sessão por `/auth/mobile/refresh` e revoga em `/auth/mobile/logout`. No Android, tokens, URL, rascunhos e IDs de idempotência ficam no SecureStore. A prévia web usa memória temporária, sem gravar credenciais no navegador.
4. O contrato de rotas, payloads e limites está em [api-app.md](api-app.md). A API exige autenticação, valida origem/canal/janela e mantém o envio vinculado à conta oficial ONE.

## Configurar alertas push (FCM)

1. Crie ou selecione o projeto Firebase Android que corresponde ao `android.package` configurado no `app-android/app.json`.
2. Baixe o `google-services.json` desse app Android para `app-android/firebase/google-services.json`. O arquivo é opcional para telas e conversas, está fora do Git e é incorporado apenas a builds nativos.
3. Gere credencial de serviço FCM no projeto Firebase. No servidor, configure `FCM_PROJECT_ID` e monte o JSON da conta de serviço como `/run/secrets/firebase-service-account.json`, somente leitura. A chave privada nunca vai ao app nem ao repositório.
4. Gere o APK conforme a seção seguinte, instale-o e faça login. Em Configurações > **Alertas**, toque em **Verificar e registrar alertas** e aceite a permissão do Android.
5. Use **Enviar teste de alerta**. O push tem título e corpo genéricos, sem nome, telefone, cobrança ou mensagem; o toque abre a conversa pelo identificador opaco.
6. Teste com o app em segundo plano e com o processo encerrado pelo sistema. Confirme canal, som, vibração, permissão e otimização de bateria. A parada forçada pelo usuário pode impedir entrega até abrir o app outra vez. Os passos ficam em Configurações > Alertas.

Sem Firebase no APK, conversas e backups continuam disponíveis, mas push remoto não pode ser considerado entregue. O estado das credenciais Firebase e dos demais itens externos está registrado em `STATUS-EXECUCAO.md`; valores secretos não devem ser copiados para a documentação.

## Gerar e instalar APK sem Android Studio

O projeto usa Expo SDK 58, Expo Router e EAS Build. O perfil `preview` está configurado para gerar um APK de distribuição interna.

```powershell
cd app-android
npm ci
npm run lint
npm run typecheck
npx expo config --type public
npx expo-doctor
npx eas-cli@latest build --platform android --profile preview
```

Use a conta e o vínculo EAS já configurados para `cobranca-whatsapp`; não crie outro projeto nem troque o identificador Android. O token local fica em `.secrets/` e nunca deve ser exibido nem commitado. Se o EAS pedir credenciais de assinatura Android, mantenha a chave no EAS e não a baixe para o repositório. A configuração do build fica em `eas.json`; o vínculo de Firebase, quando existir, vem de `app.config.ts`.

Após o EAS concluir:

1. Baixe o arquivo `.apk` do artefato da execução; confirme que o formato é APK, não AAB.
2. Registre no `STATUS-EXECUCAO.md` a execução, versão, tamanho e SHA-256. Não registre tokens ou chaves.
3. Instale e abra o app, configure a URL HTTPS, entre, confira as cinco abas, exporte JSON/CSV e importe a prévia. Com FCM pronto, teste alerta em primeiro e segundo plano. Instalação física depende de aparelho disponível.

## Verificações automatizadas

```powershell
npm ci
npm run lint
npm run typecheck
npx expo config --type public
npx expo-doctor
npm audit
```

A CI repete essas verificações. Typecheck/configuração estática não substituem a instalação do APK, o teste FCM em dispositivo ou o teste de atualização assinada.

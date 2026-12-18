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

- `src/app/_layout.tsx`, `src/app/index.tsx` e `src/app/[tab].tsx` usam Expo Router. As abas aceitas são `contatos`, `conversas`, `relatorio` e `alertas`; o conteúdo e os componentes de tela estão em `App.tsx`.
- **Contatos** lista todos os resultados paginados e indica origem ONE, TWO ou UNKNOWN e canal oficial/manual. Um contato TWO continua manual até a ação individual de migração e confirmação de entrega. UNKNOWN exige classificação antes de iniciar conversa oficial.
- **Conversas** mostra mensagens recebidas, estado de leitura e janela de 24 horas. A pessoa envia texto ou anexo dentro da janela; fora dela, seleciona um modelo aprovado. Um `clientRequestId` persistido reduz duplicação quando o resultado do envio fica incerto.
- **Relatório** reúne pagamentos, valores, respostas pendentes, próximos vencimentos e atrasos.
- **Alertas** verifica a permissão, cria o canal Android de alta importância, registra o token nativo e oferece um teste genérico. A tela explica permissões, bateria e o limite do Android após parada forçada.
- **Backup** fica na aba Contatos para uma única ação que exporta todos os contatos, sem filtros: JSON reimportável ou CSV UTF-8 com BOM para abrir no Excel. O seletor nativo salva/compartilha o arquivo. Importação apresenta prévia antes da confirmação.

## Servidor, sessão e API

1. Instale o APK e informe ao primeiro acesso a URL pública HTTPS completa terminada em `/api`.
2. Entre com a conta de usuário criada no sistema.
3. O app usa `POST /auth/mobile/login`, renova sessão por `/auth/mobile/refresh` e revoga em `/auth/mobile/logout`. Access/refresh tokens, URL do servidor, rascunhos e IDs de idempotência ficam no SecureStore ou no diretório privado do app, não em AsyncStorage nem em logs.
4. O contrato de rotas, payloads e limites está em [api-app.md](api-app.md). A API exige autenticação, valida origem/canal/janela e mantém o envio vinculado à conta oficial ONE.

## Configurar alertas push (FCM)

1. Crie ou selecione o projeto Firebase Android que corresponde ao `android.package` configurado no `app-android/app.json`.
2. Baixe o `google-services.json` desse app Android para `app-android/firebase/google-services.json`. O arquivo é opcional para telas e conversas, está fora do Git e é incorporado apenas a builds nativos.
3. Gere credencial de serviço FCM no projeto Firebase. No servidor, configure `FCM_PROJECT_ID` e monte o JSON da conta de serviço como `/run/secrets/firebase-service-account.json`, somente leitura. A chave privada nunca vai ao app nem ao repositório.
4. Gere o APK conforme a seção seguinte, instale-o e faça login. Na aba **Alertas**, toque em **Verificar e registrar alertas** e aceite a permissão do Android.
5. Use **Enviar teste de alerta**. O push tem título e corpo genéricos, sem nome, telefone, cobrança ou mensagem; o toque abre a conversa pelo identificador opaco.
6. Teste com o app em segundo plano e com o processo encerrado pelo sistema. Confirme canal, som, vibração, permissão e otimização de bateria. A parada forçada pelo usuário pode impedir entrega até abrir o app outra vez.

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
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

Entre com a conta da organização Expo que possui o projeto `cobranca-whatsapp`. Não crie um segundo projeto nem troque o identificador Android. O `app.json` ainda não contém `extra.eas.projectId`; após entrar, confirme e vincule o projeto existente para gravar esse ID. Se o EAS pedir credenciais de assinatura Android, configure/guarde a chave no EAS e não a baixe para o repositório. A configuração do build fica em `eas.json`; o vínculo de Firebase, quando existir, vem de `app.config.ts`.

Após o EAS concluir:

1. Baixe o arquivo `.apk` do artefato da execução; confirme que o formato é APK, não AAB.
2. Registre no `STATUS-EXECUCAO.md` o número/link da execução, versão, SHA-256 e resultado de instalação em aparelho. Não registre tokens ou chaves.
3. Instale e abra o app, configure a URL HTTPS, entre, confira as quatro abas, exporte JSON/CSV e importe a prévia. Com FCM pronto, teste alerta em primeiro e segundo plano.

O APK assinado pode instalar sem Android Studio, mas depende de acesso ao projeto EAS e das credenciais de assinatura. Esta execução validou a configuração, o lint, o typecheck e o Expo Doctor. O CLI EAS respondeu `Not logged in`, e o computador não tem Java, Android SDK/ADB ou Android Studio; por isso não há artefato APK ou teste físico para registrar ainda. Isso é uma pendência externa concreta, não um build concluído.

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

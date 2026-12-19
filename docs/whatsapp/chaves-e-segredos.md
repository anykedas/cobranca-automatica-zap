# Chave de cifragem e recuperação de segredos

`META_CONFIG_KEY` é uma chave Base64 de 32 bytes lida apenas pelo backend. Ela cifra os segredos Meta no banco com AES-256-GCM. Nunca a coloque no painel Meta, APK, Git, chat ou arquivo de backup compartilhado.

```mermaid
flowchart TD
  A[.env no servidor, modo 600] -->|somente backend| B[AES-256-GCM]
  B --> C[meta_secrets no PostgreSQL]
  D[Backup PostgreSQL + mídia] -. não contém chave .-> C
  E[Cópia de recuperação criptografada] -->|mesma chave e versão| B
  F[Meta UI] -->|valores Meta cifrados na gravação| B
  F -. recebe somente máscara .-> G[Administrador]
```

## Provisionamento

`scripts/install.sh` e `scripts/update.sh` chamam `scripts/ensure-meta-key.sh`. Se a chave não existir, o helper gera uma vez, grava em `.env` com modo `600` e não imprime o valor. Se já existir, valida 32 bytes e preserva. Se estiver vazia e houver ciphertext no banco, interrompe para impedir que uma nova chave torne os segredos irrecuperáveis. Nunca apague a chave para provocar regeneração.

## Cópia de recuperação

1. Guarde a chave atual e `META_CONFIG_KEY_VERSION` em um cofre de segredos ou arquivo criptografado separado, com acesso restrito aos responsáveis pela recuperação.
2. Guarde um identificador de versão que permita selecionar a mesma chave usada no momento do dump. O `backup.sh` inclui PostgreSQL e mídia, mas exclui `.env`, chave Meta e credenciais Firebase.
3. Em restauração, pare o backend, restaure o banco/mídia em ambiente validado, recoloque no `.env` a chave e versão correspondentes, confira permissão `600` e só então inicie o backend.
4. Se a chave correspondente se perdeu, o ciphertext não pode ser recuperado. Não tente substituir por outra; mantenha o backup isolado e investigue o cofre de recuperação.

## Firebase Cloud Messaging

- A chave de serviço fica no servidor em `secrets/firebase-service-account.json`, fora do Git, do backup compartilhado e do APK. O backend recebe somente o caminho `/run/secrets/firebase-service-account.json` pelo volume Docker somente leitura.
- No host, restrinja o diretório `secrets` a `700` e o arquivo a `600`; ambos devem pertencer ao UID/GID do usuário `node` dentro do container. Configure `FCM_PROJECT_ID` no `.env` do servidor a partir do `project_id` da chave, sem registrar o conteúdo da chave em logs.
- O app Android recebe apenas `google-services.json` dentro do APK. Esse arquivo é configuração do cliente; nunca inclua nele a chave de serviço.
- `POST /api/devices/validate` autentica FCM com `validate_only` e um token sintético: não entrega alerta. O teste de notificação do app é separado e deve apontar para o aparelho do próprio operador, nunca para aparelho de cliente.

## Rotação planejada

Execute somente por operador de servidor autorizado, com backup recente verificado e ID de uma conta ADMIN real:

```bash
sudo bash scripts/rotate-meta-key.sh <id-do-administrador>
```

O script faz backup de banco e mídia, valida a chave atual, para somente o backend para suspender workers, cria chave e versão novas, mantém a chave anterior temporariamente como `META_CONFIG_KEY_PREVIOUS`, executa a recriptografia transacional e reinicia o backend. Não imprime tokens ou chaves. O serviço grava auditoria com autor, campos e horário, sem valores secretos. Depois da recriptografia ele força o modo `SIMULATION` e invalida conexão/webhook verificados; o script só remove a chave anterior do `.env` depois de sucesso.

Se houver falha, o script conserva as duas chaves e tenta subir o backend com ambas disponíveis. Preserve o `.env`, backup e log de erro sem habilitar debug; não tente outra rotação até confirmar os `keyVersion` no banco. O modo permanece simulado quando a transação de rotação conclui.

Depois de uma rotação concluída, use a tela **Integração Meta** para testar conexão sem enviar mensagem, confira o webhook assinado e o estado dos modelos. Ativação de envios continua sujeita aos bloqueios de elegibilidade e aprovação; rotação nunca habilita o scheduler.

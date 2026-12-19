# Paridade do app Android com o painel web

Atualizado em 18/12/2026. A referência para clientes, cobranças, pagamentos, despesas e relatórios é a API ligada ao PostgreSQL; o app não inventa totais locais. Todas as operações de escrita passam pelos endpoints autenticados existentes e registram ator/horário. O app envia `X-Client-App: MOBILE` para distinguir a auditoria.

## Inventário de controles do painel

| Área/tela web | Controles web inventariados | Estado no app Android | Observação |
|---|---|---|---|
| Dashboard | Resumo de clientes, vencimentos, envios e atalho para baixa | Incluído em **Relatório** e nas listas de clientes | Valores e quantidade de pagamentos vêm de `payments`; clientes pagantes são distintos por cliente. |
| Gestão de clientes | Criar, buscar, filtrar, editar todos os campos, vencimento, recorrência, valor, mensagem, origem, status, consentimento, detalhes e pagamentos | Incluído nas abas **Chip 1** e **Chip 2** | Origem pode ser trocada ao editar. Telefone normalizado; duplicidade responde conflito legível. Auditoria preserva ator, data, origem e campos alterados. |
| Clientes: excluir | Excluir sem histórico; impedir exclusão destrutiva quando há pagamentos/conversas | Incluído nas duas listas | Confirma antes. Se API apontar histórico, oferece desativação e preserva os registros. |
| Pagamento do cliente | Registrar baixa, informar valor/data/notas e avançar vencimento | Incluído em **Relatório** e nos cartões de cliente | Endpoint autenticado e idempotente; avanço único, autor auditado e cancelamento de D+1 enfileirado no ciclo pago. O painel atual não fornece ação de desfazer baixa; veja exclusões abaixo. |
| Histórico de pagamentos | Consultar pagamentos de cada cliente e autor | Incluído nos cartões de cliente | Histórico é leitura do backend e inclui valor, datas e usuário quando disponível. |
| Central de Contatos | Fila manual, abrir WhatsApp com mensagem, progresso, concluir/reabrir e atalho ao atendimento oficial | Incluído em **Chip 1/Chip 2** e **Conversas** | Mensagem compartilhada pode ser editada em Configurações; mensagem personalizada por cliente continua disponível. Chip 2 usa migração/atalho do número 1 conforme regras do servidor. |
| Modelos e cobrança | Textos D-1/dia/D+1, chave Pix, empresa, link de pagamento | Incluído em **Configurações** | Alterações persistidas em `/settings`; envios continuam sob modo do servidor. |
| Financeiro | Receita, despesas pagas/pendentes, margem, inadimplência, DRE mensal/anual e CRUD/quitação de fornecedor | Incluído em **Relatório** | Totais de receita consultam `payments`; despesas consultam as tabelas de fornecedores. |
| Histórico de envios | Consultar status de envios, entregas e falhas | Incluído em **Configurações** para fila oficial, simulações e auditoria; mensagens recebidas/enviadas ficam em **Conversas** | Retenção e conteúdo seguem a API, sem cópia local. |
| Caixa do WhatsApp Oficial | Conversas, não lidas, janela, mensagens, modelos aprovados, mídia e resposta humana | Incluído em **Conversas** | Resposta normal/mídia respeita a janela e as regras autenticadas do servidor. Nenhuma resposta automática é adicionada. |
| Integração Meta | Status, IDs, segredos, templates, webhook/token, teste, modo e trilha de auditoria | Incluído em **Configurações**, somente ADMIN | Segredos cifrados e campos mascarados; teste de conexão não envia mensagem. O servidor bloqueia ativação sem elegibilidade. |
| Fila/dispatches Meta | Consultar fila, simulações e auditoria administrativa | Incluído como leitura em **Configurações**, somente ADMIN | A política/credenciais mantêm produção em simulação; não há envio de cliente real neste trabalho. |
| Conta e sessão | Editar nome/e-mail, trocar senha, encerrar sessão | Incluído em **Configurações** | Ao trocar e-mail/senha, sessões antigas são encerradas conforme API. |
| Endereço e saúde do servidor | Definir endereço, testar API e ver estado de conexão | Incluído em **Configurações** | O app mostra confirmação visual persistente ao salvar e o resultado do teste. |
| Alertas | Saúde, permissão push, otimização de bateria, tela cheia, registro e teste do aparelho | Incluído em **Configurações** | `validate_only` do FCM testa autenticação sem entrega; botão de teste do aparelho só envia para o dispositivo logado. |
| Backup de contatos | Exportar JSON/CSV, importar, pré-visualizar e deduplicar | Incluído em **Configurações** | Contatos são tratados pelo endpoint de backup, com prévia antes da importação. |
| Backup e manutenção | Backup/restauração integral do banco, comandos de containers e manutenção do VPS | Fora do app | Operações de infraestrutura e restauração podem substituir dados de todos os clientes. A decisão é manter acesso com operador/backup controlado no servidor; o app mantém o backup portátil de contatos. |
| Histórico de mensagens manuais legado | Auditoria geral de mensagens da integração WhatsApp legada | Fora do app | A tela web agrega registros do transporte legado que não têm operação móvel equivalente na API atual. Conversas oficiais e progresso da Central de Contatos continuam disponíveis no app. Solicitar ao Rosano se quer um endpoint/escopo móvel para essa auditoria legada. |
| Administração de usuários e papéis | Gestão de usuários, concessões/revogação de papéis | Fora do app | O painel atual não tem tela de administração de usuários; a API aplica os papéis existentes e o app distingue ADMIN nas funções Meta. Se o painel ganhar CRUD de usuários, incluir em etapa própria. |
| Desfazer pagamento | Reverter ou excluir uma baixa registrada | Fora do app | O painel atual não oferece essa ação nem endpoint de estorno. Uma correção de ledger precisa de fluxo explícito e auditável aprovado pelo Rosano; até isso existir, o app não altera/exclui baixa já registrada. |

## Regras funcionais e de segurança

- **Chip 1** e **Chip 2** listam a origem persistida no cliente. Novos clientes criados em cada aba recebem aquela origem; ao editar, é possível trocar a origem. Clientes do Chip 2 permanecem manuais até migração individual autorizada.
- Busca cobre nome/telefone; filtros incluem ativo/inativo, em dia, vencido e pago no mês; ordenação usa o vencimento retornado pelo servidor.
- Opt-in/opt-out só é gravado por escolha explícita do operador e exige a fonte do registro. Nenhuma autorização é presumida pelo cadastro. Opt-out cancela envios pendentes conforme backend.
- O relatório seleciona período e lê agregado de `payments`; integração compara soma, contagem e clientes distintos com queries diretas no banco.
- Exclusão exige confirmação; o backend preserva o histórico ao bloquear a exclusão e o app oferece desativação.
- Configuração Meta é administrativa e auditada. Segredos ficam cifrados no backend; IDs e valores de segredo não são revelados em texto integral. Modo de envio permanece sujeito aos gates do servidor.
- Importação/exportação no app é de contatos. Chave Firebase de serviço é somente do backend, fora do Git e do pacote Android; o APK recebe somente `google-services.json`.

## Checklist da especificação

- [x] Cinco abas na ordem Conversas, Chip 1, Chip 2, Relatório, Configurações.
- [x] Cadastro, edição (inclusive vencimento/origem), filtro, status, consentimento, auditoria e exclusão segura.
- [x] Histórico e baixa idempotente; relatório conferido contra `payments`.
- [x] Configurações de servidor/conta/Meta/webhook/templates/alertas/backup de contatos documentadas e disponíveis no app dentro dos papéis da API.
- [x] Exclusões e razões explicitadas para decisão do Rosano.
- [ ] Testes somente em PostgreSQL descartável; deploy em modo simulação; cliente de teste VPS removido e contagens reais conferidas (registrar evidência final em `STATUS-EXECUCAO.md`).
- [ ] APK EAS final único inclui Firebase Android config; chave de serviço mantida fora do APK e protegida no VPS (registrar hash/tamanho/build em `STATUS-EXECUCAO.md`).

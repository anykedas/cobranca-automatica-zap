# Modelos de mensagem para a Meta

Os nomes, idiomas e parâmetros abaixo são os valores padrão editáveis no painel. `approved` começa falso e só deve ser atualizado depois da aprovação observada na WABA. Nenhum modelo é enviado pelo cron se estiver pendente, pausado ou reprovado.

## Modelos propostos

| Nome | Idioma | Categoria proposta | Corpo sugerido |
|---|---|---|---|
| `lembrete_vencimento` | `pt_BR` | Utility | Olá, {{1}}. Sua fatura de R$ {{2}} vence amanhã, {{3}}. Se já pagou, desconsidere este lembrete. |
| `aviso_vencido` | `pt_BR` | Utility | Olá, {{1}}. Ainda não identificamos o pagamento de R$ {{2}} com vencimento ontem, {{3}}. Pix {{4}} ou link {{5}}. Se já pagou, desconsidere. |
| `retomada_contato` | `pt_BR` | Utility | Olá, {{1}}. Podemos continuar o atendimento sobre sua fatura de {{2}} por aqui? |
| `aviso_novo_numero` | `pt_BR` | Utility | Olá, {{1}}. Este é o novo número de atendimento da {{2}} para suas faturas. Salve este contato para falar conosco. |

O corpo e a categoria são propostas para revisão. A aprovação da Meta é a fonte de verdade. A política atual da Meta lista cobrança de dívidas entre as atividades proibidas. Portanto, o uso para cobrança de fatura deve ficar em simulação até a Meta esclarecer a elegibilidade por escrito ou a atividade ser confirmada como permitida. Não tente contornar a regra mudando o nome ou a categoria do modelo. Ver [Política de mensagens comerciais do WhatsApp](https://business.whatsapp.com/policy).

## Submissão e conferência

1. Em WhatsApp Manager, abra a conta correspondente à linha 1 e a biblioteca de modelos.
2. Crie cada modelo com o nome, idioma e categoria efetivamente permitidos pela Meta. Use variáveis de texto na ordem indicada.
3. Aguarde a decisão. Registre o nome, o idioma, o estado e a categoria retornada pela API no painel. O estado local não aprova um modelo.
4. Se o estado for pausado, rejeitado ou a política não permitir cobrança, mantenha o envio desligado ou em simulação.
5. Confirme `PIX_KEY`, `PAYMENT_LINK` e `COMPANY_NAME` no sistema antes de usar o modelo de vencido ou apresentação. O código deve bloquear envio com parâmetro vazio.

`retomada_contato` só pode ser usada quando houver contexto real do atendimento. `aviso_novo_numero` é uma ação individual iniciada por pessoa. Nenhum dos dois entra na rotina D-1/D+1.

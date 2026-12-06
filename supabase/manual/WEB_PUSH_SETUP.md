# ELEVE — Web Push persistente

A implementação usa três peças: Service Worker no navegador, tabela de inscrições no Supabase e Edge Functions para envio. O calendário também foi ajustado para ocupar toda a largura do módulo.

## 1. Chaves VAPID

Gere um par VAPID em ambiente seguro:

```bash
npx web-push generate-vapid-keys
```

Guarde a chave privada somente nos secrets do backend.

## 2. Frontend

Configure a chave pública VAPID no ambiente de build do app:

```text
VITE_WEB_PUSH_PUBLIC_KEY=SUA_CHAVE_PUBLICA_VAPID
```

O botão de sino do ELEVE registra `/sw.js` e salva a subscription da conta na tabela `push_subscriptions`.

## 3. Edge Functions

Configure os secrets das funções:

```text
VAPID_PUBLIC_KEY=SUA_CHAVE_PUBLICA_VAPID
VAPID_PRIVATE_KEY=SUA_CHAVE_PRIVADA_VAPID
VAPID_SUBJECT=mailto:contato@eleveimob.com.br
WEB_PUSH_CRON_SECRET=UM_SEGREDO_LONGO_E_ALEATORIO
```

As variáveis `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são lidas no backend do Supabase. A chave de serviço nunca deve ir para o navegador.

Faça deploy das funções:

```bash
supabase functions deploy send-web-push
supabase functions deploy process-scheduled-notifications
```

## 4. Banco de dados

Execute `supabase/manual/INSTALL_WEB_PUSH.sql` no SQL Editor do projeto quando a migration automática não for aplicada. Ele cria as inscrições privadas, o controle de entregas e o Job de lembretes com pg_cron/pg_net.

A documentação oficial do Supabase recomenda Vault + pg_cron + pg_net para chamadas programadas a Edge Functions.

## 5. Comportamento

- vendas novas: push para os corretores envolvidos;
- autorização financeira gerada: push para os participantes financeiros;
- pagamento confirmado: push para os participantes financeiros;
- compromisso: push persistente para a própria conta;
- lembrete de compromisso: push em até 24 horas e novamente na janela de 1 hora;
- pagamento pendente: lembrete diário enquanto a autorização continuar aberta;
- navegador fechado: o Service Worker recebe o push e exibe a notificação no sistema operacional.

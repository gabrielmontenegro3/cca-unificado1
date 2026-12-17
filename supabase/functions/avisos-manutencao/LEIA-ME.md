# Avisos da manutenção preventiva por e-mail

Todo dia às 8h (Brasília), esta função olha cada condomínio que tem e-mails salvos na janela
**Avisos** (tela Manutenção preventiva) e manda um e-mail quando um subsistema:

- vai vencer dentro dos **dias de antecedência** configurados (padrão: 7 dias) → aviso "chegando";
- vence **hoje** ou já está **atrasado** → aviso de vencimento.

A data prevista de cada subsistema é a **última execução registrada + a periodicidade** (a do
subsistema ou, se ele não tiver, a do sistema). Subsistema que nunca teve execução registrada
ainda não tem data, então não gera aviso. Cada aviso sai uma vez só; quando uma nova execução é
registrada, a data muda e o ciclo recomeça.

O envio usa a [Resend](https://resend.com), que tem plano gratuito (confira os limites atuais no site).

## Passo a passo (uma vez só)

### 1. Banco de dados
No **SQL Editor** do Supabase, rode o arquivo `supabase/manutencao-avisos.sql` inteiro.

### 2. Conta na Resend
1. Crie a conta em https://resend.com.
2. Em **Domains**, adicione o domínio de onde os e-mails vão sair (ex.: `seudominio.com.br`) e
   cadastre no seu provedor de DNS os registros que a Resend mostrar. Sem domínio verificado, a
   Resend só deixa enviar para o seu próprio e-mail (serve para testar).
3. Em **API Keys**, crie uma chave com permissão de envio e copie.

### 3. Publicar a função
Precisa do [Supabase CLI](https://supabase.com/docs/guides/cli) (`npm i -g supabase` ou `npx supabase`).

```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase secrets set RESEND_API_KEY=re_xxxxxxxx
npx supabase secrets set AVISOS_REMETENTE="CCA Avisos <avisos@seudominio.com.br>"
npx supabase secrets set AVISOS_CRON_SECRET=um-texto-aleatorio-e-longo
npx supabase functions deploy avisos-manutencao
```

### 4. Agendar o envio diário
Abra `supabase/manutencao-avisos-agendamento.sql`, troque `<PROJECT_REF>`, `<ANON_KEY>` e
`<AVISOS_CRON_SECRET>` e rode no SQL Editor (sem salvar os valores no git).

### 5. Testar
Na tela **Manutenção preventiva**, clique em **Avisos**, salve os e-mails e use
**Enviar e-mail de teste**. O teste manda na hora a lista atual do condomínio.

## Conferir se está rodando
```sql
SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;   -- execuções do agendamento
SELECT * FROM net._http_response ORDER BY created DESC LIMIT 10;      -- resposta da função
SELECT * FROM manutencao_avisos_enviados ORDER BY enviado_em DESC;     -- o que já foi avisado
```

## WhatsApp
Os números ficam salvos na mesma janela, mas o envio por WhatsApp ainda não existe: precisa de
um provedor da API oficial do WhatsApp Business (ex.: Twilio, Z-API). Dá para acrescentar nesta
mesma função depois.

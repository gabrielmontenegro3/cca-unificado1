-- Agenda o envio diário dos avisos da manutenção preventiva (todo dia às 8h de Brasília).
-- Rode DEPOIS de publicar a função avisos-manutencao (veja supabase/functions/avisos-manutencao/LEIA-ME.md).
--
-- Antes de rodar, troque os 3 valores entre < >:
--   <PROJECT_REF>         o código do projeto (ex.: abcdefghijklmnop), visto na URL do Supabase
--   <ANON_KEY>            Project Settings → API → anon public
--   <AVISOS_CRON_SECRET>  o mesmo texto que você salvou no segredo AVISOS_CRON_SECRET da função
-- Não salve este arquivo com os valores preenchidos no git: cole no SQL Editor e rode de lá.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Se já existir um agendamento com este nome, troca pelo novo.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'avisos-manutencao-diario';

-- 11:00 UTC = 08:00 em Brasília.
SELECT cron.schedule(
  'avisos-manutencao-diario',
  '0 11 * * *',
  $$
  SELECT net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/avisos-manutencao',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <ANON_KEY>',
      'x-cron-secret', '<AVISOS_CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- Conferir: SELECT * FROM cron.job WHERE jobname = 'avisos-manutencao-diario';
-- Ver as últimas execuções: SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
-- Respostas da função: SELECT * FROM net._http_response ORDER BY created DESC LIMIT 10;

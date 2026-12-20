-- =====================================================================
-- Agenda o lembrete: todo dia 1, às 9h de Brasília (12h UTC).
-- Antes de rodar, troque:
--   SEU-PROJETO      -> o código do seu projeto (aparece no endereço do Supabase,
--                       ex.: https://abcdxyz.supabase.co  ->  abcdxyz)
--   SEGREDO-DO-CRON  -> o mesmo texto que você cadastrou em
--                       Edge Functions > Secrets com o nome CRON_SECRET
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('lembrete-dia-1')
where exists (select 1 from cron.job where jobname = 'lembrete-dia-1');

select cron.schedule(
  'lembrete-dia-1',
  '0 12 1 * *',
  $$
  select net.http_post(
    url     := 'https://SEU-PROJETO.supabase.co/functions/v1/lembrete',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', 'SEGREDO-DO-CRON'),
    body    := jsonb_build_object('acao', 'cron')
  );
  $$
);

-- Deve aparecer 1 linha com o agendamento:
select jobname, schedule from cron.job;

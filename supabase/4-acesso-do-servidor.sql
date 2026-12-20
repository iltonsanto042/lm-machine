-- Dá às funções do servidor (FUNCIONARIO e LEMBRETE) acesso ao banco.
-- Projetos novos do Supabase não dão esse acesso automaticamente.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

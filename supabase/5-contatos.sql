-- Contatos dos clientes (só o dono vê: a tabela clientes já é bloqueada para funcionários).
alter table public.clientes add column if not exists contato_nome text not null default '';
alter table public.clientes add column if not exists whatsapp     text not null default '';
alter table public.clientes add column if not exists email        text not null default '';
alter table public.clientes add column if not exists endereco     text not null default '';
alter table public.clientes add column if not exists obs_contato  text not null default '';

-- Deve aparecer as 5 colunas novas:
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'clientes'
  and column_name in ('contato_nome', 'whatsapp', 'email', 'endereco', 'obs_contato');

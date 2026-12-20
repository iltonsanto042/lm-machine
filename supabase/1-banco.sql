-- =====================================================================
-- LM machine · banco de dados
-- Cole este arquivo INTEIRO no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem problema: ele só cria o que ainda não existe.
-- =====================================================================

-- ---------- Perfis: quem é dono e quem é funcionário ----------
create table if not exists public.perfis (
  id        uuid primary key references auth.users (id) on delete cascade,
  papel     text not null check (papel in ('dono', 'funcionario')),
  nome      text not null,
  usuario   text unique,
  criado_em timestamptz not null default now()
);

create or replace function public.eh_dono()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'dono');
$$;

create or replace function public.tem_perfil()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid());
$$;

-- ---------- Clientes (locais). Cada cliente tem uma máquina ----------
create table if not exists public.clientes (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null check (length(trim(nome)) > 0),
  percentual numeric(5,2) not null default 20 check (percentual >= 0 and percentual <= 100),
  chave_pix  text not null default '',
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
alter table public.clientes add column if not exists contato_nome text not null default '';
alter table public.clientes add column if not exists whatsapp     text not null default '';
alter table public.clientes add column if not exists email        text not null default '';
alter table public.clientes add column if not exists endereco     text not null default '';
alter table public.clientes add column if not exists obs_contato  text not null default '';

-- ---------- Arrecadação do mês por cliente (valores em centavos) ----------
create table if not exists public.arrecadacoes (
  cliente_id       uuid not null references public.clientes (id) on delete restrict,
  mes              text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  dinheiro_cent    bigint not null default 0 check (dinheiro_cent >= 0),
  pix_cent         bigint not null default 0 check (pix_cent >= 0),
  cartao_cent      bigint not null default 0 check (cartao_cent >= 0),
  origem           text not null default 'manual' check (origem in ('manual', 'importacao', 'api')),
  pago             boolean not null default false,
  pago_em          timestamptz,
  percentual_pago  numeric(5,2),
  bruto_pago_cent  bigint,
  repasse_pago_cent bigint,
  atualizado_em    timestamptz not null default now(),
  primary key (cliente_id, mes)
);

-- Repasse = bruto x percentual, arredondado em centavos (metade sobe).
-- A mesma conta existe no app (js/calculo.js).
create or replace function public.calc_repasse(bruto bigint, percentual numeric)
returns bigint language sql immutable as $$
  select ((bruto * round(percentual * 100)::bigint) + 5000) / 10000;
$$;

-- Depois de pago, os valores ficam congelados.
create or replace function public.trava_pago()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  if tg_op = 'UPDATE' and old.pago and new.pago and (
       new.dinheiro_cent is distinct from old.dinheiro_cent or
       new.pix_cent      is distinct from old.pix_cent or
       new.cartao_cent   is distinct from old.cartao_cent or
       new.percentual_pago   is distinct from old.percentual_pago or
       new.bruto_pago_cent   is distinct from old.bruto_pago_cent or
       new.repasse_pago_cent is distinct from old.repasse_pago_cent) then
    raise exception 'Este mês já foi pago para este cliente. Desfaça o pagamento antes de mudar os valores.';
  end if;
  return new;
end $$;

drop trigger if exists trava_pago on public.arrecadacoes;
create trigger trava_pago before insert or update on public.arrecadacoes
  for each row execute function public.trava_pago();

create or replace function public.marcar_pago(p_cliente uuid, p_mes text)
returns void language plpgsql security invoker set search_path = public as $$
declare
  v_pct numeric; v_bruto bigint;
begin
  if not public.eh_dono() then raise exception 'Sem permissão'; end if;
  select percentual into v_pct from clientes where id = p_cliente;
  if v_pct is null then raise exception 'Cliente não encontrado'; end if;
  insert into arrecadacoes (cliente_id, mes) values (p_cliente, p_mes) on conflict do nothing;
  select dinheiro_cent + pix_cent + cartao_cent into v_bruto
    from arrecadacoes where cliente_id = p_cliente and mes = p_mes;
  update arrecadacoes set
    pago = true, pago_em = now(), percentual_pago = v_pct,
    bruto_pago_cent = v_bruto, repasse_pago_cent = public.calc_repasse(v_bruto, v_pct)
  where cliente_id = p_cliente and mes = p_mes and not pago;
end $$;

create or replace function public.desfazer_pagamento(p_cliente uuid, p_mes text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not public.eh_dono() then raise exception 'Sem permissão'; end if;
  update arrecadacoes set pago = false, pago_em = null, percentual_pago = null,
    bruto_pago_cent = null, repasse_pago_cent = null
  where cliente_id = p_cliente and mes = p_mes;
end $$;

-- ---------- Custo da pelúcia, valendo a partir de um mês ----------
create table if not exists public.custos_pelucia (
  vigente_desde text primary key check (vigente_desde ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  custo_cent    bigint not null check (custo_cent > 0)
);
insert into public.custos_pelucia (vigente_desde, custo_cent) values ('2000-01', 1428)
  on conflict do nothing;

-- ---------- Abastecimentos (enviados pelo funcionário) ----------
create table if not exists public.abastecimentos (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references public.clientes (id) on delete restrict,
  cliente_nome     text not null default '',
  funcionario_id   uuid references public.perfis (id) on delete set null,
  funcionario_nome text not null default '',
  quantidade       int not null check (quantidade between 1 and 999),
  observacao       text not null default '' check (length(observacao) <= 500),
  fotos            text[] not null default '{}' check (cardinality(fotos) <= 6),
  mes              text not null default '',
  criado_em        timestamptz not null default now()
);
create index if not exists abastecimentos_mes on public.abastecimentos (mes);
create index if not exists abastecimentos_func on public.abastecimentos (funcionario_id, criado_em desc);

-- Data, mês (horário de Brasília), autor e nome do local são preenchidos
-- pelo próprio banco: o celular não consegue mudar.
create or replace function public.prepara_abastecimento()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_cli record; f text;
begin
  select nome, ativo into v_cli from clientes where id = new.cliente_id;
  if v_cli is null or not v_cli.ativo then raise exception 'Local inválido'; end if;
  new.criado_em := now();
  new.mes := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  new.funcionario_id := auth.uid();
  new.funcionario_nome := coalesce((select nome from perfis where id = auth.uid()), '');
  new.cliente_nome := v_cli.nome;
  foreach f in array new.fotos loop
    if f !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$') then
      raise exception 'Foto inválida';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists prepara_abastecimento on public.abastecimentos;
create trigger prepara_abastecimento before insert on public.abastecimentos
  for each row execute function public.prepara_abastecimento();

-- Lista de locais para o funcionário: SÓ id e nome. Nada de Pix ou percentual.
create or replace function public.locais_ativos()
returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome from clientes c
  where c.ativo and public.tem_perfil()
  order by c.nome;
$$;

-- ---------- Celulares que recebem o lembrete (só do dono) ----------
create table if not exists public.push_inscricoes (
  endpoint  text primary key,
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh    text not null,
  auth      text not null,
  aparelho  text not null default '',
  criado_em timestamptz not null default now()
);

-- Chaves internas do servidor (só as funções do servidor leem)
create table if not exists public.config_servidor (
  chave text primary key,
  valor jsonb not null
);

-- Lista do dia 1: quem ainda falta pagar no mês (usada pelo lembrete)
create or replace function public.repasses_pendentes(p_mes text)
returns table (nome text, chave_pix text, repasse_cent bigint)
language sql stable set search_path = public as $$
  select c.nome, c.chave_pix,
         public.calc_repasse(a.dinheiro_cent + a.pix_cent + a.cartao_cent, c.percentual)
  from arrecadacoes a join clientes c on c.id = a.cliente_id
  where a.mes = p_mes and not a.pago
    and public.calc_repasse(a.dinheiro_cent + a.pix_cent + a.cartao_cent, c.percentual) > 0
  order by c.nome;
$$;

-- =====================================================================
-- SEGURANÇA (Row Level Security)
-- Funcionário: só lê a lista de locais (função acima), cria abastecimento
-- e vê os próprios envios. Nenhuma tabela financeira fica visível para ele.
-- =====================================================================
alter table public.perfis          enable row level security;
alter table public.clientes        enable row level security;
alter table public.arrecadacoes    enable row level security;
alter table public.custos_pelucia  enable row level security;
alter table public.abastecimentos  enable row level security;
alter table public.push_inscricoes enable row level security;
alter table public.config_servidor enable row level security;

revoke all on all tables in schema public from anon;
-- O servidor (funções) usa o papel service_role. Projetos novos não dão acesso automático:
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
revoke all on public.config_servidor from authenticated;
grant select on public.perfis to authenticated;
grant select, insert, update, delete on public.clientes, public.arrecadacoes,
  public.custos_pelucia, public.abastecimentos, public.push_inscricoes to authenticated;

revoke execute on function public.repasses_pendentes(text) from public, anon, authenticated;
revoke execute on function public.marcar_pago(uuid, text), public.desfazer_pagamento(uuid, text),
  public.locais_ativos() from public, anon;
grant execute on function public.marcar_pago(uuid, text), public.desfazer_pagamento(uuid, text),
  public.locais_ativos() to authenticated;

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated
  using (id = auth.uid() or public.eh_dono());

drop policy if exists dono_clientes on public.clientes;
create policy dono_clientes on public.clientes for all to authenticated
  using (public.eh_dono()) with check (public.eh_dono());

drop policy if exists dono_arrecadacoes on public.arrecadacoes;
create policy dono_arrecadacoes on public.arrecadacoes for all to authenticated
  using (public.eh_dono()) with check (public.eh_dono());

drop policy if exists dono_custos on public.custos_pelucia;
create policy dono_custos on public.custos_pelucia for all to authenticated
  using (public.eh_dono()) with check (public.eh_dono());

drop policy if exists dono_push on public.push_inscricoes;
create policy dono_push on public.push_inscricoes for all to authenticated
  using (public.eh_dono() and user_id = auth.uid())
  with check (public.eh_dono() and user_id = auth.uid());

drop policy if exists abast_dono on public.abastecimentos;
create policy abast_dono on public.abastecimentos for all to authenticated
  using (public.eh_dono()) with check (public.eh_dono());

drop policy if exists abast_func_ler on public.abastecimentos;
create policy abast_func_ler on public.abastecimentos for select to authenticated
  using (funcionario_id = auth.uid() and public.tem_perfil());

drop policy if exists abast_func_criar on public.abastecimentos;
create policy abast_func_criar on public.abastecimentos for insert to authenticated
  with check (public.tem_perfil());

-- O funcionário não pode alterar nem apagar envios (só o dono, pela política abast_dono).

-- =====================================================================
-- FOTOS: pasta privada "fotos". Cada funcionário grava na própria subpasta.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728,
  allowed_mime_types = array['image/jpeg'];

drop policy if exists fotos_enviar on storage.objects;
create policy fotos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.tem_perfil()
              and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists fotos_ver on storage.objects;
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (public.eh_dono()
         or ((storage.foldername(name))[1] = auth.uid()::text and public.tem_perfil())));

drop policy if exists fotos_apagar on storage.objects;
create policy fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.eh_dono());

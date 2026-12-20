-- =====================================================================
-- Rode DEPOIS de criar seu usuário em Authentication > Users > Add user.
-- Troque SEU-EMAIL-AQUI pelo e-mail que você usou e clique em Run.
-- =====================================================================
insert into public.perfis (id, papel, nome)
select id, 'dono', 'Dono' from auth.users where email = lower('SEU-EMAIL-AQUI')
on conflict (id) do update set papel = 'dono';

-- Deve aparecer 1 linha com papel = dono:
select p.papel, u.email from public.perfis p join auth.users u on u.id = p.id;

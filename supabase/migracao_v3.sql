-- =====================================================================
-- Painel CIPA Azul: migração para a versão 3
-- Quem já usa a versão 2 roda este arquivo uma vez no SQL Editor do Supabase.
-- Pode ser executado de novo sem problema.
--   1) Perfis de acesso: o administrador cria perfis com nome e marca as funcionalidades.
--   2) Horário nas reuniões do Fórum Nacional.
-- =====================================================================

-- ---------- 1) Perfis de acesso ----------
-- Funcionalidades que podem ser marcadas em um perfil:
--   bases, cipas, temas, forum  : cadastrar e editar esses itens
--   acoes                       : registrar ações e alterar só as próprias
--   acoes_todas                 : alterar e excluir ações de qualquer pessoa
--   usuarios                    : criar usuários, resetar senha, ativar e desativar
--   historico                   : consultar o histórico de alterações
-- O perfil "Administrador" é fixo: tem acesso a tudo, inclusive à gestão de perfis.
create table if not exists public.perfis_acesso (
  id bigint generated always as identity primary key,
  nome text not null unique check (length(trim(nome)) between 2 and 40),
  descricao text check (descricao is null or length(descricao) <= 160),
  permissoes text[] not null default '{}'
    check (permissoes <@ array['bases', 'cipas', 'temas', 'acoes', 'acoes_todas', 'forum', 'usuarios', 'historico']::text[]),
  administrador boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists perfis_acesso_um_administrador on public.perfis_acesso ((true)) where administrador;

insert into public.perfis_acesso (nome, descricao, permissoes, administrador)
values ('Administrador', 'Acesso total, inclusive usuários e perfis.',
        array['bases', 'cipas', 'temas', 'acoes', 'acoes_todas', 'forum', 'usuarios', 'historico'], true),
       ('Usuário', 'Registra ações e fotos da própria base.', array['acoes'], false)
on conflict (nome) do nothing;

alter table public.perfis add column if not exists perfil_id bigint references public.perfis_acesso (id) on delete restrict;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'perfis' and column_name = 'perfil') then
    update public.perfis p set perfil_id = a.id
    from public.perfis_acesso a
    where p.perfil_id is null
      and a.nome = case when p.perfil = 'administrador' then 'Administrador' else 'Usuário' end;
  end if;
end $$;
update public.perfis set perfil_id = (select id from public.perfis_acesso where nome = 'Usuário')
where perfil_id is null;
alter table public.perfis alter column perfil_id set not null;
create index if not exists perfis_perfil_id on public.perfis (perfil_id);

-- Funções de permissão (trocam a coluna antiga "perfil" pelo perfil de acesso)
create or replace function public.tem_permissao(p_funcionalidade text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.perfis u join public.perfis_acesso a on a.id = u.perfil_id
                     where u.user_id = auth.uid() and u.ativo and u.bloqueado_em is null and not u.troca_senha
                       and (a.administrador or p_funcionalidade = any (a.permissoes))); $$;

create or replace function public.eh_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.perfis u join public.perfis_acesso a on a.id = u.perfil_id
                     where u.user_id = auth.uid() and a.administrador
                       and u.ativo and u.bloqueado_em is null and not u.troca_senha); $$;

create or replace function public.pode_editar_acao(p_acao bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.tem_permissao('acoes_todas') or (public.tem_permissao('acoes') and exists (
         select 1 from public.acoes where id = p_acao and criado_por = auth.uid())); $$;

alter table public.perfis drop column if exists perfil;

-- ---------- 2) Horário da reunião do Fórum ----------
alter table public.forum add column if not exists horario time;

-- ---------- Histórico também para os perfis de acesso ----------
drop trigger if exists perfis_acesso_historico on public.perfis_acesso;
create trigger perfis_acesso_historico before insert or update or delete on public.perfis_acesso
  for each row execute function public.registrar_historico();

-- ---------- Visão do fórum para o painel (com horário) ----------
drop view if exists public.painel_forum;
create view public.painel_forum with (security_invoker = true) as
select f.id, f.data, to_char(f.horario, 'HH24:MI') as horario, f.pauta, f.formato, f.situacao,
       case when f.situacao = 'Realizada' then count(fb.id)::int end as bases_presentes,
       string_agg(b.apelido, ', ' order by b.apelido) as bases
from public.forum f
left join public.forum_bases fb on fb.forum_id = f.id
left join public.bases b on b.id = fb.base_id
group by f.id order by f.data, f.horario;
grant select on public.painel_forum to anon, authenticated;

-- ---------- Regras de acesso (RLS) por funcionalidade ----------
do $$
declare t text;
begin
  foreach t in array array['bases', 'cipas', 'temas'] loop
    execute format('drop policy if exists %I_escrita on public.%I', t, t);
    execute format('create policy %I_escrita on public.%I for all to authenticated using (public.tem_permissao(%L)) with check (public.tem_permissao(%L))', t, t, t, t);
  end loop;
  foreach t in array array['forum', 'forum_bases'] loop
    execute format('drop policy if exists %I_escrita on public.%I', t, t);
    execute format('create policy %I_escrita on public.%I for all to authenticated using (public.tem_permissao(''forum'')) with check (public.tem_permissao(''forum''))', t, t);
  end loop;
end $$;

drop policy if exists acoes_inclusao on public.acoes;
create policy acoes_inclusao on public.acoes for insert to authenticated
  with check (public.tem_permissao('acoes_todas') or (public.tem_permissao('acoes') and criado_por = auth.uid()));
drop policy if exists acoes_alteracao on public.acoes;
create policy acoes_alteracao on public.acoes for update to authenticated
  using (public.tem_permissao('acoes_todas') or (public.tem_permissao('acoes') and criado_por = auth.uid()))
  with check (public.tem_permissao('acoes_todas') or (public.tem_permissao('acoes') and criado_por = auth.uid()));
drop policy if exists acoes_exclusao on public.acoes;
create policy acoes_exclusao on public.acoes for delete to authenticated
  using (public.tem_permissao('acoes_todas') or (public.tem_permissao('acoes') and criado_por = auth.uid()));

drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis for select to authenticated
  using (user_id = auth.uid() or public.tem_permissao('usuarios'));

drop policy if exists historico_admin on public.historico;
create policy historico_admin on public.historico for select to authenticated using (public.tem_permissao('historico'));

-- Perfis de acesso: todos os logados leem; só o Administrador cria, altera e exclui.
-- O perfil Administrador não pode ser alterado nem excluído.
alter table public.perfis_acesso enable row level security;
drop policy if exists perfis_acesso_leitura on public.perfis_acesso;
create policy perfis_acesso_leitura on public.perfis_acesso for select to authenticated using (true);
drop policy if exists perfis_acesso_escrita on public.perfis_acesso;
create policy perfis_acesso_escrita on public.perfis_acesso for all to authenticated
  using (public.eh_admin() and not administrador) with check (public.eh_admin() and not administrador);

drop policy if exists fotos_envio on storage.objects;
create policy fotos_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (public.tem_permissao('acoes') or public.tem_permissao('acoes_todas')));
drop policy if exists fotos_exclusao on storage.objects;
create policy fotos_exclusao on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (public.tem_permissao('acoes_todas')
         or (public.tem_permissao('acoes') and owner_id = auth.uid()::text)));

-- ---------- Permissões das tabelas ----------
grant select on public.perfis_acesso to authenticated;
grant insert, update, delete on public.perfis_acesso to authenticated;
grant select on public.perfis_acesso to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.tem_permissao(text) to anon, authenticated;

-- Conferência: deve listar os usuários com o perfil de cada um
select p.usuario, a.nome as perfil from public.perfis p join public.perfis_acesso a on a.id = p.perfil_id order by 1;

-- =====================================================================
-- Migração da versão 1 para a versão 2 (perfis, CIPA separada, ações com fotos,
-- fórum com lista de bases). Rode municipios.sql antes deste arquivo.
-- Tudo roda numa transação: se algo falhar, nada é alterado.
-- =====================================================================
begin;

do $$
begin
  if not exists (select 1 from public.municipios) then
    raise exception 'Rode municipios.sql antes da migração';
  end if;
  if to_regclass('public.administradores') is null then
    raise exception 'Este banco não está na versão 1. Para projeto novo use schema.sql';
  end if;
  if exists (select 1 from public.acoes) or exists (select 1 from public.fotos) then
    raise exception 'Há ações ou fotos da versão 1. Elas precisam ser convertidas manualmente antes da migração';
  end if;
  if exists (select 1 from public.forum where bases_presentes is not null) then
    raise exception 'Há reuniões com número de bases presentes. Elas precisam ser convertidas para lista de bases antes da migração';
  end if;
end $$;

drop view if exists public.painel_bases, public.painel_temas, public.painel_acoes,
  public.painel_forum, public.painel_fotos;
drop table public.acoes, public.fotos;

-- Bases: cidade e UF passam a apontar para a tabela de municípios
create temp table _cipa_v1 on commit drop as
  select id, eleitos, indicados, designados from public.bases;

alter table public.bases add column municipio_id integer references public.municipios (codigo_ibge);
update public.bases b set municipio_id = m.codigo_ibge
from public.municipios m
where m.uf = b.uf
  and translate(lower(trim(m.nome)), 'áàâãäéèêëíìîïóòôõöúùûüç''-', 'aaaaaeeeeiiiiooooouuuuc  ')
    = translate(lower(trim(b.cidade)), 'áàâãäéèêëíìîïóòôõöúùûüç''-', 'aaaaaeeeeiiiiooooouuuuc  ');

do $$
declare faltam text;
begin
  select string_agg(apelido || ' (' || cidade || '/' || uf || ')', ', ') into faltam
  from public.bases where municipio_id is null;
  if faltam is not null then
    raise exception 'Cidade não encontrada na lista de municípios: %. Corrija o nome da cidade e rode de novo', faltam;
  end if;
end $$;

alter table public.bases alter column municipio_id set not null;
alter table public.bases drop column cidade, drop column uf, drop column eleitos, drop column indicados,
  drop column designados, drop column latitude, drop column longitude;

-- Fórum: o número de bases presentes vira lista de bases (tabela forum_bases)
alter table public.forum drop constraint if exists forum_presenca_so_realizada;
alter table public.forum drop column bases_presentes;

-- Administradores passam para a tabela de perfis
create temp table _admins_v1 on commit drop as
  select a.user_id, a.nome, u.email from public.administradores a join auth.users u on u.id = a.user_id;
drop table public.administradores;

-- ===================== estrutura da versão 2 =====================
-- =====================================================================
-- Painel CIPA Azul: banco de dados no Supabase (versão 2)
-- Projeto novo: no SQL Editor, rode primeiro municipios.sql (cidades com latitude e
-- longitude) e depois este arquivo. Pode ser executado mais de uma vez.
-- Quem já usa a versão 1 roda municipios.sql e depois migracao_v2.sql.
-- =====================================================================

-- ---------- Municípios (IBGE): a base informa só UF e cidade ----------
create table if not exists public.municipios (
  codigo_ibge integer primary key,
  nome text not null,
  uf char(2) not null check (uf ~ '^[A-Z]{2}$'),
  latitude numeric(8,4) not null,
  longitude numeric(8,4) not null
);
create index if not exists municipios_uf_nome on public.municipios (uf, nome);

-- ---------- Perfis de acesso ----------
-- Usuários são criados só pelo administrador, pela função "usuarios" (Edge Function).
-- Login: nome.sobrenome + senha. Senha temporária obriga a criar uma nova no primeiro acesso.
create table if not exists public.perfis (
  user_id uuid primary key references auth.users (id) on delete cascade,
  usuario text not null unique check (usuario ~ '^[a-z]+(\.[a-z]+)?[0-9]*$'),
  email text not null unique,
  nome text not null check (length(trim(nome)) > 0),
  sobrenome text not null check (length(trim(sobrenome)) > 0),
  perfil text not null default 'usuario' check (perfil in ('administrador', 'usuario')),
  ativo boolean not null default true,
  troca_senha boolean not null default true,
  tentativas integer not null default 0 check (tentativas >= 0),
  bloqueado_em timestamptz,
  ultimo_acesso timestamptz,
  criado_em timestamptz not null default now()
);

-- Usuário liberado para gravar: ativo, sem bloqueio e já trocou a senha temporária.
create or replace function public.eh_usuario()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.perfis
                     where user_id = auth.uid() and ativo and bloqueado_em is null and not troca_senha); $$;

create or replace function public.eh_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.perfis
                     where user_id = auth.uid() and perfil = 'administrador'
                       and ativo and bloqueado_em is null and not troca_senha); $$;

-- ---------- Bases ----------
create table if not exists public.bases (
  id bigint generated always as identity primary key,
  apelido text not null unique check (apelido ~ '^[A-Z0-9]{2,10}$'),
  municipio_id integer not null references public.municipios (codigo_ibge),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ---------- CIPA da base (uma por base) ----------
create table if not exists public.cipas (
  id bigint generated always as identity primary key,
  base_id bigint not null unique references public.bases (id) on delete restrict,
  tipo text not null check (tipo in ('composta', 'designada')),
  eleitos integer not null default 0 check (eleitos >= 0),
  indicados integer not null default 0 check (indicados >= 0),
  designados integer not null default 0 check (designados >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- Composta: Eleitos + Indicados, sem Designados. Designada: só Designados.
  constraint cipas_composta_ou_designada check (
    (tipo = 'composta' and eleitos + indicados > 0 and designados = 0) or
    (tipo = 'designada' and designados >= 1 and eleitos = 0 and indicados = 0)
  )
);

-- ---------- Temas semanais ----------
create table if not exists public.temas (
  id bigint generated always as identity primary key,
  semana date not null unique,
  tema text not null check (length(trim(tema)) > 0),
  situacao text not null check (situacao in ('Realizado', 'Semana atual', 'Próximo')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists temas_uma_semana_atual on public.temas ((true)) where situacao = 'Semana atual';

-- ---------- Ações (uma linha por ação realizada) ----------
create table if not exists public.acoes (
  id bigint generated always as identity primary key,
  base_id bigint not null references public.bases (id) on delete restrict,
  semana date not null references public.temas (semana) on update cascade on delete restrict,
  data date not null,
  descricao text check (descricao is null or length(descricao) <= 300),
  criado_por uuid default auth.uid() references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists acoes_base_semana on public.acoes (base_id, semana);

-- ---------- Fotos anexadas às ações ----------
create table if not exists public.acao_fotos (
  id bigint generated always as identity primary key,
  acao_id bigint not null references public.acoes (id) on delete cascade,
  arquivo text not null unique,  -- caminho no bucket "fotos"
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists acao_fotos_acao on public.acao_fotos (acao_id);

-- ---------- Fórum Nacional ----------
create table if not exists public.forum (
  id bigint generated always as identity primary key,
  data date not null,
  pauta text not null check (length(trim(pauta)) > 0),
  formato text not null check (formato in ('Online', 'Presencial')),
  situacao text not null check (situacao in ('Realizada', 'Agendada', 'Em planejamento')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Bases presentes em cada reunião (escolhidas da lista de bases)
create table if not exists public.forum_bases (
  id bigint generated always as identity primary key,
  forum_id bigint not null references public.forum (id) on delete cascade,
  base_id bigint not null references public.bases (id) on delete restrict,
  atualizado_em timestamptz not null default now(),
  unique (forum_id, base_id)
);

-- Presença só pode ser registrada em reunião Realizada
create or replace function public.forum_presenca_valida()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if tg_table_name = 'forum_bases' then
    if not exists (select 1 from public.forum where id = new.forum_id and situacao = 'Realizada') then
      raise exception 'Bases presentes só podem ser registradas em reunião Realizada'
        using errcode = 'check_violation', constraint = 'forum_presenca_so_realizada';
    end if;
  elsif new.situacao <> 'Realizada' and exists (select 1 from public.forum_bases where forum_id = new.id) then
    raise exception 'Remova as bases presentes antes de mudar a situação da reunião'
      using errcode = 'check_violation', constraint = 'forum_presenca_so_realizada';
  end if;
  return new;
end $$;

drop trigger if exists forum_bases_valida on public.forum_bases;
create trigger forum_bases_valida before insert or update on public.forum_bases
  for each row execute function public.forum_presenca_valida();
drop trigger if exists forum_valida on public.forum;
create trigger forum_valida before update on public.forum
  for each row execute function public.forum_presenca_valida();

-- ---------- Histórico (quem alterou o quê e quando) ----------
create table if not exists public.historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  operacao text not null,
  registro_id bigint,
  usuario uuid default auth.uid(),
  quando timestamptz not null default now(),
  antes jsonb,
  depois jsonb
);

create or replace function public.registrar_historico()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then new.atualizado_em := now(); end if;
  insert into public.historico (tabela, operacao, registro_id, antes, depois)
  values (tg_table_name, tg_op,
          case when tg_op = 'DELETE' then old.id else new.id end,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bases', 'cipas', 'temas', 'acoes', 'acao_fotos', 'forum', 'forum_bases'] loop
    execute format('drop trigger if exists %I_historico on public.%I', t, t);
    execute format('create trigger %I_historico before insert or update or delete on public.%I
                    for each row execute function public.registrar_historico()', t, t);
  end loop;
end $$;

-- ---------- Visões no formato que o painel lê ----------
drop view if exists public.painel_bases, public.painel_temas, public.painel_acoes,
  public.painel_forum, public.painel_fotos, public.cadastro_bases;

-- Bases sem CIPA cadastrada não aparecem no painel.
create view public.painel_bases with (security_invoker = true) as
select b.apelido, m.nome as cidade, m.uf,
       c.designados as "Designadas", c.eleitos + c.indicados as "Compostas",
       c.eleitos as "Eleitas", c.indicados as "Indicadas",
       c.eleitos + c.indicados + c.designados as total,
       m.latitude::float8 as lat, m.longitude::float8 as lon
from public.bases b
join public.municipios m on m.codigo_ibge = b.municipio_id
join public.cipas c on c.base_id = b.id
where b.ativa order by b.apelido;

create view public.painel_temas with (security_invoker = true) as
select semana, tema, situacao from public.temas order by semana;

create view public.painel_acoes with (security_invoker = true) as
select a.semana, t.tema, b.apelido, count(distinct a.id)::int as acoes, count(f.id)::int as fotos
from public.acoes a
join public.bases b on b.id = a.base_id
join public.temas t on t.semana = a.semana
left join public.acao_fotos f on f.acao_id = a.id
where b.ativa
group by a.semana, t.tema, b.apelido
order by a.semana, b.apelido;

create view public.painel_forum with (security_invoker = true) as
select f.id, f.data, f.pauta, f.formato, f.situacao,
       case when f.situacao = 'Realizada' then count(fb.id)::int end as bases_presentes,
       string_agg(b.apelido, ', ' order by b.apelido) as bases
from public.forum f
left join public.forum_bases fb on fb.forum_id = f.id
left join public.bases b on b.id = fb.base_id
group by f.id order by f.data;

create view public.painel_fotos with (security_invoker = true) as
select f.id, b.apelido, t.tema, a.semana, 'alerta'::text as icone, f.arquivo, a.descricao
from public.acao_fotos f
join public.acoes a on a.id = f.acao_id
join public.bases b on b.id = a.base_id
join public.temas t on t.semana = a.semana
where b.ativa order by a.data desc, f.id desc;

-- Lista de bases para a tela de cadastro (com cidade, UF e situação da CIPA)
create view public.cadastro_bases with (security_invoker = true) as
select b.id, b.apelido, b.municipio_id, m.nome as cidade, m.uf, b.ativa,
       c.id as cipa_id, c.tipo, c.eleitos, c.indicados, c.designados
from public.bases b
join public.municipios m on m.codigo_ibge = b.municipio_id
left join public.cipas c on c.base_id = b.id
order by b.apelido;

-- ---------- Permissões (RLS) ----------
-- Leitura: o painel lê sem login (só números por base, sem dados pessoais).
-- Escrita: administrador cadastra tudo; usuário registra ações e fotos e altera só as próprias.
do $$
declare t text;
begin
  foreach t in array array['municipios', 'bases', 'cipas', 'temas', 'acoes', 'acao_fotos', 'forum', 'forum_bases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_leitura on public.%I', t, t);
    execute format('create policy %I_leitura on public.%I for select to anon, authenticated using (true)', t, t);
    execute format('drop policy if exists %I_escrita on public.%I', t, t);
  end loop;
  foreach t in array array['bases', 'cipas', 'temas', 'forum', 'forum_bases'] loop
    execute format('create policy %I_escrita on public.%I for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t, t);
  end loop;
end $$;

drop policy if exists acoes_inclusao on public.acoes;
create policy acoes_inclusao on public.acoes for insert to authenticated
  with check (public.eh_admin() or (public.eh_usuario() and criado_por = auth.uid()));
drop policy if exists acoes_alteracao on public.acoes;
create policy acoes_alteracao on public.acoes for update to authenticated
  using (public.eh_admin() or (public.eh_usuario() and criado_por = auth.uid()))
  with check (public.eh_admin() or (public.eh_usuario() and criado_por = auth.uid()));
drop policy if exists acoes_exclusao on public.acoes;
create policy acoes_exclusao on public.acoes for delete to authenticated
  using (public.eh_admin() or (public.eh_usuario() and criado_por = auth.uid()));

create or replace function public.pode_editar_acao(p_acao bigint)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.eh_admin() or (public.eh_usuario() and exists (
         select 1 from public.acoes where id = p_acao and criado_por = auth.uid())); $$;

drop policy if exists acao_fotos_inclusao on public.acao_fotos;
create policy acao_fotos_inclusao on public.acao_fotos for insert to authenticated
  with check (public.pode_editar_acao(acao_id));
drop policy if exists acao_fotos_exclusao on public.acao_fotos;
create policy acao_fotos_exclusao on public.acao_fotos for delete to authenticated
  using (public.pode_editar_acao(acao_id));

alter table public.perfis enable row level security;
drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis for select to authenticated
  using (user_id = auth.uid() or public.eh_admin());

alter table public.historico enable row level security;
drop policy if exists historico_admin on public.historico;
create policy historico_admin on public.historico for select to authenticated using (public.eh_admin());

-- Permissões de acesso às tabelas (projetos novos do Supabase não liberam automaticamente).
-- Quem pode ver ou alterar cada linha continua sendo decidido pelas políticas (RLS) acima.
grant usage on schema public to anon, authenticated;
grant select on public.municipios, public.bases, public.cipas, public.temas, public.acoes,
  public.acao_fotos, public.forum, public.forum_bases to anon, authenticated;
grant insert, update, delete on public.bases, public.cipas, public.temas, public.acoes,
  public.forum, public.forum_bases to authenticated;
grant insert, delete on public.acao_fotos to authenticated;
grant select on public.perfis, public.historico to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.eh_admin(), public.eh_usuario(), public.pode_editar_acao(bigint) to anon, authenticated;
grant select on public.painel_bases, public.painel_temas, public.painel_acoes, public.painel_forum,
  public.painel_fotos to anon, authenticated;
grant select on public.cadastro_bases to authenticated;
-- A função "usuarios" (Edge Function) usa a chave secreta (papel service_role)
grant usage on schema public to service_role;
grant select, insert, update, delete on public.perfis to service_role;
grant select, insert on public.historico to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------- Armazenamento das fotos ----------
-- Bucket público para leitura; envio limitado a 5 MB e a JPG, PNG e WEBP.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists fotos_envio_admin on storage.objects;
drop policy if exists fotos_exclusao_admin on storage.objects;
drop policy if exists fotos_envio on storage.objects;
create policy fotos_envio on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.eh_usuario());
drop policy if exists fotos_exclusao on storage.objects;
create policy fotos_exclusao on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (public.eh_admin() or (public.eh_usuario() and owner_id = auth.uid()::text)));

-- ---------- Primeiro administrador ----------
-- 1) Supabase > Authentication > Users > Add user (seu e-mail e uma senha), marcando "Auto Confirm User".
-- 2) Rode, trocando nome, sobrenome, usuário e e-mail:
-- insert into public.perfis (user_id, usuario, email, nome, sobrenome, perfil, troca_senha)
-- select id, 'nome.sobrenome', email, 'Nome', 'Sobrenome', 'administrador', false
-- from auth.users where email = 'email@exemplo.com';
-- Os demais usuários são criados pela tela de cadastro, aba Usuários.

-- ===================== dados convertidos =====================
insert into public.cipas (base_id, tipo, eleitos, indicados, designados)
select id, case when eleitos + indicados > 0 then 'composta' else 'designada' end,
       eleitos, indicados, designados
from _cipa_v1;

-- Usuário de cada administrador: primeiro e último nome, sem acentos (ex.: joao.sena)
insert into public.perfis (user_id, usuario, email, nome, sobrenome, perfil, troca_senha)
select user_id,
       regexp_replace(translate(lower(split_part(trim(nome), ' ', 1)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z]', '', 'g')
       || coalesce('.' || nullif(regexp_replace(translate(lower(regexp_replace(trim(nome), '^.* ', '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z]', '', 'g'),
                                 regexp_replace(translate(lower(split_part(trim(nome), ' ', 1)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z]', '', 'g')), ''),
       email,
       split_part(trim(nome), ' ', 1),
       coalesce(nullif(regexp_replace(trim(nome), '^\S+\s*', ''), ''), '-'),
       'administrador', false
from _admins_v1
on conflict (user_id) do nothing;

commit;

-- Confira o usuário de login criado para cada administrador:
-- select usuario, nome, sobrenome, email, perfil from public.perfis;

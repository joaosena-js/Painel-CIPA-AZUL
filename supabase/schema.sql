-- =====================================================================
-- Painel CIPA Azul: banco de dados no Supabase
-- Como usar: Supabase > SQL Editor > New query > colar este arquivo > Run.
-- Pode ser executado mais de uma vez (cria só o que não existe).
-- =====================================================================

-- ---------- Administradores (quem pode cadastrar) ----------
create table if not exists public.administradores (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nome text not null,
  criado_em timestamptz not null default now()
);

create or replace function public.eh_admin()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.administradores where user_id = auth.uid()); $$;

-- ---------- Bases ----------
create table if not exists public.bases (
  id bigint generated always as identity primary key,
  apelido text not null unique check (apelido ~ '^[A-Z0-9]{2,10}$'),
  cidade text not null check (length(trim(cidade)) > 0),
  uf char(2) not null check (uf ~ '^[A-Z]{2}$'),
  eleitos integer not null default 0 check (eleitos >= 0),
  indicados integer not null default 0 check (indicados >= 0),
  designados integer not null default 0 check (designados >= 0),
  latitude numeric(8,4) not null check (latitude between -34 and 6),
  longitude numeric(8,4) not null check (longitude between -74 and -28),
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- Regra: base com Compostos (Eleitos + Indicados) tem Designados = 0;
  -- base sem Compostos precisa ter Designados.
  constraint bases_composto_ou_designado check (
    (eleitos + indicados > 0 and designados = 0) or
    (eleitos + indicados = 0 and designados >= 1)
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

-- ---------- Ações (uma linha por base e semana) ----------
create table if not exists public.acoes (
  id bigint generated always as identity primary key,
  base_id bigint not null references public.bases (id) on delete restrict,
  semana date not null references public.temas (semana) on update cascade on delete restrict,
  quantidade integer not null check (quantidade >= 0),
  fotos integer not null default 0 check (fotos >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (base_id, semana)
);

-- ---------- Fórum Nacional ----------
create table if not exists public.forum (
  id bigint generated always as identity primary key,
  data date not null,
  pauta text not null check (length(trim(pauta)) > 0),
  formato text not null check (formato in ('Online', 'Presencial')),
  situacao text not null check (situacao in ('Realizada', 'Agendada', 'Em planejamento')),
  bases_presentes integer check (bases_presentes >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint forum_presenca_so_realizada check (situacao = 'Realizada' or bases_presentes is null)
);

-- ---------- Fotos (destaques da galeria) ----------
create table if not exists public.fotos (
  id bigint generated always as identity primary key,
  base_id bigint not null references public.bases (id) on delete restrict,
  semana date not null references public.temas (semana) on update cascade on delete restrict,
  arquivo text,  -- caminho no bucket "fotos"; vazio usa a ilustração
  icone text not null default 'alerta' check (icone in ('epi', 'fod', 'bagagem', 'ruido', 'rampa', 'alerta')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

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
          coalesce((case when tg_op = 'DELETE' then old.id else new.id end), null),
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bases', 'temas', 'acoes', 'forum', 'fotos'] loop
    execute format('drop trigger if exists %I_historico on public.%I', t, t);
    execute format('create trigger %I_historico before insert or update or delete on public.%I
                    for each row execute function public.registrar_historico()', t, t);
  end loop;
end $$;

-- ---------- Visões no formato que o painel lê ----------
create or replace view public.painel_bases with (security_invoker = true) as
select apelido, cidade, uf,
       designados as "Designadas", eleitos + indicados as "Compostas",
       eleitos as "Eleitas", indicados as "Indicadas",
       eleitos + indicados + designados as total,
       latitude::float8 as lat, longitude::float8 as lon
from public.bases where ativa order by apelido;

create or replace view public.painel_temas with (security_invoker = true) as
select semana, tema, situacao from public.temas order by semana;

create or replace view public.painel_acoes with (security_invoker = true) as
select a.semana, t.tema, b.apelido, a.quantidade as acoes, a.fotos
from public.acoes a join public.bases b on b.id = a.base_id join public.temas t on t.semana = a.semana
where b.ativa order by a.semana, b.apelido;

create or replace view public.painel_forum with (security_invoker = true) as
select id, data, pauta, formato, situacao, bases_presentes from public.forum order by data;

create or replace view public.painel_fotos with (security_invoker = true) as
select f.id, b.apelido, t.tema, f.semana, f.icone, f.arquivo
from public.fotos f join public.bases b on b.id = f.base_id join public.temas t on t.semana = f.semana
where b.ativa order by f.semana desc, f.id desc;

-- ---------- Permissões (RLS) ----------
-- Leitura: o painel lê sem login (só números por base, sem dados pessoais).
--   Para exigir login também na leitura, troque "to anon, authenticated" por "to authenticated".
-- Escrita: somente usuários cadastrados em public.administradores.
do $$
declare t text;
begin
  foreach t in array array['bases', 'temas', 'acoes', 'forum', 'fotos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_leitura on public.%I', t, t);
    execute format('create policy %I_leitura on public.%I for select to anon, authenticated using (true)', t, t);
    execute format('drop policy if exists %I_escrita on public.%I', t, t);
    execute format('create policy %I_escrita on public.%I for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t, t);
  end loop;
end $$;

alter table public.administradores enable row level security;
drop policy if exists administradores_proprio on public.administradores;
create policy administradores_proprio on public.administradores for select to authenticated using (user_id = auth.uid());

alter table public.historico enable row level security;
drop policy if exists historico_admin on public.historico;
create policy historico_admin on public.historico for select to authenticated using (public.eh_admin());

grant select on public.painel_bases, public.painel_temas, public.painel_acoes, public.painel_forum, public.painel_fotos to anon, authenticated;

-- ---------- Armazenamento das fotos ----------
-- Bucket público para leitura; envio limitado a 5 MB e a JPG, PNG e WEBP.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists fotos_envio_admin on storage.objects;
create policy fotos_envio_admin on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.eh_admin());
drop policy if exists fotos_exclusao_admin on storage.objects;
create policy fotos_exclusao_admin on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.eh_admin());

-- ---------- Primeiro administrador ----------
-- 1) Supabase > Authentication > Users > Add user (e-mail e senha).
-- 2) Rode, trocando o e-mail:
-- insert into public.administradores (user_id, nome)
-- select id, 'Nome do administrador' from auth.users where email = 'email@exemplo.com';

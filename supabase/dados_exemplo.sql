-- Dados de exemplo (fictícios) para testar o painel. Rode depois de municipios.sql e schema.sql.
-- Não inclui fotos (elas são anexadas pela tela de cadastro, na aba Ações).
-- Para apagar: delete from forum_bases; delete from forum; delete from acoes; delete from temas;
--              delete from cipas; delete from bases;

insert into public.bases (apelido, municipio_id)
select v.apelido, m.codigo_ibge from (values
  ('VCP', 'Campinas', 'SP'), ('CNF', 'Confins', 'MG'), ('REC', 'Recife', 'PE'),
  ('GRU', 'Guarulhos', 'SP'), ('BEL', 'Belém', 'PA'), ('POA', 'Porto Alegre', 'RS'),
  ('SDU', 'Rio de Janeiro', 'RJ'), ('CWB', 'Curitiba', 'PR'), ('MAO', 'Manaus', 'AM'),
  ('CGH', 'São Paulo', 'SP'), ('BSB', 'Brasília', 'DF'), ('SSA', 'Salvador', 'BA'),
  ('FOR', 'Fortaleza', 'CE'), ('GIG', 'Rio de Janeiro', 'RJ')
) as v(apelido, cidade, uf) join public.municipios m on m.nome = v.cidade and m.uf = v.uf
on conflict (apelido) do nothing;

insert into public.cipas (base_id, tipo, eleitos, indicados, designados)
select b.id, 'composta', 10, 10, 0 from public.bases b
where b.apelido in ('VCP', 'CNF', 'REC', 'GRU', 'BEL', 'POA', 'SDU', 'CWB', 'MAO', 'CGH')
on conflict (base_id) do nothing;
insert into public.cipas (base_id, tipo, designados)
select b.id, 'designada', 1 from public.bases b where b.apelido in ('BSB', 'SSA', 'FOR', 'GIG')
on conflict (base_id) do nothing;

insert into public.temas (semana, tema, situacao) values
  ('2026-09-21', 'Uso correto de EPIs no pátio', 'Realizado'),
  ('2026-09-28', 'Prevenção de FOD na pista e no pátio', 'Realizado'),
  ('2026-10-05', 'Ergonomia no manuseio de bagagens', 'Realizado'),
  ('2026-10-12', 'Proteção auditiva e ruído de aeronaves', 'Realizado'),
  ('2026-10-19', 'Movimentação segura de equipamentos de rampa', 'Realizado'),
  ('2026-10-26', 'Comunicação de quase acidentes', 'Realizado'),
  ('2026-11-02', 'Prevenção de incêndios e uso de extintores', 'Semana atual'),
  ('2026-11-09', 'Calor, hidratação e exposição ao sol', 'Próximo'),
  ('2026-11-16', 'Fadiga e saúde mental em escalas de turno', 'Próximo'),
  ('2026-11-23', 'Prevenção de quedas em escadas e plataformas', 'Próximo'),
  ('2026-11-30', 'Direção defensiva no lado ar', 'Próximo'),
  ('2026-12-07', 'Primeiros socorros e acionamento de emergência', 'Próximo')
on conflict (semana) do nothing;

-- Uma linha por ação: a quantidade abaixo vira N ações na semana
insert into public.acoes (base_id, semana, data, descricao)
select b.id, v.semana::date, v.semana::date + (n % 5), 'Diálogo de segurança ' || n
from (values
  ('VCP', '2026-09-21', 4, 20),
  ('CNF', '2026-09-21', 2, 6),
  ('REC', '2026-09-21', 4, 12),
  ('GRU', '2026-09-21', 3, 9),
  ('BEL', '2026-09-21', 1, 5),
  ('MAO', '2026-09-21', 1, 2),
  ('CGH', '2026-09-21', 2, 6),
  ('FOR', '2026-09-21', 2, 6),
  ('VCP', '2026-09-28', 1, 5),
  ('CNF', '2026-09-28', 4, 8),
  ('REC', '2026-09-28', 3, 9),
  ('GRU', '2026-09-28', 1, 2),
  ('BEL', '2026-09-28', 1, 5),
  ('POA', '2026-09-28', 3, 15),
  ('SDU', '2026-09-28', 1, 2),
  ('CWB', '2026-09-28', 1, 5),
  ('MAO', '2026-09-28', 4, 20),
  ('CGH', '2026-09-28', 2, 8),
  ('BSB', '2026-09-28', 3, 12),
  ('SSA', '2026-09-28', 4, 8),
  ('FOR', '2026-09-28', 1, 2),
  ('GIG', '2026-09-28', 4, 12),
  ('VCP', '2026-10-05', 2, 10),
  ('CNF', '2026-10-05', 2, 10),
  ('REC', '2026-10-05', 1, 5),
  ('GRU', '2026-10-05', 2, 4),
  ('BEL', '2026-10-05', 3, 6),
  ('POA', '2026-10-05', 4, 8),
  ('SDU', '2026-10-05', 2, 6),
  ('CWB', '2026-10-05', 1, 4),
  ('CGH', '2026-10-05', 1, 2),
  ('BSB', '2026-10-05', 2, 4),
  ('CNF', '2026-10-12', 2, 10),
  ('REC', '2026-10-12', 2, 8),
  ('POA', '2026-10-12', 2, 6),
  ('MAO', '2026-10-12', 4, 20),
  ('BSB', '2026-10-12', 1, 2),
  ('SSA', '2026-10-12', 3, 9),
  ('VCP', '2026-10-19', 4, 16),
  ('CNF', '2026-10-19', 1, 3),
  ('REC', '2026-10-19', 1, 4),
  ('GRU', '2026-10-19', 2, 4),
  ('BEL', '2026-10-19', 4, 20),
  ('POA', '2026-10-19', 1, 3),
  ('SDU', '2026-10-19', 2, 4),
  ('CWB', '2026-10-19', 4, 16),
  ('SSA', '2026-10-19', 1, 2),
  ('VCP', '2026-10-26', 1, 2),
  ('CNF', '2026-10-26', 1, 5),
  ('REC', '2026-10-26', 3, 12),
  ('GRU', '2026-10-26', 1, 2),
  ('BEL', '2026-10-26', 3, 6),
  ('BSB', '2026-10-26', 4, 8)
) as v(apelido, semana, qtd, fotos)
join public.bases b on b.apelido = v.apelido
cross join lateral generate_series(1, v.qtd) n
where not exists (select 1 from public.acoes);

insert into public.forum (data, pauta, formato, situacao)
select * from (values
  ('2026-08-12'::date, 'Abertura do Fórum e apresentação das bases', 'Online', 'Realizada'),
  ('2026-09-16'::date, 'Indicadores de acidentes e quase acidentes', 'Online', 'Realizada'),
  ('2026-10-14'::date, 'Resultados dos diálogos semanais do trimestre', 'Online', 'Realizada'),
  ('2026-11-18'::date, 'Planejamento da SIPAT e campanhas de fim de ano', 'Online', 'Agendada'),
  ('2026-12-09'::date, 'Encerramento do ciclo e reconhecimento das bases', 'Presencial', 'Agendada'),
  ('2027-02-10'::date, 'Calendário do próximo ciclo', 'Online', 'Em planejamento')
) v where not exists (select 1 from public.forum);

-- Bases presentes nas reuniões realizadas (todas, menos uma na segunda reunião)
insert into public.forum_bases (forum_id, base_id)
select f.id, b.id from public.forum f cross join public.bases b
where f.situacao = 'Realizada' and not (f.data = '2026-09-16' and b.apelido = 'GIG')
on conflict (forum_id, base_id) do nothing;

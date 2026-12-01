-- Dados de exemplo (fictícios) para testar o painel. Rode depois do schema.sql.
-- Para apagar: delete from fotos; delete from acoes; delete from forum; delete from temas; delete from bases;

insert into public.bases (apelido, cidade, uf, eleitos, indicados, designados, latitude, longitude) values
  ('VCP', 'Campinas', 'SP', 10, 10, 0, -23.007, -47.134),
  ('CNF', 'Confins', 'MG', 10, 10, 0, -19.624, -43.972),
  ('REC', 'Recife', 'PE', 10, 10, 0, -8.126, -34.923),
  ('GRU', 'Guarulhos', 'SP', 10, 10, 0, -23.435, -46.473),
  ('BEL', 'Belém', 'PA', 10, 10, 0, -1.379, -48.476),
  ('POA', 'Porto Alegre', 'RS', 10, 10, 0, -29.994, -51.171),
  ('SDU', 'Rio de Janeiro', 'RJ', 10, 10, 0, -22.91, -43.163),
  ('CWB', 'Curitiba', 'PR', 10, 10, 0, -25.528, -49.176),
  ('MAO', 'Manaus', 'AM', 10, 10, 0, -3.038, -60.05),
  ('CGH', 'Congonhas', 'SP', 10, 10, 0, -23.626, -46.656),
  ('BSB', 'Brasília', 'DF', 0, 0, 1, -15.869, -47.921),
  ('SSA', 'Salvador', 'BA', 0, 0, 1, -12.909, -38.322),
  ('FOR', 'Fortaleza', 'CE', 0, 0, 1, -3.776, -38.533),
  ('GIG', 'Galeão', 'RJ', 0, 0, 1, -22.809, -43.244)
on conflict (apelido) do nothing;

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

insert into public.acoes (base_id, semana, quantidade, fotos)
select b.id, v.semana::date, v.qtd, v.fotos from (values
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
) as v(apelido, semana, qtd, fotos) join public.bases b on b.apelido = v.apelido
on conflict (base_id, semana) do nothing;

insert into public.forum (data, pauta, formato, situacao, bases_presentes)
select * from (values
  ('2026-08-12'::date, 'Abertura do Fórum e apresentação das bases', 'Online', 'Realizada', '14'::int),
  ('2026-09-16'::date, 'Indicadores de acidentes e quase acidentes', 'Online', 'Realizada', '13'::int),
  ('2026-10-14'::date, 'Resultados dos diálogos semanais do trimestre', 'Online', 'Realizada', '14'::int),
  ('2026-11-18'::date, 'Planejamento da SIPAT e campanhas de fim de ano', 'Online', 'Agendada', null::int),
  ('2026-12-09'::date, 'Encerramento do ciclo e reconhecimento das bases', 'Presencial', 'Agendada', null::int),
  ('2027-02-10'::date, 'Calendário do próximo ciclo', 'Online', 'Em planejamento', null::int)
) v where not exists (select 1 from public.forum);

insert into public.fotos (base_id, semana, icone)
select b.id, v.semana::date, v.icone from (values
  ('VCP', '2026-09-21', 'epi'),
  ('MAO', '2026-09-28', 'fod'),
  ('VCP', '2026-10-05', 'bagagem'),
  ('MAO', '2026-10-12', 'ruido'),
  ('BEL', '2026-10-19', 'rampa'),
  ('REC', '2026-10-26', 'alerta'),
  ('FOR', '2026-09-21', 'epi'),
  ('GIG', '2026-09-28', 'fod'),
  ('SSA', '2026-10-12', 'ruido'),
  ('BSB', '2026-10-26', 'alerta')
) as v(apelido, semana, icone) join public.bases b on b.apelido = v.apelido
where not exists (select 1 from public.fotos);

-- ===== 225_funcao_do_dia_registrado.sql =====
-- Gente e Gestão › Previsão de escala: "Função hoje" também para o
-- registrado.
--
-- O diarista já tinha a função do dia (previsoes_escala.papel_no_dia,
-- migração 215). O registrado tem o dia na Jornada (escala_jornada), que
-- não guardava função. Esta coluna guarda só a função daquela noite: o
-- cargo do cadastro (pessoas.papel) não muda.
--
-- Vazio = trabalha no cargo do cadastro.
--
-- Só acrescenta. Pode rodar duas vezes. Rodar ANTES de subir o
-- PrevisaoEscala.jsx novo.

alter table public.escala_jornada add column if not exists papel_no_dia text;

comment on column public.escala_jornada.papel_no_dia is
  'Função só nesta noite (garcom, caixa, bar, chapa, espeteiro, cozinha, limpeza, gerente). Vazio = cargo do cadastro.';

-- Faz o PostgREST enxergar a coluna nova na hora.
notify pgrst, 'reload schema';

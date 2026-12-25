-- 239 · A fila termina o que venceu dentro do horário
--
-- Defeito achado em 24/12/2026, antes do primeiro disparo: a fila
-- (crm_campanha_fila) só solta mensagem enquanto o relógio está dentro do
-- horário da campanha. O robô roda de minuto em minuto, então as 2 ou 3
-- últimas mensagens (as que vencem no último minuto) eram pegas já depois do
-- fim do horário, ficavam "pendentes" e saíam no dia seguinte. Numa promoção
-- de um dia só ("Hoje tem Promo Sexta"), chegariam no dia errado.
--
-- Correção: a fila ganha 10 minutos de tolerância depois do fim do horário,
-- só para terminar o que já venceu. O começo do horário não muda.
--
-- Troca só a condição do horário dentro da função; o resto fica como está.
-- Se o trecho não for achado exatamente uma vez, dá erro e não muda nada.

do $$
declare
  d   text := pg_get_functiondef('public.crm_campanha_fila()'::regprocedure);
  pat text := 'and\s+v_hora\s+between\s+c\.hora_inicio\s+and\s+c\.hora_fim';
  n   int;
begin
  select count(*) into n from regexp_matches(d, pat, 'g');
  if n <> 1 then
    raise exception 'Trecho do horário não encontrado uma única vez (achei %). Nada foi mudado.', n;
  end if;
  execute regexp_replace(d, pat,
    'and v_hora >= c.hora_inicio and v_hora - c.hora_fim <= interval ''10 minutes''');
end $$;

-- Para desfazer:
--   do $$
--   declare d text := pg_get_functiondef('public.crm_campanha_fila()'::regprocedure);
--   begin
--     execute replace(d,
--       'and v_hora >= c.hora_inicio and v_hora - c.hora_fim <= interval ''10 minutes''',
--       'and v_hora between c.hora_inicio and c.hora_fim');
--   end $$;

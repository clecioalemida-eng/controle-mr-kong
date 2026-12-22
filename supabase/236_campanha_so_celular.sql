-- 236_campanha_so_celular.sql
--
-- Complemento da 235 (campanha para a base).
--
-- 1) Campanha só entra para quem tem CELULAR no cadastro. Telefone fixo e
--    número quebrado não recebem WhatsApp: viravam envio com falha e gastavam
--    a cota do dia. Em 22/12/2026 eram 8 cadastros (7 fixos e 1 fora do
--    padrão). Vale: 55 + DDD + celular com 9 dígitos, ou o celular antigo de
--    8 dígitos começando com 6 a 9 (o crm-campanhas acrescenta o 9 sozinho).
--
-- 2) Mensagem de "ninguém para receber" do agendamento deixa de falar em
--    "aceitou receber", que não é mais a regra.
--
-- Mesmo jeito da 235: pega a função que está no ar e troca só o trecho.
-- Rodar duas vezes não estraga.
--
-- Aplicada no Supabase em 22/12/2026.

do $mig$
declare
  v_def   text;
  v_onde  text := 'where coalesce(c.favorito, '''') !~* ''funcion''';
  v_regra text := 'c.telefone ~ ''^55[0-9]{2}(9[0-9]{8}|[6-9][0-9]{7})$''';
  v_velha text := 'nenhum cliente desse público aceitou receber mensagens (ou todos já receberam campanha nesta semana)';
  v_nova  text := 'todos desse público já receberam campanha nesta semana ou pediram para sair';
begin
  -- 1) só celular
  v_def := pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure);
  if position(v_regra in v_def) > 0 then
    raise notice 'crm_campanha_base: filtro de celular já estava lá.';
  elsif position(v_onde in v_def) > 0 then
    execute replace(v_def, v_onde, v_onde || chr(10) || '    and ' || v_regra);
  else
    raise exception 'crm_campanha_base: ponto de encaixe não encontrado. Nada foi alterado.';
  end if;

  -- 2) texto do agendamento (se não achar, segue sem mexer)
  v_def := pg_get_functiondef('public.crm_campanha_agendar(uuid)'::regprocedure);
  if position(v_velha in v_def) > 0 then
    execute replace(v_def, v_velha, v_nova);
  end if;
end;
$mig$;

-- Conferência: so_celular tem que vir true; fora_do_publico = fixos e quebrados.
select
  count(*)                                                    as total_na_base,
  count(*) filter (where aceita and not recente)              as elegiveis_agora,
  (select count(*) from public.clientes
     where telefone is null or telefone !~ '^55[0-9]{2}(9[0-9]{8}|[6-9][0-9]{7})$') as fora_do_publico,
  position('(9[0-9]{8}|[6-9][0-9]{7})'
    in pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure)) > 0 as so_celular,
  position('pediram para sair'
    in pg_get_functiondef('public.crm_campanha_agendar(uuid)'::regprocedure)) > 0   as texto_novo
from public.crm_campanha_base('{}'::text[], '{}'::jsonb);

-- ---------------------------------------------------------------------------
-- PARA DESFAZER o filtro de celular: tirar os "--" e rodar só este bloco.
-- ---------------------------------------------------------------------------
-- do $mig$
-- declare
--   v_def   text;
--   v_regra text := chr(10) || '    and c.telefone ~ ''^55[0-9]{2}(9[0-9]{8}|[6-9][0-9]{7})$''';
-- begin
--   v_def := pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure);
--   if position(v_regra in v_def) = 0 then
--     raise exception 'crm_campanha_base: filtro de celular não encontrado. Nada foi alterado.';
--   end if;
--   execute replace(v_def, v_regra, '');
-- end;
-- $mig$;

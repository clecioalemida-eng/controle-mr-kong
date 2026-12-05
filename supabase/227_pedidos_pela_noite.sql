-- 227_pedidos_pela_noite.sql — Mr Kong
--
-- Cada pedido guardado vale pela NOITE em que entrou, não pela data do
-- relógio.
--
-- O problema, medido na sexta 04/12/2026: o CardápioWeb teve 84 pedidos na
-- noite, e a cópia (pedidos_cache) tinha 58 com "dia = 04/12" — 10 deles da
-- madrugada de QUINTA (00h e 01h de 04/12) e nenhum da madrugada de sexta
-- (00h às 04h de 05/12). Os itens do Comercial, a baixa por venda e o CMV
-- leem pedidos_cache pelo campo `dia`, então saíam errados.
--
-- A causa: o robô (Edge Function sincronizar-vendas-diarias) baixava o dia
-- de calendário, 00h às 23h59, às 04h da manhã, e gravava a data do relógio.
-- A função nova (no repositório, supabase/functions/sincronizar-vendas-diarias)
-- baixa a noite inteira, 05h às 04h59 do dia seguinte, e grava a noite.
--
-- Esta migração:
--   1. recalcula o `dia` de todo pedido guardado: (hora de SP − 5h)::date,
--      a mesma regra de crm_dia_operacional;
--   2. desmarca a última noite "sincronizada" que ficou sem a madrugada
--      (a noite D só estava completa se o dia de calendário D+1 também
--      tinha sido baixado), para o robô buscar de novo;
--   3. muda o horário do robô de 04:00 para 05:30 (08:30 UTC), depois de a
--      noite fechar, e o da atualização da base do CRM, que lê os pedidos,
--      para 05:45 (08:45 UTC). A baixa por venda (06:00) continua depois.
--
-- Rode DEPOIS de publicar a função nova. Pode rodar de novo sem efeito.
-- Onde rodar: Supabase → SQL Editor.

do $trava$
begin
  if to_regclass('public.pratos') is null then
    raise exception 'PROJETO ERRADO: isto é do Mr Kong.';
  end if;
end $trava$;

-- 1. a noite de cada pedido ---------------------------------------------------
do $noite$
declare v int;
begin
  update public.pedidos_cache
     set dia = ((criado_em at time zone 'America/Sao_Paulo') - interval '5 hours')::date
   where criado_em is not null
     and dia is distinct from ((criado_em at time zone 'America/Sao_Paulo') - interval '5 hours')::date;
  get diagnostics v = row_count;
  raise notice 'pedidos que mudaram de noite: %', v;
end $noite$;

-- 2. noites que ficaram sem a madrugada voltam para a fila do robô -------------
-- Antes, dias_sincronizados guardava dias de CALENDÁRIO. A noite D estava
-- completa só se D+1 também tinha sido baixado; a última da sequência não.
-- Só mexe nos últimos 60 dias (as noites antigas já foram usadas; buscar de
-- novo custaria consultas ao CardápioWeb à toa).
delete from public.dias_sincronizados d
 where d.dia >= current_date - 60
   and not exists (select 1 from public.dias_sincronizados x where x.dia = d.dia + 1);

-- 3. o horário do robô --------------------------------------------------------
do $cron$
declare j bigint;
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron não está ativo: ajuste o horário à mão.';
    return;
  end if;
  select jobid into j from cron.job where jobname = 'sincronizar-vendas-diarias';
  if j is not null then perform cron.alter_job(j, schedule := '30 8 * * *'); end if;
  select jobid into j from cron.job where jobname = 'crm-atualizar-base';
  if j is not null then perform cron.alter_job(j, schedule := '45 8 * * *'); end if;
end $cron$;

-- Confere: os pedidos da noite de 04/12, hora por hora (deve ir de 17h de
-- 04/12 até a madrugada de 05/12 — a madrugada só aparece depois que a
-- função nova buscar a noite de novo), e os horários dos robôs.
select 'noite 04/12 · ' || to_char(criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24":00"') as o_que,
       count(*) filter (where status = 'closed')::text as valor
  from public.pedidos_cache
 where dia = '2026-12-04'
 group by 1
union all
select 'robô ' || jobname, schedule
  from cron.job
 where jobname in ('sincronizar-vendas-diarias', 'crm-atualizar-base', 'baixa-por-venda')
 order by 1;

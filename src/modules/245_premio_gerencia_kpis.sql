-- =====================================================================
-- 245_premio_gerencia_kpis.sql
-- Prêmio da gerência por KPI, modelo novo (combinado em 17/12/2026):
--   * Luísa (Gerente) e Lidiane (Subgerente), cada uma com nota de 0 a
--     100 no mês, podendo chegar a 130 com as supermetas.
--   * A conta continua no PainelGerente.jsx; esta migração só traz os
--     números que faltavam e os campos que o administrador lança.
--
-- O que muda:
--   1. gerente_premio_mes ganha os lançamentos novos: CMV real e CMV da
--      ficha técnica, noites sem recibo assinado e advertência da
--      subgerente.
--   2. painel_gerente passa a devolver também:
--        - tempo.media_min: média do aceito ao pronto (minutos)
--        - entrega: média do pedido criado ao fechado, só delivery
--        - meu_cargo / eh_admin: para a tela mostrar só o cartão de quem
--          está vendo
--   Tudo o que já existia continua igual (nada some do retorno).
-- =====================================================================

alter table public.gerente_premio_mes
  add column if not exists cmv_real            numeric,
  add column if not exists cmv_ficha           numeric,
  add column if not exists noites_sem_recibo   integer not null default 0,
  add column if not exists falta_advertencia_sub boolean not null default false;

comment on column public.gerente_premio_mes.cmv_real is
  'CMV real do mês em % do faturamento: estoque inicial + compras - contagem final.';
comment on column public.gerente_premio_mes.cmv_ficha is
  'CMV pela ficha técnica do mês em % do faturamento: o que as vendas deveriam ter gastado.';
comment on column public.gerente_premio_mes.noites_sem_recibo is
  'Noites do mês em que a equipe não assinou o recibo de entrada e saída (KPI da subgerente).';
comment on column public.gerente_premio_mes.falta_advertencia_sub is
  'Falta injustificada ou advertência da subgerente no mês: zera o prêmio dela.';

create or replace function public.painel_gerente(p_mes date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_ini          date := date_trunc('month', p_mes)::date;
  v_fim_mes      date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_noite_atual  date := ((now() at time zone 'America/Sao_Paulo') - interval '5 hours')::date;
  v_fim          date;
  v_inicio_plano date;
  v_fase         text;
  v_meses        integer;
  v_percentual   numeric;
  v_config       jsonb;
  resultado      jsonb;
begin
  if not (public.is_admin() or public.pode_ver('gerente')) then
    raise exception 'Sem permissão para o Painel da gerente.';
  end if;

  -- O robô grava a noite às 05:30 do dia seguinte: a noite de hoje ainda
  -- não está no cache.
  v_fim := least(v_fim_mes, v_noite_atual - 1);

  select to_jsonb(g) - 'atualizado_por' into v_config
    from public.gerente_premio_mes g where g.mes = v_ini;

  -- Fase da transição: a que o Clécio marcou; se não marcou, conta os
  -- meses desde o primeiro mês do plano.
  select min(mes) into v_inicio_plano from public.gerente_premio_mes;
  v_fase := v_config->>'fase';
  if v_fase is null then
    if v_inicio_plano is null or v_ini < v_inicio_plano then
      v_fase := 'antes';
    else
      v_meses := (extract(year from v_ini) * 12 + extract(month from v_ini))
               - (extract(year from v_inicio_plano) * 12 + extract(month from v_inicio_plano));
      v_fase := case v_meses when 0 then 'mes1' when 1 then 'mes2' when 2 then 'mes3' else 'completo' end;
    end if;
  end if;

  -- Percentual do modelo antigo, da Matriz de cargos.
  select m.percentual_faturamento into v_percentual
    from public.matriz_cargos m where m.papel = 'gerente' limit 1;

  with pedidos as (
    select c.status,
           coalesce(c.total, (c.payload->>'total')::numeric, 0) as valor,
           (coalesce((c.payload->>'created_at')::timestamptz, c.criado_em) at time zone 'America/Sao_Paulo') as hora_local,
           ((coalesce((c.payload->>'created_at')::timestamptz, c.criado_em) at time zone 'America/Sao_Paulo')
              - interval '5 hours')::date as noite,
           nullif(trim(coalesce(c.payload->>'cancellation_reason', '')), '') as motivo
      from public.pedidos_cache c
     where c.dia between v_ini - 1 and v_fim + 1
  ),
  do_mes as (
    select p.*,
           coalesce(p.motivo ~* '(teste|transferid|duplicad|duplicidade|cadastro errado)', false) as interno,
           (p.valor > 0
              and coalesce(p.motivo ~* '^\W*teste\W*$', false)
              and (p.hora_local::time >= time '17:00' or p.hora_local::time < time '04:00')) as teste_sem_explicacao
      from pedidos p
     where p.noite between v_ini and v_fim
  ),
  fechados as (select * from do_mes where status = 'closed'),
  perdidos as (
    select * from do_mes
     where status <> 'closed' and (not interno or teste_sem_explicacao)
  ),
  noites as (select distinct noite from fechados),

  -- Pedidos do KDS no mês (uma chamada só, usada pelo tempo e pela entrega).
  kds as (
    select d.*
      from public.desempenho_cardapioweb(v_ini, v_fim) d
     where not d.cancelado and not d.nasceu_fechado
  ),

  -- Tempo de lanche: só pedido que passou pela cozinha (tem "aceito"; a
  -- mesa lançada já fechada no caixa não tem tempo nenhum).
  tempos as (
    select k.aceito_em, k.pronto_em from kds k where k.aceito_em is not null
  ),

  -- Tempo de entrega: delivery, do pedido criado até o pedido fechado no
  -- CardápioWeb. Fora de 5 min a 3 h é pedido esquecido aberto: não conta.
  entregas as (
    select k.criado_em, k.fechado_em
      from kds k
      join public.pedidos_cache c on c.id::text = k.pedido_id
     where c.payload->>'order_type' = 'delivery'
  ),

  -- Checklists
  setores as (
    select s.chave, s.label, s.ordem,
           exists (select 1 from public.checklist_itens i where i.departamento = s.chave and i.turno = 'abertura')   as tem_abertura,
           exists (select 1 from public.checklist_itens i where i.departamento = s.chave and i.turno = 'fechamento') as tem_fechamento
      from public.setores_estoque s
     where s.ativo
  ),
  esperados as (
    select s.chave, s.label, s.ordem, e.etapa
      from setores s
     cross join lateral (values ('abertura'), ('fechamento')) e(etapa)
     where (e.etapa = 'abertura' and s.tem_abertura) or (e.etapa = 'fechamento' and s.tem_fechamento)
  ),
  feitos as (
    select r.dia_operacional as dia, r.departamento, r.etapa,
           bool_or(case
             when r.etapa = 'abertura' then
               (r.completado_em at time zone 'America/Sao_Paulo') >= r.dia_operacional + time '17:00'
               and (r.completado_em at time zone 'America/Sao_Paulo') < r.dia_operacional + time '20:00'
             else
               (r.completado_em at time zone 'America/Sao_Paulo') >= r.dia_operacional + time '23:30'
               and (r.completado_em at time zone 'America/Sao_Paulo') < (r.dia_operacional + 1) + time '04:30'
           end) as no_horario
      from public.registros_checklist r
     where r.dia_operacional in (select noite from noites)
       and r.completado_em is not null
     group by r.dia_operacional, r.departamento, r.etapa
  ),
  por_setor as (
    select e.chave, e.label, e.ordem, e.etapa,
           (select count(*) from noites) as esperado,
           count(f.dia) filter (where f.no_horario)     as no_horario,
           count(f.dia) filter (where not f.no_horario) as fora
      from esperados e
      left join feitos f on f.departamento = e.chave and f.etapa = e.etapa
     group by e.chave, e.label, e.ordem, e.etapa
  ),

  -- Não conformes: quantas noites do mês cada item ficou não conforme.
  nc as (
    select r.departamento, v.key as item, r.dia_operacional as dia,
           nullif(trim(coalesce(r.observacoes_itens->>v.key, '')), '') as motivo
      from public.registros_checklist r
     cross join lateral jsonb_each(coalesce(r.itens, '{}'::jsonb)) v
     where r.dia_operacional between v_ini and v_fim
       and v.value #>> '{}' = 'nao_conforme'
  ),
  nc_mes as (
    select n.departamento, n.item,
           count(distinct n.dia) as vezes,
           max(n.dia) as ultimo,
           (array_agg(n.motivo order by n.dia desc) filter (where n.motivo is not null))[1] as motivo
      from nc n
     group by n.departamento, n.item
    having count(distinct n.dia) >= 2
  ),

  -- Noites em que a casa abre no mês inteiro (para a projeção):
  -- segunda fecha, salvo o que o Calendário da casa disser.
  calendario as (
    select d::date as dia,
           case
             when c.tipo = 'fechamento' then false
             when c.tipo = 'abertura' then true
             when c.tipo in ('feriado', 'dia_categoria') and c.casa_abre is not null then c.casa_abre
             else extract(isodow from d) <> 1
           end as abre
      from generate_series(v_ini, v_fim_mes, interval '1 day') d
      left join public.calendario_casa c on c.dia = d::date
  )
  select jsonb_build_object(
    'mes', v_ini,
    'fim_mes', v_fim_mes,
    'apurado_ate', case when v_fim >= v_ini then v_fim end,
    'fase', v_fase,
    'percentual_antigo', coalesce(v_percentual, 2),
    'config', v_config,
    'eh_admin', public.is_admin(),
    'meu_cargo', (select cg.nome from public.perfis pf join public.cargos cg on cg.id = pf.cargo_id where pf.id = auth.uid()),

    'noites_apuradas', (select count(*) from noites),
    'noites_no_mes', (select count(*) from calendario where abre),
    'noites_que_faltam', (select count(*) from calendario where abre and dia > v_fim),

    'faturamento', coalesce((select round(sum(valor), 2) from fechados), 0),

    'cancelamentos', jsonb_build_object(
      'valor', coalesce((select round(sum(valor), 2) from perdidos), 0),
      'qtd', (select count(*) from perdidos),
      'testes', coalesce((
        select jsonb_agg(jsonb_build_object('dia', p.noite, 'hora', to_char(p.hora_local, 'HH24:MI'), 'valor', round(p.valor, 2))
                         order by p.hora_local)
          from perdidos p where p.teste_sem_explicacao
      ), '[]'::jsonb)
    ),

    'tempo', (
      select jsonb_build_object(
        'pedidos', count(*),
        'no_tempo', count(*) filter (where t.pronto_em is not null and t.pronto_em >= t.aceito_em
                                       and t.pronto_em - t.aceito_em <= interval '20 minutes'),
        'sem_pronto', count(*) filter (where t.pronto_em is null),
        'com_tempo', count(*) filter (where t.pronto_em >= t.aceito_em and t.pronto_em - t.aceito_em <= interval '3 hours'),
        'media_min', round((avg(extract(epoch from (t.pronto_em - t.aceito_em)) / 60)
                             filter (where t.pronto_em >= t.aceito_em and t.pronto_em - t.aceito_em <= interval '3 hours'))::numeric, 1)
      ) from tempos t
    ),

    'entrega', (
      select jsonb_build_object(
        'pedidos', count(*),
        'com_tempo', count(*) filter (where e.fechado_em - e.criado_em between interval '5 minutes' and interval '3 hours'),
        'media_min', round((avg(extract(epoch from (e.fechado_em - e.criado_em)) / 60)
                             filter (where e.fechado_em - e.criado_em between interval '5 minutes' and interval '3 hours'))::numeric, 1)
      ) from entregas e
    ),

    'checklists', coalesce((
      select jsonb_agg(jsonb_build_object(
               'setor', ps.chave, 'label', ps.label, 'etapa', ps.etapa,
               'esperado', ps.esperado, 'no_horario', ps.no_horario, 'fora', ps.fora
             ) order by ps.ordem, ps.etapa)
        from por_setor ps
    ), '[]'::jsonb),

    'nao_conformes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'setor', n.departamento,
               'label', coalesce(s.label, n.departamento),
               'item', n.item, 'vezes', n.vezes, 'ultimo', n.ultimo, 'motivo', n.motivo
             ) order by n.vezes desc, n.ultimo desc)
        from nc_mes n
        left join setores s on s.chave = n.departamento
    ), '[]'::jsonb),

    'historico', coalesce((
      select jsonb_agg(jsonb_build_object('mes', g.mes, 'fechamento', g.fechamento, 'fechado_em', g.fechado_em)
                       order by g.mes desc)
        from (select * from public.gerente_premio_mes
               where fechamento is not null order by mes desc limit 12) g
    ), '[]'::jsonb)
  ) into resultado;

  return resultado;
end;
$function$;

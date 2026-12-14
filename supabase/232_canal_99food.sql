-- 232 — 99Food vira canal no Painel da Operação (14/12/2026)
--
-- O 99Food começou a vender em 11/12. A CardápioWeb manda esses pedidos
-- com sales_channel = 'food99' e order_type = 'delivery'. As duas funções
-- abaixo só conheciam iFood e Keeta, então o 99Food caía em
-- "Delivery próprio" e inflava esse canal.
--
-- Mudança: uma linha a mais no "case" do canal, nas duas funções, e o
-- 99Food conta como "entrega" no ritmo da semana. O resto é igual ao que
-- estava no ar (copiado do banco em 14/12, não do arquivo 190/230).

create or replace function public.painel_operacao(p_inicio date, p_fim date, p_inicio_ant date, p_fim_ant date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  resultado jsonb;
begin
  if not public.is_admin() then
    raise exception 'Só administrador vê o painel da operação.';
  end if;

  with pedidos as (
    select c.status,
           coalesce(c.total, (c.payload->>'total')::numeric, 0) as valor,
           (coalesce((c.payload->>'created_at')::timestamptz, c.criado_em) at time zone 'America/Sao_Paulo') as hora_local,
           ((coalesce((c.payload->>'created_at')::timestamptz, c.criado_em) at time zone 'America/Sao_Paulo')
              - interval '5 hours')::date as noite,
           coalesce(c.payload->>'order_type', '') as tipo,
           coalesce(c.payload->>'sales_channel', '') as canal_cru,
           coalesce(c.payload#>>'{user,name}', '') as quem,
           nullif(trim(coalesce(c.payload->>'cancellation_reason', '')), '') as motivo
      from public.pedidos_cache c
     -- o campo dia do cache pode estar um dia antes ou depois da noite
     where c.dia between p_inicio_ant - 1 and p_fim + 1
  ),
  classificados as (
    select p.*,
           case
             when p.canal_cru ilike '%ifood%' then 'iFood'
             when p.canal_cru ilike '%keeta%' then 'Keeta'
             when p.canal_cru ilike '%food99%' or p.canal_cru ilike '%99food%' then '99Food'
             when p.tipo ilike '%deliver%' then 'Delivery próprio'
             when p.tipo ~* '(takeout|pickup|retirada)' then 'Retirada'
             else 'Mesa'
           end as canal,
           case when p.noite between p_inicio and p_fim then 'atual'
                when p.noite between p_inicio_ant and p_fim_ant then 'anterior'
           end as periodo
      from pedidos p
  ),
  fechados as (
    select * from classificados where status = 'closed' and periodo is not null
  ),
  resumo as (
    select f.periodo,
           jsonb_build_object(
             'faturamento', round(sum(f.valor), 2),
             'pedidos', count(*),
             'por_noite', (select jsonb_agg(jsonb_build_object('dia', n.noite, 'valor', n.valor) order by n.noite)
                             from (select noite, round(sum(valor), 2) as valor
                                     from fechados x where x.periodo = f.periodo group by noite) n),
             'por_canal', (select jsonb_agg(jsonb_build_object('canal', k.canal, 'valor', k.valor, 'pedidos', k.pedidos) order by k.valor desc)
                             from (select canal, round(sum(valor), 2) as valor, count(*) as pedidos
                                     from fechados x where x.periodo = f.periodo group by canal) k)
           ) as dados
      from fechados f
     group by f.periodo
  )
  select jsonb_build_object(
    'atual',    coalesce((select dados from resumo where periodo = 'atual'), '{}'::jsonb),
    'anterior', coalesce((select dados from resumo where periodo = 'anterior'), '{}'::jsonb),

    'cancelados', coalesce((
      select jsonb_agg(jsonb_build_object(
               'dia', c.noite,
               'hora', to_char(c.hora_local, 'HH24:MI'),
               'valor', round(c.valor, 2),
               'canal', c.canal,
               'tipo', c.tipo,
               'motivo', c.motivo,
               'quem', nullif(c.quem, ''),
               'interno', coalesce(c.motivo ~* '(teste|transferid|duplicad|duplicidade|cadastro errado)', false)
             ) order by c.hora_local)
        from classificados c
       where c.status <> 'closed' and c.periodo = 'atual'
    ), '[]'::jsonb),

    'cancelados_anterior', (
      select jsonb_build_object(
               'qtd', count(*) filter (where not coalesce(c.motivo ~* '(teste|transferid|duplicad|duplicidade|cadastro errado)', false)),
               'valor', coalesce(round(sum(c.valor) filter (where not coalesce(c.motivo ~* '(teste|transferid|duplicad|duplicidade|cadastro errado)', false)), 2), 0))
        from classificados c
       where c.status <> 'closed' and c.periodo = 'anterior'
    ),

    -- Noites com venda: é o que conta como "casa aberta" (pega segunda
    -- aberta em feriado e não cobra checklist de noite fechada).
    'noites', coalesce((
      select jsonb_agg(distinct f.noite) from fechados f where f.periodo = 'atual'
    ), '[]'::jsonb),

    'checklists', coalesce((
      select jsonb_agg(jsonb_build_object(
               'dia', r.dia_operacional,
               'setor', r.departamento,
               'etapa', r.etapa,
               'responsavel', r.responsavel,
               'quando', to_char(r.completado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'),
               'no_horario', case
                 when r.etapa = 'abertura' then
                   (r.completado_em at time zone 'America/Sao_Paulo') >= r.dia_operacional + time '17:00'
                   and (r.completado_em at time zone 'America/Sao_Paulo') < r.dia_operacional + time '20:00'
                 else
                   (r.completado_em at time zone 'America/Sao_Paulo') >= r.dia_operacional + time '23:00'
                   and (r.completado_em at time zone 'America/Sao_Paulo') < (r.dia_operacional + 1) + time '04:00'
               end,
               'nao_conformes', coalesce((
                 select jsonb_agg(jsonb_build_object('item', v.key, 'motivo', nullif(trim(coalesce(r.observacoes_itens->>v.key, '')), '')))
                   from jsonb_each(coalesce(r.itens, '{}'::jsonb)) v
                  where v.value #>> '{}' = 'nao_conforme'
               ), '[]'::jsonb)
             ) order by r.dia_operacional, r.departamento, r.etapa)
        from public.registros_checklist r
       where r.dia_operacional between p_inicio and p_fim
    ), '[]'::jsonb),

    'setores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'chave', s.chave,
               'label', s.label,
               'abertura', exists (select 1 from public.checklist_itens i where i.departamento = s.chave and i.turno = 'abertura'),
               'fechamento', exists (select 1 from public.checklist_itens i where i.departamento = s.chave and i.turno = 'fechamento')
             ) order by s.ordem)
        from public.setores_estoque s
       where s.ativo
    ), '[]'::jsonb)
  ) into resultado;

  return resultado;
end;
$function$;


create or replace function public.ritmo_base(p_inicio date, p_fim date)
 returns table(noite date, dia_semana integer, hora_local timestamp without time zone, hora integer, canal text, grupo text, valor numeric, fechado boolean, interno boolean, motivo text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with pedidos as (
    select c.status,
           coalesce(c.total, (c.payload->>'total')::numeric, 0) as valor,
           (coalesce((c.payload->>'created_at')::timestamptz, c.criado_em) at time zone 'America/Sao_Paulo') as hora_local,
           coalesce(c.payload->>'order_type', '') as tipo,
           coalesce(c.payload->>'sales_channel', '') as canal_cru,
           nullif(trim(coalesce(c.payload->>'cancellation_reason', '')), '') as motivo
      from public.pedidos_cache c
     -- folga de um dia para os dois lados, como na painel_operacao
     where c.dia between p_inicio - 1 and p_fim + 1
  ),
  classificados as (
    select (p.hora_local - interval '5 hours')::date as noite,
           p.hora_local,
           case
             when p.canal_cru ilike '%ifood%' then 'iFood'
             when p.canal_cru ilike '%keeta%' then 'Keeta'
             when p.canal_cru ilike '%food99%' or p.canal_cru ilike '%99food%' then '99Food'
             when p.tipo ilike '%deliver%' then 'Delivery próprio'
             when p.tipo ~* '(takeout|pickup|retirada)' then 'Retirada'
             else 'Mesa'
           end as canal,
           p.valor,
           p.status = 'closed' as fechado,
           coalesce(p.motivo ~* '(teste|transferid|duplicad|duplicidade|cadastro errado)', false) as interno,
           p.motivo
      from pedidos p
  )
  select k.noite,
         extract(isodow from k.noite)::int,
         k.hora_local,
         extract(hour from k.hora_local)::int,
         k.canal,
         case when k.canal in ('Delivery próprio', 'iFood', 'Keeta', '99Food') then 'entrega'
              when k.canal = 'Retirada' then 'retirada'
              else 'salao' end,
         k.valor,
         k.fechado,
         k.interno,
         k.motivo
    from classificados k
   where k.noite between p_inicio and p_fim;
$function$;

-- Conferência: deve aparecer a linha 99Food com os pedidos desde 11/12.
select canal, count(*) as pedidos, round(sum(valor), 2) as valor
  from public.ritmo_base(current_date - 7, current_date)
 where fechado
 group by canal
 order by valor desc;

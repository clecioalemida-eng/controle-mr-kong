-- 235_campanha_para_a_base.sql
--
-- Campanha passa a sair para a base de clientes, e não só para quem
-- respondeu "sim" ao convite.
--
-- Antes: só recebia quem tinha clientes.aceita_mensagens = true.
-- Agora: recebe todo cliente, menos quem respondeu que NÃO quer
--        (aceita_mensagens = false). Quem está em branco passa a receber.
--
-- O botão "Não quero mais promoções" e a palavra SAIR continuam marcando
-- aceita_mensagens = false, e esse cliente sai de todos os envios, inclusive
-- dos que já estavam agendados (a fila confere de novo na hora de enviar).
-- Atenção: o whatsapp-agente só registra o SAIR com "Agente responde" ligado
-- na linha oficial. Com o agente desligado, a saída não é gravada.
--
-- Aplicada no Supabase em 22/12/2026. Público foi de 11 para 2.221.
--
-- A regra mora em dois lugares:
--   crm_campanha_base  → quem entra no público (usada pela contagem, pelos
--                        segmentos e pelo agendamento)
--   crm_campanha_fila  → conferência de última hora, antes de cada envio
--
-- Não reescrevemos as funções à mão: as migrações 120 a 131 não estão no
-- repositório, então pegamos o texto que está no ar e trocamos só o trecho.
-- Se o trecho não existir (função mudou), a migração para sem alterar nada.
-- Rodar duas vezes não estraga: na segunda ela só avisa que já estava feito.
--
-- Para desfazer: rodar o bloco comentado no fim deste arquivo.

do $$
declare
  v_def text;
begin
  -- 1) quem entra no público
  v_def := pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure);
  if position('coalesce(c.aceita_mensagens, false)' in v_def) > 0 then
    execute replace(v_def,
      'coalesce(c.aceita_mensagens, false)',
      'coalesce(c.aceita_mensagens, true)');
  elsif position('coalesce(c.aceita_mensagens, true)' in v_def) > 0 then
    raise notice 'crm_campanha_base: já estava no padrão novo.';
  else
    raise exception 'crm_campanha_base: trecho "coalesce(c.aceita_mensagens, ...)" não encontrado. Nada foi alterado.';
  end if;

  -- 2) conferência antes de cada envio
  v_def := pg_get_functiondef('public.crm_campanha_fila()'::regprocedure);
  if position('coalesce(cl.aceita_mensagens, false)' in v_def) > 0 then
    execute replace(v_def,
      'coalesce(cl.aceita_mensagens, false)',
      'coalesce(cl.aceita_mensagens, true)');
  elsif position('coalesce(cl.aceita_mensagens, true)' in v_def) > 0 then
    raise notice 'crm_campanha_fila: já estava no padrão novo.';
  else
    raise exception 'crm_campanha_fila: trecho "coalesce(cl.aceita_mensagens, ...)" não encontrado. Nada foi alterado.';
  end if;
end;
$$;

-- Conferência (não passa por crm_pode_ver, então roda no SQL Editor):
-- base_ok e fila_ok têm que vir true; aceitam = total_na_base menos quem
-- respondeu "não".
select
  count(*)                                       as total_na_base,
  count(*) filter (where aceita)                 as aceitam,
  count(*) filter (where aceita and not recente) as elegiveis_agora,
  position('coalesce(c.aceita_mensagens, true)'
    in pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure)) > 0 as base_ok,
  position('coalesce(cl.aceita_mensagens, true)'
    in pg_get_functiondef('public.crm_campanha_fila()'::regprocedure)) > 0 as fila_ok
from public.crm_campanha_base('{}'::text[], '{}'::jsonb);

-- ---------------------------------------------------------------------------
-- PARA DESFAZER (volta a enviar só para quem respondeu "sim"):
-- tirar os "--" do bloco abaixo e rodar só ele.
-- ---------------------------------------------------------------------------
-- do $$
-- declare
--   v_def text;
-- begin
--   v_def := pg_get_functiondef('public.crm_campanha_base(text[], jsonb)'::regprocedure);
--   if position('coalesce(c.aceita_mensagens, true)' in v_def) = 0 then
--     raise exception 'crm_campanha_base: trecho com true não encontrado. Nada foi alterado.';
--   end if;
--   execute replace(v_def, 'coalesce(c.aceita_mensagens, true)', 'coalesce(c.aceita_mensagens, false)');
--
--   v_def := pg_get_functiondef('public.crm_campanha_fila()'::regprocedure);
--   if position('coalesce(cl.aceita_mensagens, true)' in v_def) = 0 then
--     raise exception 'crm_campanha_fila: trecho com true não encontrado. Nada foi alterado.';
--   end if;
--   execute replace(v_def, 'coalesce(cl.aceita_mensagens, true)', 'coalesce(cl.aceita_mensagens, false)');
-- end;
-- $$;

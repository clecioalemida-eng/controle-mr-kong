-- 237_campanha_pela_linha_da_loja.sql
--
-- A campanha passa a sair pelo (64) 99266-7645, o número da loja, e não mais
-- pelo (64) 99246-8524. Decisão do Rodrigo e do Clécio em 23/12/2026.
--
-- crm_campanhas.linha diz por onde cada campanha sai:
--   coexistencia = 99266-7645 (padrão)    oficial = 99246-8524
--
-- Modelo aprovado pela Meta vale só na conta onde foi criado. Por isso as
-- campanhas em rascunho voltam para "não enviado": é preciso mandar aprovar de
-- novo, agora na conta do 99266-7645. O texto delas não muda.
--
-- Os modelos antigos continuam aprovados na conta do 99246-8524:
--   kong_e2cbc51d_mue4gvzq  kong_56e0a75e_mue4jbad  kong_aad7f062_mue4ztnw
--   kong_15b83a4f_mue509k9  kong_7acc7737_mue50p6n  kong_234dd464_mue52hj9
--   kong_5f29f4ea_mue538j7
-- (o pedaço do meio é o começo do id da campanha)
--
-- Precisa da função crm-campanhas de 23/12/2026 ou mais nova.
-- O parabéns automático não muda: continua no 99246-8524.
-- Rodar duas vezes não estraga: só mexe em rascunho na primeira vez.

do $mig$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'crm_campanhas' and column_name = 'linha') then
    raise notice 'crm_campanhas.linha já existe. Nada foi alterado.';
    return;
  end if;
  if exists (select 1 from public.crm_campanhas where status in ('agendada', 'enviando')) then
    raise exception 'Há campanha agendada ou saindo. Espere terminar. Nada foi alterado.';
  end if;

  -- o que já existia saiu (ou foi aprovado) pela oficial
  alter table public.crm_campanhas add column linha text not null default 'oficial'
    constraint crm_campanhas_linha_check check (linha in ('oficial', 'coexistencia'));
  alter table public.crm_campanhas alter column linha set default 'coexistencia';

  update public.crm_campanhas
     set linha = 'coexistencia', modelo_status = 'nao_enviado', modelo_nome = null, modelo_motivo = null
   where status = 'rascunho';
end;
$mig$;

select linha, status, modelo_status, count(*) from public.crm_campanhas group by 1, 2, 3;

-- PARA DESFAZER: voltar linha = 'oficial', modelo_status = 'aprovado' e o
-- modelo_nome da lista acima em cada campanha.

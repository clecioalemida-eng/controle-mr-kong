-- 226_ovomaltine_por_pote.sql — Mr Kong
--
-- Deixa um Ovomaltine só, contado por pote ("un").
--
-- Havia dois cadastros:
--   "Ovomaltine"            em l,  7 compras, fora de ficha
--   "Ovomaltine 750 gramas" em un, nas fichas (3)
--
-- Das 7 compras do "Ovomaltine", 6 já estão por pote (1, 2 ou 3 a R$ 43).
-- Só a de 25/08/2026 (RAIMUNDA) entrou em litro: 0,75 l a R$ 57,33, que é
-- 1 pote de R$ 43. Esta migração:
--   1. corrige essa compra para 1 un a R$ 43 (no estoque e no item da nota);
--   2. troca a unidade do "Ovomaltine" de l para un.
-- Depois disso as unidades batem, e o "Juntar" da tela funciona.
--
-- O juntar em si continua pela tela (Insumos → lixeira do "Ovomaltine" →
-- Juntar com "Ovomaltine 750 gramas"), porque ele guarda o nome antigo como
-- apelido para as próximas notas.
--
-- Pode rodar de novo sem efeito. Onde rodar: Supabase → SQL Editor.

do $trava$
begin
  if to_regclass('public.pratos') is null then
    raise exception 'PROJETO ERRADO: isto é do Mr Kong.';
  end if;
end $trava$;

do $ovo$
declare
  v_id uuid;
  v_mov int;
  v_item int;
begin
  select id into v_id from public.insumos where nome = 'Ovomaltine';
  if v_id is null then
    raise notice 'Não achei o insumo "Ovomaltine" (já foi juntado?). Nada a fazer.';
    return;
  end if;

  -- 1. a compra de 0,75 l vira 1 pote de R$ 43
  update public.movimentacoes_estoque
     set quantidade = 1, preco_unitario = 43
   where insumo_id = v_id and tipo = 'compra'
     and quantidade = 0.75 and round(preco_unitario::numeric, 2) = 57.33;
  get diagnostics v_mov = row_count;

  update public.itens_documento_compra
     set quantidade = 1, preco_unitario = 43, unidade = 'un'
   where insumo_id = v_id
     and quantidade = 0.75 and round(preco_unitario::numeric, 2) = 57.33;
  get diagnostics v_item = row_count;

  -- 2. a unidade do cadastro passa a ser pote
  update public.insumos set unidade = 'un' where id = v_id and unidade <> 'un';
  update public.itens_documento_compra set unidade = 'un' where insumo_id = v_id and unidade <> 'un';

  raise notice 'Ovomaltine: % compra(s) e % item(ns) de nota corrigidos; unidade agora un.', v_mov, v_item;
end $ovo$;

-- Confere: as 7 compras devem estar todas a R$ 43 por pote, e a unidade "un"
select i.nome, i.unidade, m.criado_em::date as dia, m.quantidade, m.preco_unitario
  from public.movimentacoes_estoque m
  join public.insumos i on i.id = m.insumo_id
 where i.nome = 'Ovomaltine'
 order by m.criado_em;

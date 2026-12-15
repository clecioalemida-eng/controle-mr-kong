-- =====================================================================
-- 233 · Chopp Astúria no lugar do Chopp Brahma
--
-- Em 19/11 o CardápioWeb trocou o nome do item 3249526 de "Chopp Brahma"
-- para "Chopp Asturia Larger", e o item 4864550 virou "chopp até às
-- 22:00 - terça a sexta". O código do item é o mesmo, então as vendas
-- continuaram caindo nos pratos antigos do painel, com a ficha ainda
-- gastando o insumo "Chopp brahma 330ml".
--
-- O que esta migração faz:
--   1. Renomeia os dois pratos para o nome atual do CardápioWeb. O nome
--      antigo vira apelido, para nada que leia pelo nome se perder.
--   2. Troca o insumo das duas fichas: sai "Chopp brahma 330ml", entra
--      "Chopp Asturia Larger" (mesmos 0,33 l por copo).
--   3. Conserta a compra de 08/12: a nota veio como "2 barris" a R$ 550
--      e entrou como 2 litros a R$ 550 o litro. Barril de 50 l, então são
--      100 litros a R$ 11,00. O estoque e o custo são recalculados.
--   4. Cadastra a embalagem "barril" de 50 l, para a próxima nota já
--      entrar convertida em litros.
--   5. Deixa o Astúria igual ao Brahma no tipo (revenda) e no setor de
--      contagem.
--
-- O histórico de baixas já feitas no Brahma não é reescrito.
-- =====================================================================

do $$
declare
  v_asturia uuid := '7e36d155-afa1-432c-b9db-688f6128f7f8';  -- Chopp Asturia Larger
  v_brahma  uuid := '19c5a79d-4461-4e8e-874f-1b0bf9709877';  -- Chopp brahma 330ml
  v_prato_chopp uuid := 'a1d98223-49b6-40a7-af2a-27e439fbdbf9';  -- era "Chopp Brahma"
  v_prato_promo uuid := '81d6c5e3-4ebe-4683-b1e6-632982eb221d';  -- era "chopp + porção"
  v_mov uuid := '8ffc0d9d-a321-4363-ae9e-de3248c37443';          -- compra de 08/12
  v_doc uuid := 'f5323f47-223a-437b-99eb-020f531768a5';
begin
  -- 1. nomes dos pratos (o antigo vira apelido)
  insert into prato_apelidos (prato_id, chave, nome_lido)
  select v_prato_chopp, chave_prato('Chopp Brahma'), 'Chopp Brahma'
  where not exists (select 1 from prato_apelidos where chave = chave_prato('Chopp Brahma'));

  insert into prato_apelidos (prato_id, chave, nome_lido)
  select v_prato_promo, chave_prato('chopp + porção'), 'chopp + porção'
  where not exists (select 1 from prato_apelidos where chave = chave_prato('chopp + porção'));

  update pratos set nome = 'Chopp Asturia Larger' where id = v_prato_chopp;
  update pratos set nome = 'chopp até às 22:00 - terça a sexta' where id = v_prato_promo;

  -- 2. fichas: Brahma sai, Astúria entra
  update prato_insumos set insumo_id = v_asturia
   where insumo_id = v_brahma and prato_id in (v_prato_chopp, v_prato_promo);

  -- 3. a compra de 08/12: 2 barris = 100 litros a R$ 11,00
  update itens_documento_compra
     set quantidade = 100, preco_unitario = 11
   where documento_id = v_doc and insumo_id = v_asturia and quantidade = 2;

  update movimentacoes_estoque
     set quantidade = 100, preco_unitario = 11
   where id = v_mov and quantidade = 2;   -- o gatilho recalcula o estoque

  -- 5. tipo e setor iguais aos do Brahma
  update insumos a
     set tipo = b.tipo, revenda = b.revenda, atualizado_em = now()
    from insumos b
   where a.id = v_asturia and b.id = v_brahma;

  insert into insumo_setores (insumo_id, setor)
  select v_asturia, s.setor from insumo_setores s
   where s.insumo_id = v_brahma
     and not exists (select 1 from insumo_setores x where x.insumo_id = v_asturia and x.setor = s.setor);

  -- custo pela última compra (agora R$ 11,00 o litro)
  perform aplicar_origem_custo(v_asturia);

  -- 4. embalagem "barril" de 50 l
  insert into insumo_embalagens (insumo_id, nome, quantidade)
  select v_asturia, 'barril', 50
  where not exists (select 1 from insumo_embalagens where insumo_id = v_asturia and nome = 'barril');
end $$;

-- Conferência
select 'prato' as o_que, p.nome, i.nome as insumo, pi.quantidade::text as qtd, null as estoque, null as custo
  from pratos p join prato_insumos pi on pi.prato_id = p.id join insumos i on i.id = pi.insumo_id
 where p.id in ('a1d98223-49b6-40a7-af2a-27e439fbdbf9', '81d6c5e3-4ebe-4683-b1e6-632982eb221d')
union all
select 'insumo', i.nome, i.tipo, i.unidade, i.estoque_atual::text, i.custo_medio_atual::text
  from insumos i where i.id = '7e36d155-afa1-432c-b9db-688f6128f7f8';

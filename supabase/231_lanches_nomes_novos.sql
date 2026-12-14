-- 231 — Os lanches trocaram de nome (14/12/2026)
--
-- Rei da Selva   → X-Tudo
-- Mico Especial  → X-Bacon Especial
-- Selva Burguer  → X-Salada Especial
-- Mico Dourado   → X-Chicken
-- Mico Verde     → X-Salada de Frango
-- (e os cinco combos de cada um)
--
-- O que este arquivo faz, para cada lanche:
--   1. Fica o prato que tem o código do CardápioWeb (é ele que tem a
--      ficha completa e recebe a venda pelo código).
--   2. Se alguém já tinha criado um cadastro novo com o nome novo
--      (X Tudo, X Bacon Especial, X Salada de Frango e os 4 "Combo X..."
--      de 27/11 e 04/12), esse cadastro repetido é juntado ao que fica:
--      os apelidos dele passam para o que fica, ele sai do cardápio e
--      ganha " (repetido)" no nome. A ficha que vale é a do que fica;
--      a do repetido NÃO é somada (no combo do X-Bacon ela tinha
--      apresuntado e salsicha a mais, que não fazem parte do lanche).
--   3. O nome antigo vira apelido, para a venda antiga continuar achando
--      o prato certo.
--   4. O prato que fica ganha o nome novo.
--
-- Preço não muda aqui. O histórico de baixas de cada noite fica como
-- estava. Pode rodar de novo sem estragar nada.

do $$
declare
  r record;
  v_fica   public.pratos%rowtype;
  v_antigo text;
begin
  for r in
    select * from (values
      -- (prato que fica, prato repetido ou null, nome novo)
      -- combos primeiro: o combo repetido do X-Chicken levava o apelido "X Chicken",
      -- que é do lanche; o lanche, rodando depois, pega ele de volta.
      ('bdc3c789-69ed-442f-bae1-5412df33a3d4'::uuid, '6d639553-aed3-4f0a-8905-f00073b69db7'::uuid, 'Combo X-Tudo | lanche + batata + bebida'),
      ('134df08f-55f8-4ff4-907a-56a5eac6044f'::uuid, 'ed1e3c87-4d81-4048-a05a-5b560026b750'::uuid, 'Combo X-Bacon Especial | lanche + batata + bebida'),
      ('2e4a83ee-1e54-4acb-ab55-33abbe003b3d'::uuid, 'c02ba1b6-35d2-4b01-b3bb-28ae4d30d745'::uuid, 'Combo X-Salada Especial | lanche + batata + bebida'),
      ('205143dc-f708-4019-b218-0c16d4e75aa3'::uuid, '62b7f49a-c06c-4190-82cf-1dfd0e659cb9'::uuid, 'Combo X-Chicken | lanche + batata + bebida'),
      ('2532b39d-9974-4ad6-9208-294b13d9f586'::uuid, null::uuid,                                   'Combo X-Salada de Frango | lanche + batata + bebida'),
      ('b856ae86-cbb2-44cf-9564-5a7d92bef56d'::uuid, '0507de27-5608-4343-9688-c1c86103a8b2'::uuid, 'X-Tudo'),
      ('8ae936bf-4f80-4a1f-a1d6-13751a8cf9c5'::uuid, '5cef9adf-01d4-49bb-ba6b-427cffe994fe'::uuid, 'X-Bacon Especial'),
      ('b4979641-adaf-489c-bb02-b0dc26723cf3'::uuid, null::uuid,                                   'X-Salada Especial'),
      ('01853f28-ed18-4a4a-a87d-9da4efd93c38'::uuid, null::uuid,                                   'X-Chicken'),
      ('f129dc02-deb7-467b-bdf0-77fa889fe4de'::uuid, '8cb959d8-b441-42be-8cc6-786837db399d'::uuid, 'X-Salada de Frango')
    ) as t(fica, repetido, nome_novo)
  loop
    select * into v_fica from public.pratos where id = r.fica;
    if v_fica.id is null then
      raise notice 'Não achei o prato %, pulei.', r.fica;
      continue;
    end if;
    v_antigo := v_fica.nome;

    -- 2. Junta o repetido
    if r.repetido is not null and exists (select 1 from public.pratos where id = r.repetido) then
      update public.prato_apelidos set prato_id = r.fica where prato_id = r.repetido;
      update public.pratos
         set ativo = false,
             nome  = case when nome like '% (repetido)' then nome else nome || ' (repetido)' end,
             atualizado_em = now()
       where id = r.repetido;
    end if;

    -- 3. Nome antigo vira apelido (se ainda não for de alguém)
    if public.chave_prato(v_antigo) is not null
       and public.chave_prato(v_antigo) <> public.chave_prato(r.nome_novo) then
      delete from public.prato_apelidos where chave = public.chave_prato(v_antigo);
      insert into public.prato_apelidos (prato_id, chave, nome_lido)
      values (r.fica, public.chave_prato(v_antigo), v_antigo);
    end if;

    -- O nome novo, se já for apelido de outro prato, passa a ser deste
    update public.prato_apelidos set prato_id = r.fica
     where chave = public.chave_prato(r.nome_novo);

    -- 4. Nome novo
    update public.pratos
       set nome = r.nome_novo, atualizado_em = now()
     where id = r.fica and nome <> r.nome_novo;
  end loop;
end $$;

-- Conferência: deve mostrar os 10 com o nome novo, ativos e com ficha.
select p.nome, p.cardapioweb_item_id as codigo, p.preco_venda, p.ativo,
       (select count(*) from public.prato_insumos x where x.prato_id = p.id) as itens_na_ficha,
       (select string_agg(a.nome_lido, ' | ') from public.prato_apelidos a where a.prato_id = p.id) as apelidos
  from public.pratos p
 where p.id in ('b856ae86-cbb2-44cf-9564-5a7d92bef56d','8ae936bf-4f80-4a1f-a1d6-13751a8cf9c5',
                'b4979641-adaf-489c-bb02-b0dc26723cf3','01853f28-ed18-4a4a-a87d-9da4efd93c38',
                'f129dc02-deb7-467b-bdf0-77fa889fe4de','bdc3c789-69ed-442f-bae1-5412df33a3d4',
                '134df08f-55f8-4ff4-907a-56a5eac6044f','2e4a83ee-1e54-4acb-ab55-33abbe003b3d',
                '205143dc-f708-4019-b218-0c16d4e75aa3','2532b39d-9974-4ad6-9208-294b13d9f586')
 order by p.nome;

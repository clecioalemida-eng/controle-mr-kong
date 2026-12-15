-- =====================================================================
-- 234 · Juntar insumos passa a levar a embalagem e o setor
--
-- Ao juntar A em B (botão "Juntar com outro" na tela de Insumos), as
-- notas, o estoque, as fichas e o nome iam para B, mas a embalagem
-- ("fardo 24", "cx 12"…) e o setor de contagem de A eram apagados junto
-- com ele. Foi assim que a Stella perdeu o fardo 24 em 15/12.
--
-- Agora, antes de juntar, a embalagem e o setor de A passam para B. Se
-- B já tem uma embalagem com o mesmo nome, ou já é contado no mesmo
-- setor, fica a de B.
--
-- No fim:
--   * devolve o fardo 24 à Stella;
--   * o chopp vem em barril de 30 l ou de 50 l, tanto o Astúria quanto o
--     Brahma. A 233 tinha cadastrado só "barril" (50 l) no Astúria: ele
--     vira "barril 50", e entram "barril 30" e "barril 50" nos dois. Na
--     conferência da nota o painel sugere o barril pelo preço (R$ 550 dá
--     R$ 11/l no de 50; o de 30 sai mais barato no total) e dá para trocar.
-- =====================================================================

create or replace function public.juntar_e_lembrar(p_origem uuid, p_destino uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_nome_origem text;
  v_nome_destino text;
begin
  if auth.uid() is not null and not public.esta_aprovado() then
    raise exception 'sem_acesso';
  end if;
  if p_origem = p_destino then
    raise exception 'Escolha dois insumos diferentes.';
  end if;
  select nome into v_nome_origem from public.insumos where id = p_origem;
  select nome into v_nome_destino from public.insumos where id = p_destino;
  if v_nome_origem is null or v_nome_destino is null then
    raise exception 'Um dos insumos não existe mais.';
  end if;

  update public.produto_regras set insumo_id = p_destino where insumo_id = p_origem;

  -- embalagem: passa para o destino, a não ser que ele já tenha uma com o mesmo nome
  update public.insumo_embalagens e
     set insumo_id = p_destino
   where e.insumo_id = p_origem
     and not exists (select 1 from public.insumo_embalagens d
                      where d.insumo_id = p_destino and lower(trim(d.nome)) = lower(trim(e.nome)));

  -- setor de contagem: idem
  update public.insumo_setores s
     set insumo_id = p_destino
   where s.insumo_id = p_origem
     and not exists (select 1 from public.insumo_setores d
                      where d.insumo_id = p_destino and d.setor = s.setor);

  perform public.juntar_insumos(p_origem, p_destino);

  if public.nome_chave(v_nome_origem) <> public.nome_chave(v_nome_destino)
     and not exists (select 1 from public.insumo_sinonimos s where lower(s.nome_variante) = lower(v_nome_origem)) then
    insert into public.insumo_sinonimos (nome_variante, insumo_id) values (v_nome_origem, p_destino);
  end if;
end;
$function$;

-- A Stella perdeu o fardo 24 na junção de 15/12: devolve.
insert into public.insumo_embalagens (insumo_id, nome, quantidade)
select 'b9694ef2-549e-43fb-bec0-4ca669b671f7', 'fardo', 24
 where exists (select 1 from public.insumos where id = 'b9694ef2-549e-43fb-bec0-4ca669b671f7')
   and not exists (select 1 from public.insumo_embalagens
                    where insumo_id = 'b9694ef2-549e-43fb-bec0-4ca669b671f7' and nome = 'fardo');

-- Barril de 30 l e de 50 l no Astúria e no Brahma
update public.insumo_embalagens set nome = 'barril 50'
 where insumo_id = '7e36d155-afa1-432c-b9db-688f6128f7f8' and nome = 'barril' and quantidade = 50
   and not exists (select 1 from public.insumo_embalagens
                    where insumo_id = '7e36d155-afa1-432c-b9db-688f6128f7f8' and nome = 'barril 50');

insert into public.insumo_embalagens (insumo_id, nome, quantidade)
select x.insumo::uuid, x.nome, x.litros
  from (values ('7e36d155-afa1-432c-b9db-688f6128f7f8', 'barril 30', 30),   -- Chopp Asturia Larger
               ('7e36d155-afa1-432c-b9db-688f6128f7f8', 'barril 50', 50),
               ('19c5a79d-4461-4e8e-874f-1b0bf9709877', 'barril 30', 30),   -- Chopp brahma 330ml
               ('19c5a79d-4461-4e8e-874f-1b0bf9709877', 'barril 50', 50)) as x(insumo, nome, litros)
 where exists (select 1 from public.insumos i where i.id = x.insumo::uuid)
   and not exists (select 1 from public.insumo_embalagens e where e.insumo_id = x.insumo::uuid and e.nome = x.nome);

-- Conferência
select i.nome, e.nome as embalagem, e.quantidade
  from public.insumo_embalagens e join public.insumos i on i.id = e.insumo_id
 where i.id in ('b9694ef2-549e-43fb-bec0-4ca669b671f7', '7e36d155-afa1-432c-b9db-688f6128f7f8', '19c5a79d-4461-4e8e-874f-1b0bf9709877')
 order by 1, 3;

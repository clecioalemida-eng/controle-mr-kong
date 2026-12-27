-- ===== 292_treinamentos.sql =====
-- Módulo Treinamentos: cada pessoa faz o treino do seu setor pelo celular,
-- com um link só dela (sem login), e a nota cai no painel.
--
-- Cole inteiro no SQL Editor do Supabase e clique em Run. Pode rodar de
-- novo sem estragar nada: notas e links continuam.
--
-- Decisões:
--   * O setor vem de pessoas.papel. Treino a mais (ex.: quem fica no caixa
--     e também despacha) entra em treino_extras.
--   * Motoboy que não está em Pessoas entra só aqui, em treino_alunos.
--     Assim ele faz o treino sem aparecer em escala nem em folha.
--   * Passa quem faz 70% em CADA fase, contando o acerto de primeira.
--   * "Pedir para refazer" sobe a versão da fase: a nota antiga deixa de
--     valer, mas o histórico de tentativas continua.
--   * A trava da escala começa DESLIGADA: no primeiro dia ninguém fez o
--     treino. Liga-se em Treinamentos > Regras.
--   * O ponto nunca é travado. A hora trabalhada precisa ser registrada.

-- ---------------------------------------------------------------- tabelas
create table if not exists public.treino_fases (
  treino text not null,
  fase int not null,
  nome text not null,
  perguntas int not null check (perguntas > 0),
  versao int not null default 1,
  primary key (treino, fase)
);

create table if not exists public.treino_alunos (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid unique references public.pessoas(id) on delete cascade,
  nome text,
  telefone text,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  check (pessoa_id is not null or nome is not null)
);

create table if not exists public.treino_extras (
  aluno_id uuid not null references public.treino_alunos(id) on delete cascade,
  treino text not null,
  primary key (aluno_id, treino)
);

create table if not exists public.treino_resultados (
  aluno_id uuid not null references public.treino_alunos(id) on delete cascade,
  treino text not null,
  fase int not null,
  versao int not null,
  melhor int not null check (melhor between 0 and 100),
  ultima int not null check (ultima between 0 and 100),
  tentativas int not null default 1,
  feito_em timestamptz not null default now(),
  primary key (aluno_id, treino, fase)
);

create table if not exists public.treino_liberacoes (
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  dia date not null,
  motivo text not null,
  por text,
  em timestamptz not null default now(),
  primary key (pessoa_id, dia)
);

create table if not exists public.treino_config (
  id int primary key default 1 check (id = 1),
  exigir_escala boolean not null default false,
  lembrar_ponto boolean not null default true
);
insert into public.treino_config (id) values (1) on conflict (id) do nothing;

-- Ninguém lê as tabelas direto (o link de cada um mora nelas). Tudo passa
-- pelas funções daqui.
do $$ declare t text; begin
  foreach t in array array['treino_fases','treino_alunos','treino_extras','treino_resultados','treino_liberacoes','treino_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ------------------------------------------------------------ as fases
-- Precisa bater com src/lib/treinos.js (número de fases e de perguntas).
insert into public.treino_fases (treino, fase, nome, perguntas) values
  ('garcom', 0, 'O jeito Kong de atender', 4),
  ('garcom', 1, 'Tradicional ou gourmet?', 9),
  ('garcom', 2, 'Quem é quem na selva', 8),
  ('garcom', 3, 'Batata, bebida e sobremesa', 6),
  ('garcom', 4, 'Mesa ao vivo', 8),
  ('gerente', 0, 'A casa pronta às 17h', 4),
  ('gerente', 1, 'Os números da noite', 5),
  ('gerente', 2, 'Gente e cliente bravo', 4),
  ('gerente', 3, 'A noite é sua', 6),
  ('caixa', 0, 'Abrir sem susto', 4),
  ('caixa', 1, 'Lançar certo', 5),
  ('caixa', 2, 'Receber e fechar', 4),
  ('caixa', 3, 'Domingo, 20h', 6),
  ('chapa', 0, 'Chapa pronta antes da fome', 4),
  ('chapa', 1, 'Monte de olhos fechados', 7),
  ('chapa', 2, 'Comanda, ponto e sino', 5),
  ('chapa', 3, 'Sexta, 21h30', 6),
  ('cozinha', 0, 'Produção do dia', 5),
  ('cozinha', 1, 'Fritas e petiscos', 5),
  ('cozinha', 2, 'Cozinha segura', 4),
  ('cozinha', 3, 'Sábado, 22h', 6),
  ('bar', 0, 'Bar pronto', 5),
  ('bar', 1, 'Copo certo', 5),
  ('bar', 2, 'Rapidez e responsabilidade', 4),
  ('bar', 3, 'Quinta de calor', 6),
  ('despacho', 0, 'A regra do S.A.C.O.', 5),
  ('despacho', 1, 'O relógio do despacho', 4),
  ('despacho', 2, 'Passar para o motoboy', 4),
  ('despacho', 3, 'Balcão cheio de sacolas', 6),
  ('delivery', 0, 'Antes da moto, a R.O.T.A.', 5),
  ('delivery', 1, 'No caminho', 4),
  ('delivery', 2, 'Na porta do cliente', 4),
  ('delivery', 3, 'Noite de chuva', 6),
  ('espeteiro', 0, 'Fogo na hora certa', 4),
  ('espeteiro', 1, 'Espeto nunca sai sozinho', 4),
  ('espeteiro', 2, 'Ponto, tempo e sabor', 5),
  ('espeteiro', 3, 'Sunset do Kong', 6)
on conflict (treino, fase) do update set nome = excluded.nome, perguntas = excluded.perguntas;

-- -------------------------------------------------------- funções internas
create or replace function public._treino_lista(p_aluno uuid)
returns table (treino text, extra boolean)
language sql stable security definer set search_path = public as $$
  select t.treino, bool_and(t.extra) from (
    select p.papel as treino, false as extra
      from treino_alunos a join pessoas p on p.id = a.pessoa_id
     where a.id = p_aluno and exists (select 1 from treino_fases f where f.treino = p.papel)
    union all
    select e.treino, true from treino_extras e where e.aluno_id = p_aluno
  ) t group by t.treino
$$;

-- Situação de um treino: 'nao' (nem começou), 'refazer' (falta passar em
-- alguma fase) ou 'ok'. A nota final só existe quando passou em todas.
create or replace function public._treino_situacao(p_aluno uuid, p_treino text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'situacao', case when count(*) filter (where r.melhor >= 70) = count(*) then 'ok'
                     when count(r.melhor) = 0 then 'nao' else 'refazer' end,
    'nota', case when count(*) filter (where r.melhor >= 70) = count(*) then round(avg(r.melhor)) end,
    'feitas', count(*) filter (where r.melhor >= 70), 'fases', count(*),
    'tentativas', coalesce(sum(r.tentativas), 0), 'feito_em', max(r.feito_em))
  from treino_fases f
  left join treino_resultados r
    on r.aluno_id = p_aluno and r.treino = f.treino and r.fase = f.fase and r.versao = f.versao
  where f.treino = p_treino
$$;

create or replace function public._treino_eu()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nome from perfis where id = auth.uid()), 'painel')
$$;

-- ------------------------------------------------- celular da equipe (link)
create or replace function public.treino_abrir(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a record;
begin
  select al.id, coalesce(p.nome, al.nome) as nome into a
    from treino_alunos al left join pessoas p on p.id = al.pessoa_id
   where al.token = p_token and al.ativo and (al.pessoa_id is null or p.ativo);
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'nome', split_part(trim(a.nome), ' ', 1),
    'treinos', coalesce((select jsonb_agg(jsonb_build_object('treino', l.treino,
        'notas', coalesce((select jsonb_object_agg(r.fase, r.melhor)
           from treino_resultados r join treino_fases f on f.treino = r.treino and f.fase = r.fase and f.versao = r.versao
          where r.aluno_id = a.id and r.treino = l.treino), '{}'::jsonb)) order by l.extra, l.treino)
      from _treino_lista(a.id) l), '[]'::jsonb));
end $$;

create or replace function public.treino_salvar(p_token text, p_treino text, p_fase int, p_acertos int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_aluno uuid; f record; n int; v_melhor int;
begin
  select al.id into v_aluno from treino_alunos al left join pessoas p on p.id = al.pessoa_id
   where al.token = p_token and al.ativo and (al.pessoa_id is null or p.ativo);
  if v_aluno is null or not exists (select 1 from _treino_lista(v_aluno) l where l.treino = p_treino) then
    return jsonb_build_object('ok', false, 'motivo', 'link');
  end if;
  select * into f from treino_fases where treino = p_treino and fase = p_fase;
  if not found or p_acertos is null or p_acertos < 0 or p_acertos > f.perguntas then
    return jsonb_build_object('ok', false, 'motivo', 'dados');
  end if;
  -- Uma fase abre a outra; quem já fez esta pode repetir.
  if p_fase > 0
     and not exists (select 1 from treino_resultados r join treino_fases x on x.treino = r.treino and x.fase = r.fase and x.versao = r.versao
                      where r.aluno_id = v_aluno and r.treino = p_treino and r.fase = p_fase - 1 and r.melhor >= 70)
     and not exists (select 1 from treino_resultados r where r.aluno_id = v_aluno and r.treino = p_treino and r.fase = p_fase) then
    return jsonb_build_object('ok', false, 'motivo', 'ordem');
  end if;
  n := round(100.0 * p_acertos / f.perguntas);
  insert into treino_resultados as r (aluno_id, treino, fase, versao, melhor, ultima)
  values (v_aluno, p_treino, p_fase, f.versao, n, n)
  on conflict (aluno_id, treino, fase) do update set
    melhor = case when r.versao = excluded.versao then greatest(r.melhor, excluded.melhor) else excluded.melhor end,
    versao = excluded.versao, ultima = excluded.ultima, tentativas = r.tentativas + 1, feito_em = now()
  returning r.melhor into v_melhor;
  return jsonb_build_object('ok', true, 'nota', n, 'melhor', v_melhor);
end $$;

-- ------------------------------------------------------------------ gestão
create or replace function public.treino_equipe()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_edita boolean := pode_editar('treinamentos');
begin
  if not pode_ver('treinamentos') then raise exception 'Sem permissão para ver os treinamentos.'; end if;
  -- Pessoa nova no cadastro ganha o link sozinha.
  insert into treino_alunos (pessoa_id)
  select p.id from pessoas p where p.ativo on conflict (pessoa_id) do nothing;
  return coalesce((select jsonb_agg(x.j order by x.nome) from (
    select coalesce(p.nome, a.nome) as nome, jsonb_build_object(
      'aluno_id', a.id, 'pessoa_id', a.pessoa_id, 'nome', coalesce(p.nome, a.nome),
      'papel', p.papel, 'vinculo', p.tipo_contrato,
      'telefone', case when v_edita then coalesce(p.telefone, a.telefone) end,
      'token', case when v_edita then a.token end,
      'treinos', coalesce((select jsonb_agg(_treino_situacao(a.id, l.treino) || jsonb_build_object('treino', l.treino, 'extra', l.extra) order by l.extra, l.treino)
                           from _treino_lista(a.id) l), '[]'::jsonb)) as j
    from treino_alunos a left join pessoas p on p.id = a.pessoa_id
    where a.ativo and (a.pessoa_id is null or p.ativo)) x), '[]'::jsonb);
end $$;

create or replace function public.treino_atribuir(p_aluno uuid, p_treino text, p_ligar boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('treinamentos') then raise exception 'Sem permissão para mudar treinos.'; end if;
  if not exists (select 1 from treino_fases where treino = p_treino) then raise exception 'Treino não existe.'; end if;
  if p_ligar then insert into treino_extras values (p_aluno, p_treino) on conflict do nothing;
  else delete from treino_extras where aluno_id = p_aluno and treino = p_treino; end if;
end $$;

-- Quem não está em Pessoas (motoboy de aplicativo, por exemplo).
create or replace function public.treino_incluir(p_nome text, p_telefone text, p_treino text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if not pode_editar('treinamentos') then raise exception 'Sem permissão para incluir.'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Escreva o nome.'; end if;
  if not exists (select 1 from treino_fases where treino = p_treino) then raise exception 'Treino não existe.'; end if;
  insert into treino_alunos (nome, telefone) values (trim(p_nome), nullif(trim(coalesce(p_telefone, '')), '')) returning id into v;
  insert into treino_extras values (v, p_treino);
  return v;
end $$;

create or replace function public.treino_tirar(p_aluno uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('treinamentos') then raise exception 'Sem permissão para tirar.'; end if;
  update treino_alunos set ativo = false where id = p_aluno and pessoa_id is null;
end $$;

-- Link vazou ou foi para o número errado: o antigo para de funcionar.
create or replace function public.treino_novo_link(p_aluno uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('treinamentos') then raise exception 'Sem permissão para trocar o link.'; end if;
  update treino_alunos set token = replace(gen_random_uuid()::text, '-', '') where id = p_aluno;
end $$;

create or replace function public.treino_regras()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not pode_ver('treinamentos') then raise exception 'Sem permissão para ver os treinamentos.'; end if;
  return (select jsonb_build_object('exigir_escala', exigir_escala, 'lembrar_ponto', lembrar_ponto) from treino_config where id = 1);
end $$;

create or replace function public.treino_mudar_regra(p_regra text, p_ligar boolean)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Só o administrador muda as regras.'; end if;
  if p_regra = 'exigir_escala' then update treino_config set exigir_escala = p_ligar where id = 1;
  elsif p_regra = 'lembrar_ponto' then update treino_config set lembrar_ponto = p_ligar where id = 1;
  else raise exception 'Regra não existe.'; end if;
end $$;

create or replace function public.treino_refazer(p_treino text, p_fase int)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Só o administrador pede para refazer.'; end if;
  update treino_fases set versao = versao + 1 where treino = p_treino and fase = p_fase;
end $$;

-- ------------------------------------------------------- escala e ponto
create or replace function public.treino_escala(p_de date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (pode_ver('gente.previsao') or pode_ver('treinamentos')) then raise exception 'Sem permissão para ver a escala.'; end if;
  return jsonb_build_object(
    'exigir', (select exigir_escala from treino_config where id = 1),
    'treinos', (select jsonb_agg(distinct treino) from treino_fases),
    'aprovados', coalesce((select jsonb_agg(a.pessoa_id || '|' || t.treino)
        from treino_alunos a cross join (select distinct treino from treino_fases) t
       where a.pessoa_id is not null and _treino_situacao(a.id, t.treino)->>'situacao' = 'ok'), '[]'::jsonb),
    'liberados', coalesce((select jsonb_object_agg(pessoa_id || '|' || dia, motivo || coalesce(' (' || por || ')', ''))
        from treino_liberacoes where dia between p_de and p_ate), '{}'::jsonb));
end $$;

create or replace function public.treino_liberar(p_pessoa uuid, p_dia date, p_motivo text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('gente.previsao') then raise exception 'Sem permissão para liberar.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  insert into treino_liberacoes (pessoa_id, dia, motivo, por) values (p_pessoa, p_dia, trim(p_motivo), _treino_eu())
  on conflict (pessoa_id, dia) do update set motivo = excluded.motivo, por = excluded.por, em = now();
end $$;

-- O tablet do ponto pergunta depois da batida. Devolve só sim ou não.
create or replace function public.treino_pendente(p_pessoa uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if not pode_ver('ponto.bater') then return false; end if;
  if not (select lembrar_ponto from treino_config where id = 1) then return false; end if;
  return exists (
    select 1 from pessoas p left join treino_alunos a on a.pessoa_id = p.id
     where p.id = p_pessoa and (
       (a.id is null and exists (select 1 from treino_fases f where f.treino = p.papel))
       or exists (select 1 from _treino_lista(a.id) l where _treino_situacao(a.id, l.treino)->>'situacao' <> 'ok')));
end $$;

-- ------------------------------------------------- quem pode chamar o quê
do $$ declare f record; begin
  for f in select oid::regprocedure s, proname n from pg_proc
           where pronamespace = 'public'::regnamespace and proname ~ '^_?treino_' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.n not like '\_%' then execute format('grant execute on function %s to authenticated', f.s); end if;
    -- O link da equipe abre sem login: só estas duas, e só com o token.
    if f.n in ('treino_abrir', 'treino_salvar') then execute format('grant execute on function %s to anon', f.s); end if;
  end loop;
end $$;

-- ------------------------------------------------------ card e permissões
insert into public.modulos (chave, nome, descricao)
values ('treinamentos', 'Treinamentos', 'O treino de cada setor, com quiz e nota, e quem ainda não fez.')
on conflict (chave) do nothing;

insert into public.cargo_permissoes (cargo_id, chave, nivel)
select c.id, 'treinamentos', 'editar' from public.cargos c
where c.nome in ('Administrador', 'Gerente', 'Subgerente')
on conflict (cargo_id, chave) do nothing;

notify pgrst, 'reload schema';

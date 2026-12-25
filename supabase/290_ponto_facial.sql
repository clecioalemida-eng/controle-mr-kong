-- ===== 290_ponto_facial.sql =====
-- Módulo Ponto: a equipe bate o ponto pelo rosto (ou PIN) no tablet, e as
-- horas caem sozinhas na Escala do dia (presencas_diarias).
--
-- Cole inteiro no SQL Editor do Supabase e clique em Run. Pode rodar de
-- novo sem estragar nada.
--
-- Decisões:
--   * O rosto guardado é uma lista de números, não dá para ler pela tela:
--     só as funções daqui comparam. O navegador nunca recebe os números.
--   * O horário é sempre o do servidor. Relógio do tablet não conta.
--   * A noite vale pelo dia em que abriu (corte às 05h). Quem esqueceu a
--     noite aberta e sai entre 05h e 08h ainda fecha a noite anterior.
--   * Dia com premiação já calculada está fechado: o ponto não mexe nele.
--   * Correção guarda o horário de antes, quem mudou, quando e por quê.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tabelas
create table if not exists public.ponto_cadastros (
  pessoa_id uuid primary key references public.pessoas(id) on delete cascade,
  pin_hash text,
  termo_em timestamptz,
  termo_por text,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.ponto_rostos (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  descritor double precision[] not null check (array_length(descritor, 1) = 128),
  criado_em timestamptz not null default now()
);
create index if not exists ponto_rostos_pessoa on public.ponto_rostos(pessoa_id);

create table if not exists public.ponto_batidas (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  dia date not null,
  tipo text not null check (tipo in ('entrada','saida_intervalo','volta','saida')),
  momento timestamptz not null default now(),
  metodo text not null check (metodo in ('rosto','pin','manual')),
  distancia numeric,
  foto text,
  conferida boolean not null default false,
  conferida_por text,
  criado_em timestamptz not null default now(),
  unique (pessoa_id, dia, tipo)
);
create index if not exists ponto_batidas_dia on public.ponto_batidas(dia);

create table if not exists public.ponto_correcoes (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  dia date not null,
  tipo text not null,
  antes timestamptz,
  depois timestamptz,
  motivo text not null,
  por text,
  em timestamptz not null default now()
);
create index if not exists ponto_correcoes_dia on public.ponto_correcoes(dia);

create table if not exists public.ponto_pin_falhas (em timestamptz not null default now(), usuario uuid);

-- Tudo trancado: sem regra de leitura, só as funções abaixo alcançam.
alter table public.ponto_cadastros  enable row level security;
alter table public.ponto_rostos     enable row level security;
alter table public.ponto_batidas    enable row level security;
alter table public.ponto_correcoes  enable row level security;
alter table public.ponto_pin_falhas enable row level security;
revoke all on public.ponto_cadastros, public.ponto_rostos, public.ponto_batidas,
  public.ponto_correcoes, public.ponto_pin_falhas from anon, authenticated;

-- ---------------------------------------------------------- fotos (bucket)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ponto-fotos', 'ponto-fotos', false, 300000, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists "ponto envia foto" on storage.objects;
create policy "ponto envia foto" on storage.objects for insert to authenticated
  with check (bucket_id = 'ponto-fotos' and public.pode_ver('ponto.bater'));
drop policy if exists "ponto le foto" on storage.objects;
create policy "ponto le foto" on storage.objects for select to authenticated
  using (bucket_id = 'ponto-fotos' and public.pode_ver('ponto.registros'));

-- ------------------------------------------------------- funções internas
create or replace function public._ponto_quem()
returns text language sql stable security definer set search_path = public as $$
  select nome from perfis where id = auth.uid();
$$;

-- Em que noite esta batida cai.
create or replace function public._ponto_noite(p_pessoa uuid)
returns date language plpgsql stable security definer set search_path = public as $$
declare v_dia date := crm_dia_operacional(now());
begin
  if (now() at time zone 'America/Sao_Paulo')::time between '05:00' and '08:00'
     and exists (select 1 from ponto_batidas where pessoa_id = p_pessoa and dia = v_dia - 1 and tipo = 'entrada')
     and not exists (select 1 from ponto_batidas where pessoa_id = p_pessoa and dia = v_dia - 1 and tipo = 'saida')
  then return v_dia - 1; end if;
  return v_dia;
end $$;

-- Quem é esse rosto (ou esse PIN)? Só entre pessoas ativas.
-- 0.50 é mais rígido que o usual (0.60): melhor pedir o PIN do que
-- confundir duas pessoas. E o segundo colocado precisa estar longe.
create or replace function public._ponto_achar(p_descritor double precision[], p_pin text,
  out pessoa uuid, out distancia numeric, out motivo text)
language plpgsql volatile security definer set search_path = public, extensions as $$
declare r record; v_seg numeric;
begin
  if p_pin is not null then
    if (select count(*) from ponto_pin_falhas where em > now() - interval '5 minutes'
          and usuario is not distinct from auth.uid()) >= 8 then
      motivo := 'pin_bloqueado'; return;
    end if;
    select c.pessoa_id into pessoa from ponto_cadastros c join pessoas p on p.id = c.pessoa_id
      where p.ativo and c.pin_hash is not null and c.pin_hash = crypt(p_pin, c.pin_hash) limit 1;
    if pessoa is null then
      insert into ponto_pin_falhas(usuario) values (auth.uid());
      delete from ponto_pin_falhas where em < now() - interval '1 day';
      motivo := 'pin_errado';
    end if;
    return;
  end if;
  if p_descritor is null or array_length(p_descritor, 1) is distinct from 128 then
    motivo := 'rosto_invalido'; return;
  end if;
  for r in
    select x.pessoa_id, min(x.d) d from (
      select f.pessoa_id, (select sqrt(sum((a - b) ^ 2)) from unnest(f.descritor, p_descritor) u(a, b)) d
      from ponto_rostos f join pessoas p on p.id = f.pessoa_id
      join ponto_cadastros c on c.pessoa_id = f.pessoa_id
      where p.ativo and c.termo_em is not null) x
    group by 1 order by 2 limit 2
  loop
    if pessoa is null then pessoa := r.pessoa_id; distancia := r.d; else v_seg := r.d; end if;
  end loop;
  if pessoa is null or distancia > 0.50 or (v_seg is not null and v_seg - distancia < 0.04) then
    pessoa := null; motivo := 'nao_reconhecido';
  end if;
end $$;

-- Retrato da noite de uma pessoa.
create or replace function public._ponto_estado(p_pessoa uuid, p_dia date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e timestamptz; si timestamptz; v timestamptz; s timestamptz; v_int int; v_min int; v_prox text; v_nome text; v_papel text;
begin
  select nome, papel into v_nome, v_papel from pessoas where id = p_pessoa;
  select date_trunc('minute', max(momento) filter (where tipo = 'entrada')),
         date_trunc('minute', max(momento) filter (where tipo = 'saida_intervalo')),
         date_trunc('minute', max(momento) filter (where tipo = 'volta')),
         date_trunc('minute', max(momento) filter (where tipo = 'saida'))
    into e, si, v, s from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia;
  if si is not null and v is not null then v_int := extract(epoch from v - si) / 60; end if;
  if e is not null and s is not null and (si is null) = (v is null) then
    v_min := greatest(0, extract(epoch from s - e) / 60 - coalesce(v_int, 0));
  end if;
  v_prox := case when s is not null then null when e is null then 'entrada' when si is null then 'saida_intervalo'
                 when v is null then 'volta' else 'saida' end;
  return jsonb_build_object('pessoa_id', p_pessoa, 'nome', v_nome, 'papel', v_papel, 'dia', p_dia,
    'entrada', to_char(e at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'saida_intervalo', to_char(si at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'volta', to_char(v at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'saida', to_char(s at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'intervalo_min', v_int, 'trabalhado_min', v_min, 'proxima', v_prox);
end $$;

-- Leva o ponto para a Escala do dia. Devolve o que aconteceu.
create or replace function public._ponto_para_escala(p_pessoa uuid, p_dia date)
returns text language plpgsql volatile security definer set search_path = public as $$
declare x jsonb := _ponto_estado(p_pessoa, p_dia); v_horas numeric;
begin
  if exists (select 1 from premiacoes_diarias where dia = p_dia) then return 'dia_fechado'; end if;
  if (x->>'trabalhado_min') is null then
    -- Voltou a ficar incompleto (correção): não deixa hora velha valendo.
    update presencas_diarias set hora_saida = null, horas_trabalhadas = 0, peso = 0
      where pessoa_id = p_pessoa and dia = p_dia
        and exists (select 1 from ponto_correcoes c where c.pessoa_id = p_pessoa and c.dia = p_dia);
    return 'incompleto';
  end if;
  v_horas := round((x->>'trabalhado_min')::numeric / 60, 2);
  insert into presencas_diarias (pessoa_id, dia, peso, horas_trabalhadas, hora_entrada, hora_saida, intervalo_minutos, papel_no_dia)
  values (p_pessoa, p_dia, v_horas / 8, v_horas, (x->>'entrada')::time, (x->>'saida')::time,
          coalesce((x->>'intervalo_min')::int, 0),
          (select papel_no_dia from previsoes_escala where pessoa_id = p_pessoa and dia = p_dia limit 1))
  on conflict (pessoa_id, dia) do update set peso = excluded.peso, horas_trabalhadas = excluded.horas_trabalhadas,
    hora_entrada = excluded.hora_entrada, hora_saida = excluded.hora_saida, intervalo_minutos = excluded.intervalo_minutos;
  return 'lancado';
end $$;

-- ------------------------------------------------------- tela Bater ponto
create or replace function public.ponto_identificar(p_descritor double precision[] default null, p_pin text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a record;
begin
  if not pode_ver('ponto.bater') then raise exception 'Sem permissão para bater ponto.'; end if;
  select * into a from _ponto_achar(p_descritor, p_pin);
  if a.pessoa is null then return jsonb_build_object('ok', false, 'motivo', coalesce(a.motivo, 'nao_reconhecido')); end if;
  return jsonb_build_object('ok', true) || _ponto_estado(a.pessoa, _ponto_noite(a.pessoa));
end $$;

-- Confere o rosto/PIN DE NOVO: a tela não consegue bater por outra pessoa.
create or replace function public.ponto_registrar(p_pessoa uuid, p_tipo text,
  p_descritor double precision[] default null, p_pin text default null, p_foto text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a record; v_dia date; x jsonb; v_prox text;
begin
  if not pode_ver('ponto.bater') then raise exception 'Sem permissão para bater ponto.'; end if;
  select * into a from _ponto_achar(p_descritor, p_pin);
  if a.pessoa is null or a.pessoa <> p_pessoa then
    return jsonb_build_object('ok', false, 'motivo', coalesce(a.motivo, 'nao_reconhecido'));
  end if;
  perform pg_advisory_xact_lock(hashtext('ponto' || p_pessoa::text));
  v_dia := _ponto_noite(p_pessoa);
  x := _ponto_estado(p_pessoa, v_dia);
  v_prox := x->>'proxima';
  if v_prox is null then return jsonb_build_object('ok', false, 'motivo', 'completo') || x; end if;
  -- A única troca permitida é ir embora sem fazer intervalo.
  if p_tipo is distinct from v_prox and not (v_prox = 'saida_intervalo' and p_tipo = 'saida') then
    return jsonb_build_object('ok', false, 'motivo', 'fora_de_ordem') || x;
  end if;
  if exists (select 1 from ponto_batidas where pessoa_id = p_pessoa and momento > now() - interval '1 minute' and metodo <> 'manual') then
    return jsonb_build_object('ok', false, 'motivo', 'agora_mesmo') || x;
  end if;
  insert into ponto_batidas (pessoa_id, dia, tipo, metodo, distancia, foto)
  values (p_pessoa, v_dia, p_tipo, case when p_pin is not null then 'pin' else 'rosto' end, a.distancia, p_foto);
  return jsonb_build_object('ok', true, 'tipo', p_tipo, 'escala', _ponto_para_escala(p_pessoa, v_dia))
         || _ponto_estado(p_pessoa, v_dia);
end $$;

-- --------------------------------------------------------- tela Registros
-- Também é lida pela Escala do dia (Gente e Gestão).
create or replace function public.ponto_do_dia(p_dia date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (pode_ver('ponto.registros') or pode_ver('gente.escala')) then raise exception 'Sem permissão para ver o ponto.'; end if;
  return coalesce((
    select jsonb_agg(_ponto_estado(q.pessoa_id, p_dia) || jsonb_build_object(
      'fechado', exists (select 1 from premiacoes_diarias where dia = p_dia),
      'batidas', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'tipo', b.tipo, 'metodo', b.metodo, 'foto', b.foto,
                    'conferida', b.conferida,
                    'hora', to_char(b.momento at time zone 'America/Sao_Paulo', 'HH24:MI')) order by b.momento), '[]')
                  from ponto_batidas b where b.pessoa_id = q.pessoa_id and b.dia = p_dia),
      'correcoes', (select coalesce(jsonb_agg(jsonb_build_object('tipo', c.tipo, 'motivo', c.motivo, 'por', c.por,
                    'antes', to_char(c.antes at time zone 'America/Sao_Paulo', 'HH24:MI'),
                    'depois', to_char(c.depois at time zone 'America/Sao_Paulo', 'HH24:MI'),
                    'em', to_char(c.em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')) order by c.em), '[]')
                  from ponto_correcoes c where c.pessoa_id = q.pessoa_id and c.dia = p_dia)))
    from (select pessoa_id from ponto_batidas where dia = p_dia
          union select pessoa_id from ponto_correcoes where dia = p_dia) q), '[]');
end $$;

-- p_hora nula apaga a batida. Hora antes das 10h é madrugada do dia seguinte.
create or replace function public.ponto_corrigir(p_pessoa uuid, p_dia date, p_tipo text, p_hora time, p_motivo text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_antes timestamptz; v_novo timestamptz; t timestamptz; v_ult timestamptz; r text;
begin
  if not pode_editar('ponto.registros') then raise exception 'Sem permissão para corrigir o ponto.'; end if;
  if p_tipo not in ('entrada','saida_intervalo','volta','saida') then raise exception 'Batida desconhecida.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo da correção.'; end if;
  if exists (select 1 from premiacoes_diarias where dia = p_dia) then
    raise exception 'Este dia já foi fechado na Escala do dia. Corrija o horário por lá.';
  end if;
  perform pg_advisory_xact_lock(hashtext('ponto' || p_pessoa::text));
  select momento into v_antes from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia and tipo = p_tipo;
  if p_hora is null then
    delete from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia and tipo = p_tipo;
  else
    v_novo := ((p_dia + case when p_hora < '10:00' then 1 else 0 end) + p_hora) at time zone 'America/Sao_Paulo';
    if v_novo > now() then raise exception 'Esse horário ainda não chegou.'; end if;
    insert into ponto_batidas (pessoa_id, dia, tipo, momento, metodo, conferida, conferida_por)
    values (p_pessoa, p_dia, p_tipo, v_novo, 'manual', true, _ponto_quem())
    on conflict (pessoa_id, dia, tipo) do update set momento = excluded.momento, metodo = 'manual',
      conferida = true, conferida_por = excluded.conferida_por;
    foreach r in array array['entrada','saida_intervalo','volta','saida'] loop
      select date_trunc('minute', momento) into t from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia and tipo = r;
      if t is not null then
        if v_ult is not null and t < v_ult then raise exception 'Os horários ficaram fora de ordem. Confira a entrada, o intervalo e a saída.'; end if;
        v_ult := t;
      end if;
    end loop;
  end if;
  insert into ponto_correcoes (pessoa_id, dia, tipo, antes, depois, motivo, por)
  values (p_pessoa, p_dia, p_tipo, v_antes, v_novo, trim(p_motivo), _ponto_quem());
  return jsonb_build_object('escala', _ponto_para_escala(p_pessoa, p_dia)) || _ponto_estado(p_pessoa, p_dia);
end $$;

create or replace function public.ponto_conferir(p_batida uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('ponto.registros') then raise exception 'Sem permissão para conferir o ponto.'; end if;
  update ponto_batidas set conferida = true, conferida_por = _ponto_quem() where id = p_batida;
end $$;

-- ------------------------------------------------------------ tela Rostos
create or replace function public.ponto_pessoas()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (pode_ver('ponto.rostos') or pode_ver('ponto.registros')) then raise exception 'Sem permissão para ver os cadastros do ponto.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', p.nome, 'papel', p.papel,
      'fotos', (select count(*) from ponto_rostos f where f.pessoa_id = p.id),
      'tem_pin', c.pin_hash is not null, 'termo_em', c.termo_em) order by p.nome)
    from pessoas p left join ponto_cadastros c on c.pessoa_id = p.id where p.ativo), '[]');
end $$;

-- p_descritores: lista de listas de 128 números. Vazia = só muda o PIN.
create or replace function public.ponto_salvar_cadastro(p_pessoa uuid, p_descritores jsonb, p_pin text, p_termo boolean)
returns void language plpgsql volatile security definer set search_path = public, extensions as $$
declare d jsonb; v double precision[]; v_nome text; v_tem boolean := jsonb_array_length(coalesce(p_descritores, '[]')) > 0;
begin
  if not pode_editar('ponto.rostos') then raise exception 'Sem permissão para cadastrar rosto.'; end if;
  if v_tem and not coalesce(p_termo, false) then raise exception 'Para usar o rosto, a pessoa precisa assinar o termo. Sem ele, cadastre só o PIN.'; end if;
  if p_pin is null and not exists (select 1 from ponto_cadastros where pessoa_id = p_pessoa and pin_hash is not null) then
    raise exception 'Crie um PIN de 4 números.';
  end if;
  if p_pin is not null then
    if p_pin !~ '^[0-9]{4}$' then raise exception 'O PIN precisa ter 4 números.'; end if;
    if exists (select 1 from ponto_cadastros where pessoa_id <> p_pessoa and pin_hash is not null and pin_hash = crypt(p_pin, pin_hash)) then
      raise exception 'Esse PIN não pode ser usado. Escolha outro.';
    end if;
  end if;
  insert into ponto_cadastros (pessoa_id, pin_hash) values (p_pessoa, case when p_pin is not null then crypt(p_pin, gen_salt('bf', 6)) end)
  on conflict (pessoa_id) do update set pin_hash = coalesce(excluded.pin_hash, ponto_cadastros.pin_hash), atualizado_em = now();
  if v_tem then
    update ponto_cadastros set termo_em = now(), termo_por = _ponto_quem() where pessoa_id = p_pessoa;
    delete from ponto_rostos where pessoa_id = p_pessoa;
    for d in select * from jsonb_array_elements(p_descritores) loop
      select array_agg(x::double precision order by o) into v from jsonb_array_elements_text(d) with ordinality t(x, o);
      select p.nome into v_nome from ponto_rostos f join pessoas p on p.id = f.pessoa_id
        where f.pessoa_id <> p_pessoa and (select sqrt(sum((a - b) ^ 2)) from unnest(f.descritor, v) u(a, b)) < 0.40 limit 1;
      if v_nome is not null then raise exception 'Este rosto já está cadastrado para %.', v_nome; end if;
      insert into ponto_rostos (pessoa_id, descritor) values (p_pessoa, v);
    end loop;
  end if;
end $$;

-- Apaga o rosto (a pessoa pediu, ou saiu da casa). O PIN continua.
create or replace function public.ponto_apagar_rosto(p_pessoa uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not pode_editar('ponto.rostos') then raise exception 'Sem permissão para apagar rosto.'; end if;
  delete from ponto_rostos where pessoa_id = p_pessoa;
  update ponto_cadastros set termo_em = null, termo_por = null, atualizado_em = now() where pessoa_id = p_pessoa;
end $$;

-- ------------------------------------------------- quem pode chamar o quê
do $$ declare f record; begin
  for f in select oid::regprocedure s, proname n from pg_proc
           where pronamespace = 'public'::regnamespace and proname ~ '^_?ponto_' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.n like 'ponto\_%' then execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
end $$;

-- ------------------------------------------------------ card e permissões
insert into public.modulos (chave, nome, descricao)
values ('ponto', 'Ponto', 'Bater ponto pelo rosto, registros do dia e cadastro de rostos.')
on conflict (chave) do nothing;

-- Cargo só para a conta que fica aberta no tablet: não vê mais nada.
insert into public.cargos (nome, descricao)
values ('Tablet do ponto', 'Conta que fica aberta no tablet. Só bate ponto.')
on conflict (nome) do nothing;
insert into public.cargo_permissoes (cargo_id, chave, nivel)
select c.id, k.chave, k.nivel from public.cargos c
join (values ('Tablet do ponto', 'ponto.bater', 'editar'),
             ('Administrador', 'ponto.bater', 'editar'), ('Administrador', 'ponto.registros', 'editar'), ('Administrador', 'ponto.rostos', 'editar'),
             ('Gerente', 'ponto.bater', 'editar'), ('Gerente', 'ponto.registros', 'editar'), ('Gerente', 'ponto.rostos', 'editar')
     ) k(cargo, chave, nivel) on k.cargo = c.nome
on conflict (cargo_id, chave) do nothing;

notify pgrst, 'reload schema';

-- ===== 291_ponto_conferencia_pin.sql =====
-- Ponto › Conferência: quem bateu com PIN, e se era mesmo a pessoa.
--
-- Cole inteiro no SQL Editor do Supabase e clique em Run, ANTES de subir
-- os arquivos no GitHub. Pode rodar de novo sem estragar nada.
-- Precisa da 290 já instalada.
--
-- Quando a batida é por PIN, a câmera também olha quem está na frente. O
-- banco compara com o rosto cadastrado do DONO do PIN e guarda só o
-- resultado. A batida sempre vale: o painel avisa, quem anula é gente.
--
-- Quem é avisado e confere: SÓ Clécio e Cristiane (financeiro), pela lista
-- ponto_administrativo. Não é "todo administrador" de propósito, e a
-- gerente não vê a Conferência.

alter table public.ponto_batidas add column if not exists situacao text;
alter table public.ponto_batidas add column if not exists situacao_distancia numeric;
-- Como foi batido de verdade. A correção muda `metodo` para manual; isto fica.
alter table public.ponto_batidas add column if not exists metodo_batida text;
update public.ponto_batidas set metodo_batida = metodo where metodo_batida is null and metodo <> 'manual';

create table if not exists public.ponto_anuladas (
  id uuid primary key,
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  dia date not null,
  tipo text not null,
  momento timestamptz not null,
  situacao text,
  foto text,
  anulada_por text,
  anulada_em timestamptz not null default now()
);
create index if not exists ponto_anuladas_dia on public.ponto_anuladas(dia);
alter table public.ponto_anuladas enable row level security;
revoke all on public.ponto_anuladas from anon, authenticated;

create table if not exists public.ponto_administrativo (
  perfil_id uuid primary key references public.perfis(id) on delete cascade
);
alter table public.ponto_administrativo enable row level security;
revoke all on public.ponto_administrativo from anon, authenticated;
insert into public.ponto_administrativo (perfil_id)
select id from public.perfis where id in (
  '5e778200-6a50-4ad9-bf48-b11b1b235dda',  -- Clécio
  '333074a8-a118-4be4-bdd6-7c42ec73b8e9')  -- Cristiane
on conflict do nothing;

create or replace function public._ponto_adm()
returns boolean language sql stable security definer set search_path = public as $$
  select esta_aprovado() and exists (select 1 from ponto_administrativo where perfil_id = auth.uid());
$$;

-- A próxima batida agora é a seguinte à ÚLTIMA que existe. Antes, anular a
-- entrada faria o tablet pedir "entrada" de novo no fim da noite.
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
  v_prox := case when s is not null then null when v is not null then 'saida' when si is not null then 'volta'
                 when e is not null then 'saida_intervalo' else 'entrada' end;
  return jsonb_build_object('pessoa_id', p_pessoa, 'nome', v_nome, 'papel', v_papel, 'dia', p_dia,
    'entrada', to_char(e at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'saida_intervalo', to_char(si at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'volta', to_char(v at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'saida', to_char(s at time zone 'America/Sao_Paulo', 'HH24:MI'),
    'intervalo_min', v_int, 'trabalhado_min', v_min, 'proxima', v_prox);
end $$;

create or replace function public._ponto_para_escala(p_pessoa uuid, p_dia date)
returns text language plpgsql volatile security definer set search_path = public as $$
declare x jsonb := _ponto_estado(p_pessoa, p_dia); v_horas numeric;
begin
  if exists (select 1 from premiacoes_diarias where dia = p_dia) then return 'dia_fechado'; end if;
  if (x->>'trabalhado_min') is null then
    -- Voltou a ficar incompleto (correção ou anulação): não deixa hora velha valendo.
    update presencas_diarias set hora_entrada = (x->>'entrada')::time, hora_saida = null, horas_trabalhadas = 0, peso = 0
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

-- Quem usou o PIN é o dono dele?
create or replace function public._ponto_comparar(p_pessoa uuid, p_descritor double precision[], p_visto text,
  out situacao text, out distancia numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from ponto_rostos where pessoa_id = p_pessoa) then situacao := 'sem_cadastro'; return; end if;
  if p_descritor is null or array_length(p_descritor, 1) is distinct from 128 then
    situacao := case when p_visto in ('varios', 'sem_camera') then p_visto else 'sem_rosto' end; return;
  end if;
  select min((select sqrt(sum((a - b) ^ 2)) from unnest(f.descritor, p_descritor) u(a, b))) into distancia
    from ponto_rostos f where f.pessoa_id = p_pessoa;
  -- Um pouco mais tolerante que o reconhecimento (0.50): aqui o erro ruim
  -- é acusar quem está certo.
  situacao := case when distancia <= 0.55 then 'confere' else 'nao_confere' end;
end $$;

-- Ganha p_visto (o que a câmera viu quando não achou um rosto). A versão
-- antiga sai, para não ficarem duas com o mesmo nome.
drop function if exists public.ponto_registrar(uuid, text, double precision[], text, text);
create or replace function public.ponto_registrar(p_pessoa uuid, p_tipo text,
  p_descritor double precision[] default null, p_pin text default null, p_foto text default null, p_visto text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare a record; c record; v_dia date; x jsonb; v_prox text; v_met text := case when p_pin is not null then 'pin' else 'rosto' end;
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
  if p_tipo is distinct from v_prox and not (v_prox = 'saida_intervalo' and p_tipo = 'saida') then
    return jsonb_build_object('ok', false, 'motivo', 'fora_de_ordem') || x;
  end if;
  if exists (select 1 from ponto_batidas where pessoa_id = p_pessoa and momento > now() - interval '1 minute' and metodo <> 'manual') then
    return jsonb_build_object('ok', false, 'motivo', 'agora_mesmo') || x;
  end if;
  if v_met = 'pin' then select * into c from _ponto_comparar(p_pessoa, p_descritor, p_visto);
  else select null::text situacao, null::numeric distancia into c; end if;
  insert into ponto_batidas (pessoa_id, dia, tipo, metodo, metodo_batida, distancia, foto, situacao, situacao_distancia, conferida, conferida_por)
  values (p_pessoa, v_dia, p_tipo, v_met, v_met, a.distancia, p_foto, c.situacao, c.distancia,
          coalesce(c.situacao = 'confere', false), case when c.situacao = 'confere' then 'Painel' end);
  -- A tela do tablet não fica sabendo do resultado: quem emprestou o PIN
  -- não precisa descobrir como o painel percebeu.
  return jsonb_build_object('ok', true, 'tipo', p_tipo, 'escala', _ponto_para_escala(p_pessoa, v_dia))
         || _ponto_estado(p_pessoa, v_dia);
end $$;

-- --------------------------------------------------------- aba Conferência
create or replace function public.ponto_a_conferir()
returns int language plpgsql stable security definer set search_path = public as $$
begin
  -- Nulo = esta pessoa não participa da Conferência (a tela esconde a aba).
  if not _ponto_adm() then return null; end if;
  return (select count(*) from ponto_batidas where metodo_batida = 'pin' and not conferida);
end $$;

-- Pendências de qualquer dia, e o resumo do mês de p_mes.
create or replace function public.ponto_conferencia(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d1 date := date_trunc('month', p_mes)::date; d2 date := (date_trunc('month', p_mes) + interval '1 month')::date;
begin
  if not _ponto_adm() then raise exception 'A conferência do PIN é só do administrativo.'; end if;
  return jsonb_build_object(
    'pendentes', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'nome', p.nome, 'papel', p.papel, 'dia', b.dia, 'tipo', b.tipo,
        'hora', to_char(b.momento at time zone 'America/Sao_Paulo', 'HH24:MI'), 'foto', b.foto, 'situacao', b.situacao,
        'fechado', exists (select 1 from premiacoes_diarias z where z.dia = b.dia))
        order by (b.situacao is distinct from 'nao_confere'), b.momento desc), '[]')
      from ponto_batidas b join pessoas p on p.id = b.pessoa_id where b.metodo_batida = 'pin' and not b.conferida),
    'resumo', (select coalesce(jsonb_agg(to_jsonb(r) order by r.nao_confere desc, r.pin desc, r.nome), '[]') from (
        select p.nome, p.papel, count(*) batidas, count(*) filter (where q.met = 'rosto') rosto,
               count(*) filter (where q.met = 'pin') pin, count(*) filter (where q.ruim) nao_confere
        from (select pessoa_id, metodo_batida met, (situacao = 'nao_confere' and not conferida) ruim
                from ponto_batidas where dia >= d1 and dia < d2 and metodo_batida is not null
              union all select pessoa_id, 'pin', true from ponto_anuladas where dia >= d1 and dia < d2) q
        join pessoas p on p.id = q.pessoa_id group by p.id, p.nome, p.papel) r),
    'anuladas', (select coalesce(jsonb_agg(jsonb_build_object('nome', p.nome, 'dia', n.dia, 'tipo', n.tipo, 'foto', n.foto,
        'hora', to_char(n.momento at time zone 'America/Sao_Paulo', 'HH24:MI'), 'por', n.anulada_por,
        'em', to_char(n.anulada_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')) order by n.momento desc), '[]')
      from ponto_anuladas n join pessoas p on p.id = n.pessoa_id where n.dia >= d1 and n.dia < d2));
end $$;

-- Não era a pessoa: tira do cálculo, mas guarda a foto e quem anulou.
create or replace function public.ponto_anular(p_batida uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare b record;
begin
  if not _ponto_adm() then raise exception 'Só o administrativo anula batida.'; end if;
  select * into b from ponto_batidas where id = p_batida;
  if b.id is null then raise exception 'Essa batida já foi anulada ou apagada.'; end if;
  if b.metodo_batida is distinct from 'pin' then raise exception 'Só batida por PIN é anulada aqui. Use Registros › Corrigir horário.'; end if;
  if exists (select 1 from premiacoes_diarias where dia = b.dia) then
    raise exception 'Este dia já foi fechado na Escala do dia. Corrija o horário por lá.';
  end if;
  perform pg_advisory_xact_lock(hashtext('ponto' || b.pessoa_id::text));
  insert into ponto_anuladas (id, pessoa_id, dia, tipo, momento, situacao, foto, anulada_por)
  values (b.id, b.pessoa_id, b.dia, b.tipo, b.momento, b.situacao, b.foto, _ponto_quem());
  insert into ponto_correcoes (pessoa_id, dia, tipo, antes, depois, motivo, por)
  values (b.pessoa_id, b.dia, b.tipo, b.momento, null, 'Anulada pelo administrativo', _ponto_quem());
  delete from ponto_batidas where id = b.id;
  perform _ponto_para_escala(b.pessoa_id, b.dia);
end $$;

create or replace function public.ponto_conferir(p_batida uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not _ponto_adm() then raise exception 'A conferência do PIN é só do administrativo.'; end if;
  update ponto_batidas set conferida = true, conferida_por = _ponto_quem() where id = p_batida;
end $$;

-- Corrigir o horário não pode dar a batida por conferida, e apagar não
-- pode sumir com uma batida por PIN que o administrativo ainda não viu.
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
    if not _ponto_adm() and exists (select 1 from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia and tipo = p_tipo
         and metodo_batida = 'pin' and not conferida) then
      raise exception 'Batida por PIN só pode ser apagada pelo administrativo.';
    end if;
    delete from ponto_batidas where pessoa_id = p_pessoa and dia = p_dia and tipo = p_tipo;
  else
    v_novo := ((p_dia + case when p_hora < '10:00' then 1 else 0 end) + p_hora) at time zone 'America/Sao_Paulo';
    if v_novo > now() then raise exception 'Esse horário ainda não chegou.'; end if;
    insert into ponto_batidas (pessoa_id, dia, tipo, momento, metodo, conferida, conferida_por)
    values (p_pessoa, p_dia, p_tipo, v_novo, 'manual', true, _ponto_quem())
    on conflict (pessoa_id, dia, tipo) do update set momento = excluded.momento, metodo = 'manual';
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

do $$ declare f record; begin
  for f in select oid::regprocedure s, proname n from pg_proc
           where pronamespace = 'public'::regnamespace and proname ~ '^_?ponto_' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.n like 'ponto\_%' then execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

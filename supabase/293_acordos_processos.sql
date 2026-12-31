-- 293_acordos_processos.sql
-- Contas a pagar → aba "Acordos e processos": negociação de dívida e
-- processo parcelado, com o contrato guardado na ficha.
-- As parcelas são linhas normais de contas_pagar, ligadas por acordo_id:
-- pagar na lista ou na ficha é a mesma coisa.
-- Só acrescenta: não altera nenhuma conta já lançada.

create table if not exists public.acordos (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null check (tipo in ('divida', 'processo')),
  credor          text not null check (length(trim(credor)) > 0),
  descricao       text,
  numero_processo text,
  data_acordo     date,
  valor_original  numeric check (valor_original is null or valor_original >= 0),
  regra_atraso    text,   -- multa, juros e o que acontece se quebrar o acordo
  observacao      text,
  criado_em       timestamptz not null default now(),
  criado_por      uuid references auth.users(id)
);

create table if not exists public.acordo_anexos (
  id         uuid primary key default gen_random_uuid(),
  acordo_id  uuid not null references public.acordos(id) on delete cascade,
  caminho    text not null unique,
  nome       text not null,
  criado_em  timestamptz not null default now(),
  criado_por uuid default auth.uid() references auth.users(id)
);
create index if not exists acordo_anexos_acordo_idx on public.acordo_anexos (acordo_id);

alter table public.contas_pagar
  add column if not exists acordo_id uuid references public.acordos(id) on delete restrict;
create index if not exists contas_pagar_acordo_idx
  on public.contas_pagar (acordo_id) where acordo_id is not null;

alter table public.acordos enable row level security;
alter table public.acordo_anexos enable row level security;
revoke all on public.acordos, public.acordo_anexos from anon;
grant select, insert, update, delete on public.acordos, public.acordo_anexos to authenticated;

drop policy if exists acordos_ver on public.acordos;
create policy acordos_ver on public.acordos for select to authenticated
  using (public.pode_ver('financeiro.contaspagar'));
-- criar e excluir só pelas funções abaixo
drop policy if exists acordos_editar on public.acordos;
create policy acordos_editar on public.acordos for update to authenticated
  using (public.pode_editar('financeiro.contaspagar'))
  with check (public.pode_editar('financeiro.contaspagar'));

drop policy if exists acordo_anexos_ver on public.acordo_anexos;
create policy acordo_anexos_ver on public.acordo_anexos for select to authenticated
  using (public.pode_ver('financeiro.contaspagar'));
drop policy if exists acordo_anexos_incluir on public.acordo_anexos;
create policy acordo_anexos_incluir on public.acordo_anexos for insert to authenticated
  with check (public.pode_editar('financeiro.contaspagar'));
drop policy if exists acordo_anexos_apagar on public.acordo_anexos;
create policy acordo_anexos_apagar on public.acordo_anexos for delete to authenticated
  using (public.pode_editar('financeiro.contaspagar'));

-- Pasta fechada dos contratos (até 50 MB por arquivo)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('acordos', 'acordos', false, 52428800,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists acordos_arquivo_ver on storage.objects;
create policy acordos_arquivo_ver on storage.objects for select to authenticated
  using (bucket_id = 'acordos' and public.pode_ver('financeiro.contaspagar'));
drop policy if exists acordos_arquivo_enviar on storage.objects;
create policy acordos_arquivo_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'acordos' and public.pode_editar('financeiro.contaspagar'));
drop policy if exists acordos_arquivo_apagar on storage.objects;
create policy acordos_arquivo_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'acordos' and public.pode_editar('financeiro.contaspagar'));

-- Cria a ficha e todas as parcelas juntas: ou entra tudo, ou nada.
-- p_parcelas: [{ "vencimento": "2027-01-10", "valor": 1500, "paga": false }]
create or replace function public.criar_acordo(p_acordo jsonb, p_parcelas jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_total integer;
  v_plano text := coalesce(nullif(p_acordo->>'plano_conta', ''), '0.3');
  v_credor text := trim(coalesce(p_acordo->>'credor', ''));
begin
  if not public.pode_editar('financeiro.contaspagar') then
    raise exception 'Seu acesso não deixa lançar acordos.';
  end if;
  if v_credor = '' then raise exception 'Informe para quem é a dívida.'; end if;
  if p_parcelas is null or jsonb_typeof(p_parcelas) <> 'array' or jsonb_array_length(p_parcelas) = 0 then
    raise exception 'Informe as parcelas.';
  end if;
  v_total := jsonb_array_length(p_parcelas);
  if v_total > 240 then raise exception 'São parcelas demais. Confira a quantidade.'; end if;
  if exists (select 1 from jsonb_array_elements(p_parcelas) x
              where coalesce((x->>'valor')::numeric, 0) <= 0 or nullif(x->>'vencimento', '') is null) then
    raise exception 'Toda parcela precisa de valor e vencimento.';
  end if;

  insert into public.acordos (tipo, credor, descricao, numero_processo, data_acordo,
                              valor_original, regra_atraso, observacao, criado_por)
  values (p_acordo->>'tipo', v_credor,
          nullif(trim(p_acordo->>'descricao'), ''), nullif(trim(p_acordo->>'numero_processo'), ''),
          nullif(p_acordo->>'data_acordo', '')::date, nullif(p_acordo->>'valor_original', '')::numeric,
          nullif(trim(p_acordo->>'regra_atraso'), ''), nullif(trim(p_acordo->>'observacao'), ''), auth.uid())
  returning id into v_id;

  insert into public.contas_pagar (acordo_id, fornecedor_nome, descricao, valor_total, valor_pago, status,
                                   data_vencimento, competencia, parcela, parcelas_total,
                                   forma_pagamento, centro_custo, plano_conta, criado_por)
  select v_id, v_credor,
         case when p_acordo->>'tipo' = 'processo' then 'Processo · ' else 'Acordo · ' end || v_credor
           || ' (' || n || '/' || v_total || ')',
         round((x->>'valor')::numeric, 2),
         case when coalesce((x->>'paga')::boolean, false) then round((x->>'valor')::numeric, 2) else 0 end,
         case when coalesce((x->>'paga')::boolean, false) then 'pago' else 'pendente' end,
         (x->>'vencimento')::date, date_trunc('month', (x->>'vencimento')::date)::date,
         n, v_total,
         nullif(p_acordo->>'forma_pagamento', ''),
         coalesce(nullif(p_acordo->>'centro_custo', ''), 'administrativo'),
         v_plano, auth.uid()
    from jsonb_array_elements(p_parcelas) with ordinality as t(x, n);
  return v_id;
end $$;

-- Só exclui acordo sem nenhuma parcela paga (lançado errado).
create or replace function public.excluir_acordo(p_acordo uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.pode_editar('financeiro.contaspagar') then
    raise exception 'Seu acesso não deixa excluir acordos.';
  end if;
  perform 1 from public.contas_pagar where acordo_id = p_acordo for update;
  if exists (select 1 from public.contas_pagar c where c.acordo_id = p_acordo
               and (c.status <> 'pendente' or c.valor_pago > 0
                    or exists (select 1 from public.pagamentos_conta p where p.conta_pagar_id = c.id))) then
    raise exception 'Este acordo já tem parcela paga e não pode ser excluído.';
  end if;
  delete from public.contas_pagar where acordo_id = p_acordo;
  delete from public.acordos where id = p_acordo;
end $$;

revoke all on function public.criar_acordo(jsonb, jsonb) from public, anon;
revoke all on function public.excluir_acordo(uuid) from public, anon;
grant execute on function public.criar_acordo(jsonb, jsonb) to authenticated;
grant execute on function public.excluir_acordo(uuid) to authenticated;

notify pgrst, 'reload schema';

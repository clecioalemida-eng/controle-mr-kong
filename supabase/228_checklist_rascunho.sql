-- 228_checklist_rascunho.sql — Mr Kong
--
-- O checklist guarda cada toque, e não só no fim.
--
-- Até aqui o checklist só gravava no botão "Salvar checklist", lá embaixo,
-- e só com TODOS os itens marcados. Quem marcava tudo e voltava, bloqueava
-- o celular ou saía para atender perdia tudo, sem aviso. Nas noites de 02 a
-- 05/12/2026: Cozinha sem nenhum registro, Bar só quando a Luiza fez,
-- entrada do Garçom nunca, saída do Caixa só uma vez — e o pessoal dizendo
-- que fez.
--
-- Esta migração cria checklist_rascunhos: o que está marcado até agora, por
-- noite, setor e etapa. A tela grava ali a cada toque (e mostra "Guardado
-- às 01:42 · 7 de 11"); quem abrir o mesmo setor depois continua de onde
-- parou. Ao concluir, o checklist vai para registros_checklist como sempre
-- e o rascunho é apagado. Nada que lê registros_checklist (painel, relatório,
-- Comercial) muda: rascunho não conta como checklist feito.
--
-- Pode rodar de novo sem efeito. Onde rodar: Supabase → SQL Editor.

do $trava$
begin
  if to_regclass('public.pratos') is null then
    raise exception 'PROJETO ERRADO: isto é do Mr Kong.';
  end if;
end $trava$;

create table if not exists public.checklist_rascunhos (
  dia_operacional   date not null,
  departamento      text not null,
  etapa             text not null check (etapa in ('abertura', 'fechamento')),
  itens             jsonb not null default '{}'::jsonb,
  observacoes_itens jsonb not null default '{}'::jsonb,
  observacao        text,
  atualizado_por    text,
  atualizado_em     timestamptz not null default now(),
  primary key (dia_operacional, departamento, etapa)
);

alter table public.checklist_rascunhos enable row level security;
drop policy if exists "aprovados leem rascunhos do checklist" on public.checklist_rascunhos;
create policy "aprovados leem rascunhos do checklist" on public.checklist_rascunhos
  for select using (public.esta_aprovado());
drop policy if exists "aprovados gravam rascunhos do checklist" on public.checklist_rascunhos;
create policy "aprovados gravam rascunhos do checklist" on public.checklist_rascunhos
  for all using (public.esta_aprovado()) with check (public.esta_aprovado());

-- Confere: deve aparecer "checklist_rascunhos | 0" na primeira vez
select 'checklist_rascunhos' as tabela, count(*) as rascunhos from public.checklist_rascunhos;

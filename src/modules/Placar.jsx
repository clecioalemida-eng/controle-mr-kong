// ===== Placar.jsx =====
// O módulo "Gerente" virou "Placar" (Clécio, 18/12/2026; mockup em
// docs/mockup_placar.html). A chave continua "gerente": o endereço
// #gerente, a permissão e a linha da tabela `modulos` são os mesmos.
//
// Abas:
//   * Placar: os números da noite, da semana ou do mês, por departamento,
//     contra a meta. Verde = na meta; amarelo = perto (até 10% fora);
//     vermelho = longe; cinza = ainda não medido. Tocar num cartão abre os
//     itens que deram aquele número, com planilha e atalho para a tela de
//     origem.
//   * Prêmio da gerente: o Painel da gerente de antes, sem mudança
//     (PainelGerente.jsx).
//   * Metas: o administrador muda; cada mês guarda a meta que valia nele.
//   * Como funciona.
//
// Os números vêm da migração 250: placar_resumo(inicio, fim) traz todos de
// uma vez e placar_detalhe(chave, inicio, fim) traz os itens de um cartão.
// A noite de hoje só entra no dia seguinte, depois do robô das 05:30.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, AlertTriangle, X, Download } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeVer } from "../lib/permissoes";
import PainelGerente from "./PainelGerente";
import Desempenho from "./Desempenho";

// ---------------------------------------------------------------------------
// Datas (a noite: 17h às 04h, corte às 05h)
// ---------------------------------------------------------------------------
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];

function pad(n) { return String(n).padStart(2, "0"); }
function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function deIso(s) { const [a, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(a, m - 1, d); }
function somarDias(s, n) { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); }
function noiteDeHoje() { const d = new Date(Date.now() - 5 * 3600 * 1000); return iso(d); }
// A última noite que já está no cache é a de ontem.
function ultimaNoiteFechada() { return somarDias(noiteDeHoje(), -1); }

// Noites em que a casa abre no intervalo: segunda fecha.
function noitesAbertas(inicio, fim) {
  let n = 0;
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) if (deIso(d).getDay() !== 1) n += 1;
  return n;
}

// ---------------------------------------------------------------------------
// Peso de cada noite da semana (migração 273)
//
// Sábado vende quase o triplo da terça. A meta "por noite" e a meta do mês
// são repartidas entre as noites pelo peso de cada dia, que o banco calcula
// com os últimos 90 dias (1 = noite média). Somando as noites do mês, dá
// sempre a meta do mês. Sem a migração, todo peso vale 1 (como antes).
//   campo: "ped" pedidos · "ent" entregas · "fat" faturamento
// ---------------------------------------------------------------------------
function pesoNoite(pesos, dataIso, campo) {
  const js = deIso(dataIso).getDay();              // 0 = domingo
  const w = pesos?.[String(js === 0 ? 7 : js)]?.[campo];
  return w == null ? 1 : Number(w);
}
function somaPesos(pesos, inicio, fim, campo) {
  let soma = 0;
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) if (deIso(d).getDay() !== 1) soma += pesoNoite(pesos, d, campo);
  return soma;
}
// Meta de UMA noite. Média por noite (pedidos, entregas): meta × peso ÷ peso
// médio do mês. Faturamento: meta do mês × peso ÷ soma dos pesos do mês.
function metaDaNoite(pesos, dataIso, campo, meta, doMes = false) {
  if (meta == null || Number.isNaN(Number(meta))) return null;
  const mes = periodoDe("mes", dataIso);
  const soma = somaPesos(pesos, mes.inicio, mes.fim, campo);
  const n = noitesAbertas(mes.inicio, mes.fim);
  if (!soma || !n) return Number(meta);
  const w = pesoNoite(pesos, dataIso, campo);
  return doMes ? Number(meta) * w / soma : Number(meta) * w / (soma / n);
}
const DIAS_SEMANA_PESO = [["2", "Terça"], ["3", "Quarta"], ["4", "Quinta"], ["5", "Sexta"], ["6", "Sábado"], ["7", "Domingo"]];

function periodoDe(modo, ancora) {
  if (modo === "noite") return { inicio: ancora, fim: ancora };
  if (modo === "semana") {
    // Semana de terça a domingo (segunda a casa fecha), que contém a âncora.
    const dow = deIso(ancora).getDay();             // 0 = domingo
    const desdeTerca = (dow + 5) % 7;              // ter = 0 … seg = 6
    const inicio = somarDias(ancora, -desdeTerca);
    return { inicio, fim: somarDias(inicio, 6) };
  }
  const d = deIso(ancora);
  const inicio = iso(new Date(d.getFullYear(), d.getMonth(), 1));
  const fim = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  return { inicio, fim };
}

function andar(modo, ancora, passo) {
  if (modo === "noite") {
    let d = somarDias(ancora, passo);
    if (deIso(d).getDay() === 1) d = somarDias(d, passo); // pula a segunda
    return d;
  }
  if (modo === "semana") return somarDias(ancora, 7 * passo);
  const d = deIso(ancora);
  return iso(new Date(d.getFullYear(), d.getMonth() + passo, 1));
}

function nomePeriodo(modo, p) {
  const i = deIso(p.inicio);
  if (modo === "noite") return `${DIAS_SEMANA[i.getDay()]} ${pad(i.getDate())}/${pad(i.getMonth() + 1)}`;
  if (modo === "semana") {
    const f = deIso(p.fim);
    return `${pad(i.getDate())}/${pad(i.getMonth() + 1)} a ${pad(f.getDate())}/${pad(f.getMonth() + 1)}`;
  }
  const nome = MESES[i.getMonth()];
  return `${nome[0].toUpperCase()}${nome.slice(1)} de ${i.getFullYear()}`;
}

function noiteCurta(s) {
  if (!s) return "";
  const d = deIso(s);
  return `${DIAS_SEMANA[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
function dataCurta(s) { if (!s) return ""; const [, m, d] = String(s).slice(0, 10).split("-"); return `${d}/${m}`; }

// ---------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------
function num(v, casas = 1) {
  return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function brlCurto(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 10000) return `R$ ${num(n / 1000, 1)} mil`;
  return brl(n);
}
function div(a, b) { return b ? a / b : null; }

// Cor do cartão. "menor" = quanto menor, melhor.
function corDe(valor, meta, menor) {
  if (valor == null || meta == null || Number.isNaN(valor)) return "n";
  if (menor) {
    if (valor <= meta) return "g";
    if (valor <= meta * 1.1 + 1e-9) return "y";
    return "r";
  }
  if (valor >= meta) return "g";
  if (valor >= meta * 0.9 - 1e-9) return "y";
  return "r";
}

const CORES = {
  g: { borda: "#1BAF7A", fundo: "#DDF2E8", texto: "#0F6E56" },
  y: { borda: "#E3B341", fundo: "#FBF0CF", texto: "#8A6A0F" },
  r: { borda: "#D9534F", fundo: "#FBE4E1", texto: "#A32D2D" },
  n: { borda: "#D6CFBD", fundo: "#F0EBDD", texto: "#8A8778" },
};

// ---------------------------------------------------------------------------
// Os cartões
//
// Cada cartão sabe: de onde vem o valor (v), a meta, se menor é melhor, como
// escrever o valor, e qual lista abre ao tocar (detalhe). `soma` marca os
// números que crescem com o tamanho do período (faturamento, hora extra,
// aceites): a meta do mês é dividida pelas noites do período.
// ---------------------------------------------------------------------------
// Cartão de uma estação. Fica cinza quando quase ninguém marca "pronto"
// (menos de 5 pedidos ou de 20% marcados): a média não diria nada.
function cartaoEstacao(setor, nome) {
  const dadoDe = (d) => d.estacoes?.[setor];
  return {
    chave: `tempo_${setor}`, nome, menor: true, un: "min",
    v: (d) => {
      const e = dadoDe(d);
      return e && e.media != null ? Number(e.media) : null;
    },
    semDadoSe: (d) => {
      if (!d.estacoes) return d.estacoesErro || "sem dado";
      const e = dadoDe(d);
      if (!e || !e.pedidos) return "nenhum pedido no período";
      if (e.marcados < 5 || e.marcados < e.pedidos * 0.2) {
        return `quase não marca: ${e.sem_pronto} de ${e.pedidos} sem "pronto"`;
      }
      return null;
    },
    fmt: (v) => `${num(v, 1)} min`,
    meta: (m, d) => `média · meta ${num(m, 0)} min · metade sai em ${num(dadoDe(d)?.mediana, 1)}`,
    extra: (d) => {
      const e = dadoDe(d);
      return e ? `${e.sem_pronto} de ${e.pedidos} pedidos sem "pronto" (${num(e.sem_pronto / e.pedidos * 100, 0)}%)` : null;
    },
    extraRuim: (d) => {
      const e = dadoDe(d);
      return e ? e.sem_pronto / e.pedidos > 0.1 : false;
    },
    // Cinza por falta de marcação: mostra mesmo assim a média dos poucos marcados.
    extraCinza: (d, metas) => {
      const e = dadoDe(d);
      if (!e || !e.marcados || e.media == null) return null;
      return `nos ${e.marcados} marcados: ${num(e.media, 1)} min · meta ${num(metas[`tempo_${setor}`], 0)} min`;
    },
    detalhe: `est_${setor}`,
  };
}

function projecaoFaturamento(d, ctx) {
  const fat = Number(d.faturamento) || 0;
  if (!ctx.temPesos || !d.apurado_ate) return d.noites ? fat / d.noites * ctx.noitesTotal : fat;
  const ate = d.apurado_ate < ctx.periodo.fim ? d.apurado_ate : ctx.periodo.fim;
  const feito = somaPesos(ctx.pesos, ctx.periodo.inicio, ate, "fat");
  const total = somaPesos(ctx.pesos, ctx.periodo.inicio, ctx.periodo.fim, "fat");
  return feito > 0 ? fat / feito * total : fat;
}

const DEPARTAMENTOS = [
  {
    chave: "cozinha", nome: "🍔 Cozinha", fonte: "Comercial → Operação · Fichas técnicas",
    cartoes: [
      { chave: "tempo_lanche", nome: "Tempo de cozinha · todos", premio: true, menor: true, un: "min",
        v: (d) => d.lanche_pedidos ? Number(d.tempo_lanche) : null,
        fmt: (v) => `${num(v, 1)} min`,
        meta: (m) => `média aceito → pronto · meta ${num(m, 0)} min`,
        extra: (d) => d.sem_pronto ? `sem "pronto" conta como 18 min` : null,
        detalhe: "tempo_lanche" },
      { chave: "cmv", nome: "CMV", menor: true, un: "pts",
        v: (d) => d.receita_com_ficha > 0 ? d.cmv_rs / d.receita_com_ficha * 100 : null,
        fmt: (v) => `${num(v, 1)}%`,
        meta: (m) => `custo pela ficha ÷ venda · meta até ${num(m, 0)}%`,
        // A refeição da equipe (linha "Janta funcionario") fica fora do CMV
        // desde a migração 256 e aparece no cartão ao lado.
        extra: (d, m, v) => {
          const partes = [];
          if (v != null && v > m && d.receita_com_ficha) {
            partes.push(`${num(v - m, 1)} pts acima · ${brlCurto((v - m) / 100 * d.receita_com_ficha)} no período`);
          }
          if (Number(d.equipe_rs) > 0) partes.push(`🍽️ refeição da equipe fora do CMV: ${brl(d.equipe_rs)}`);
          return partes.length ? partes.join(" · ") : null;
        },
        detalhe: "cmv" },
      { chave: "refeicao_equipe", nome: "🍽️ Refeição da equipe", menor: true, un: "R$", semMeta: true,
        v: (d) => (d.equipe_rs == null ? null : Number(d.equipe_rs)),
        corFixa: () => "y",
        fmt: (v) => brl(v),
        meta: (m, d) => (Number(d.equipe_refeicoes) > 0
          ? `${num(d.equipe_refeicoes, 0)} refeições · ${brl(d.equipe_rs / d.equipe_refeicoes)} cada`
          : "nenhuma refeição da equipe no período"),
        extra: () => "custo pela ficha do que a equipe comeu · não entra no CMV",
        detalhe: "refeicao_equipe" },
      { chave: "sem_pronto", nome: 'Pedidos sem "pronto" no KDS', menor: true, un: "pts",
        v: (d) => d.lanche_pedidos ? d.sem_pronto / d.lanche_pedidos * 100 : null,
        fmt: (v) => `${num(v, 0)}%`,
        meta: (m) => `meta: até ${num(m, 0)}%`,
        extra: (d) => d.lanche_pedidos ? `${d.sem_pronto} de ${d.lanche_pedidos} pedidos` : null,
        detalhe: "sem_pronto" },
      { chave: "sem_ficha", nome: "Venda sem ficha técnica", menor: true, un: "R$",
        v: (d) => d.noites ? d.receita_sem_ficha / d.noites : null,
        fmt: (v) => brl(v),
        meta: (m) => `por noite · meta: até ${brl(m)}`,
        detalhe: "sem_ficha" },
    ],
  },
  {
    // Migração 252. O "pronto" é do pedido inteiro: a estação leva o tempo
    // dos pedidos que têm item dela (pedido misto conta nas duas).
    chave: "estacoes", nome: "⏱ Tempo por estação", fonte: "só pedidos marcados como prontos no KDS",
    cartoes: [
      cartaoEstacao("chapa", "🔥 Chapa"),
      // 21/12/2026: a cozinha virou duas estações. "cozinha" ficou com as
      // fritas (rápidas); porções e petiscos (demorados) foram para "porcoes".
      cartaoEstacao("cozinha", "🍟 Fritas"),
      cartaoEstacao("porcoes", "🍤 Porções e petiscos"),
      cartaoEstacao("espetinho", "🍢 Espetinho"),
      cartaoEstacao("bar", "🥤 Bar e açaí"),
      { chave: "est_sem", nome: "❓ Sem estação no cadastro", menor: true, un: "",
        v: (d) => (d.estacoes ? Number(d.estacoes.sem?.pedidos || 0) : null),
        semDadoSe: (d) => (d.estacoes ? null : d.estacoesErro || "sem dado"),
        corFixa: (v) => (v > 0 ? "y" : "g"),
        fmt: (v) => num(v, 0),
        meta: () => "pedidos com item que não tem estação",
        semMeta: true,
        extra: (d) => {
          const it = d.estacoes?.sem_itens || [];
          return it.length ? it.map((i) => `${i.nome} (${i.pedidos})`).join(", ") : "todos os itens têm estação";
        },
        detalhe: "est_sem" },
    ],
  },
  {
    chave: "entrega", nome: "🛵 Entrega", fonte: "Comercial → Operação · Ritmo da semana",
    cartoes: [
      { chave: "entregas_noite", nome: "Entregas por noite", un: "", porNoite: "ent",
        v: (d) => d.noites ? d.entregas / d.noites : null,
        fmt: (v) => num(v, 1),
        meta: (m, d, ctx) => `média · próprio + iFood + Keeta + 99 · meta ${num(m, 0)}${ctx.temPesos ? " pelos dias do período" : ""}`,
        extra: (d) => `${d.entregas} entregas em ${d.noites} noite(s)`,
        detalhe: "entregas_noite" },
      { chave: "tempo_saida", nome: "Tempo até sair para entrega", menor: true, un: "min",
        v: (d) => d.tempo_saida == null ? null : Number(d.tempo_saida),
        fmt: (v) => `${num(v, 0)} min`,
        meta: (m) => `aceito → saiu · meta: até ${num(m, 0)} min`,
        detalhe: "tempo_saida" },
      { chave: "tempo_entrega", nome: "Tempo total da entrega", premio: true, menor: true, un: "min",
        v: (d) => d.tempo_entrega == null ? null : Number(d.tempo_entrega),
        fmt: (v) => `${num(v, 0)} min`,
        meta: (m) => `pedido → entregue · meta: até ${num(m, 0)} min`,
        detalhe: "tempo_entrega" },
    ],
  },
  {
    chave: "salao", nome: "🍽 Salão e atendimento", fonte: "Checklist · SAC · Google",
    cartoes: [
      { chave: "cancelamento", nome: "Cancelamentos", premio: true, menor: true, un: "pts",
        v: (d) => d.faturamento > 0 ? d.perdido / d.faturamento * 100 : null,
        fmt: (v) => `${num(v, 2)}%`,
        meta: (m) => `venda perdida ÷ faturamento · meta até ${num(m, 1)}%`,
        extra: (d) => `${d.cancelados} pedido(s) · ${brl(d.perdido)}`,
        detalhe: "cancelamento" },
      { chave: "google", nome: "Google", premio: true, un: "",
        v: (d) => d.google?.nota == null ? null : Number(d.google.nota),
        semDadoSe: (d) => d.google?.nota == null ? "nota do mês: o administrador lança no Prêmio da gerente" : null,
        fmt: (v) => `${num(v, 1)} ★`,
        meta: (m) => `nota do mês · meta ${num(m, 1)}`,
        extra: (d) => `${d.google.avaliacoes || 0} avaliações · ${d.google.sem_resposta || 0} sem resposta`,
        detalhe: "google" },
      { chave: "checklist", nome: "Checklists", premio: true, un: "pts",
        v: (d) => d.checklist_esperado ? d.checklist_feito / d.checklist_esperado * 100 : null,
        fmt: (v) => `${num(v, 0)}%`,
        meta: (m) => `abertura e fechamento feitos · meta ${num(m, 0)}%`,
        extra: (d) => d.checklist_esperado ? `${d.checklist_feito} de ${d.checklist_esperado}` : null,
        detalhe: "checklist" },
    ],
  },
  {
    chave: "vendas", nome: "💰 Vendas", fonte: "Financeiro → Vendas",
    cartoes: [
      { chave: "faturamento", nome: "Faturamento", soma: true, porNoite: "fat", un: "R$",
        v: (d) => Number(d.faturamento) || 0,
        // No mês em andamento, compara a projeção, e não o parcial. A projeção
        // respeita o peso das noites: faltar só fim de semana pesa mais.
        comparar: (d, ctx) => (ctx.projetar && d.noites ? projecaoFaturamento(d, ctx) : d.faturamento),
        fmt: (v) => brlCurto(v),
        meta: (m, d, ctx) => ctx.projetar && d.noites
          ? `projeção ${brlCurto(projecaoFaturamento(d, ctx))} · meta ${brlCurto(m)}`
          : `meta ${brlCurto(m)}`,
        detalhe: "faturamento" },
      { chave: "ticket", nome: "Ticket médio", un: "R$",
        v: (d) => d.pedidos ? d.faturamento / d.pedidos : null,
        fmt: (v) => brl(v),
        meta: (m) => `meta ${brl(m)}`,
        detalhe: "ticket" },
      { chave: "pedidos_noite", nome: "Pedidos por noite", un: "", porNoite: "ped",
        v: (d) => d.noites ? d.pedidos / d.noites : null,
        fmt: (v) => num(v, 0),
        meta: (m, d, ctx) => `meta ${num(m, 0)}${ctx.temPesos ? " pelos dias do período" : ""}`,
        detalhe: "pedidos_noite" },
    ],
  },
  {
    chave: "gente", nome: "👥 Gente", fonte: "Gente e Gestão",
    cartoes: [
      { chave: "custo_pessoal", nome: "Custo de pessoal", menor: true, un: "pts",
        v: (d) => d.faturamento > 0 && d.custo_pessoal_rs > 0 ? d.custo_pessoal_rs / d.faturamento * 100 : null,
        fmt: (v) => `${num(v, 0)}%`,
        meta: (m) => `contas de pessoal ÷ venda · meta até ${num(m, 0)}%`,
        extra: (d) => d.custo_pessoal_rs > 0 ? brl(d.custo_pessoal_rs) : "nenhuma conta de pessoal no período",
        detalhe: "custo_pessoal" },
      { chave: "hora_extra", nome: "Hora extra", soma: true, menor: true, un: "h", soSemanaOuMes: true,
        v: (d) => Number(d.hora_extra_h) || 0,
        fmt: (v) => `${num(v, 1)} h`,
        meta: (m) => `previstas nas semanas do período · meta até ${num(m, 0)} h`,
        extra: (d) => d.hora_extra_sem_aprovacao_h > 0 ? `${num(d.hora_extra_sem_aprovacao_h, 1)} h sem aprovação` : null,
        extraRuim: true,
        detalhe: "hora_extra" },
      { chave: "faltas", nome: "Faltas", semDado: "ainda não medido: a escala do dia não marca falta" },
    ],
  },
  {
    chave: "compras", nome: "📦 Compras e estoque", fonte: "Supply Chain",
    cartoes: [
      // "Notas lançadas no prazo" saiu do Placar (Clécio, 18/12/2026).
      { chave: "abaixo_minimo", nome: "Itens abaixo do mínimo", menor: true, un: "",
        // Hoje só 1 insumo tem mínimo cadastrado: com tão pouco, fica cinza.
        v: (d) => d.insumos_com_minimo >= 5 ? Number(d.abaixo_minimo) : null,
        fmt: (v) => num(v, 0),
        meta: (m) => `agora · meta: até ${num(m, 0)}`,
        semDadoSe: (d) => d.insumos_com_minimo < 5
          ? `só ${d.insumos_com_minimo} insumo(s) com mínimo cadastrado` : null,
        detalhe: "abaixo_minimo" },
      { chave: "contagem", nome: "Contagem de estoque", semDado: "ainda não medido" },
    ],
  },
];

// "Clientes que voltaram" e "Aceitaram mensagens" saíram do Placar e foram
// para o CRM → Clientes (Clécio, 18/12/2026). Os números vêm da migração
// 254, que a atendente do CRM também pode ver. Ver PlacarClientes, no fim.
const CARTOES_CLIENTES = [
      { chave: "voltaram", nome: "Clientes que voltaram", un: "pts",
        v: (d) => d.clientes ? d.voltaram / d.clientes * 100 : null,
        fmt: (v) => `${num(v, 0)}%`,
        meta: (m) => `já tinham comprado nos 6 meses antes · meta ${num(m, 0)}%`,
        extra: (d) => d.clientes ? `${d.voltaram} de ${d.clientes} clientes identificados` : null,
        detalhe: "voltaram" },
      { chave: "aceite", nome: "Aceitaram mensagens", soma: true, un: "",
        v: (d) => Number(d.aceite) || 0,
        fmt: (v) => `+${num(v, 0)}`,
        meta: (m, d, ctx) => `novos no período · meta +${num(m, 0)}${ctx?.modo === "mes" ? " no mês" : ""}`,
        detalhe: "aceite" },
];

// Como cada lista aparece ao tocar no cartão.
const DETALHES = {
  tempo_lanche: {
    titulo: "Tempo de lanche", descricao: "Pedidos que passaram pela cozinha, do mais demorado para o mais rápido (aceito → pronto no KDS).",
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`],
      ["Itens", (l) => l.itens || ""], ["Tempo", (l) => `${l.minutos} min`, (l, m) => (l.minutos > m ? "ruim" : null)]],
    tela: ["desempenho", "Placar → Cozinha"] },
  sem_pronto: {
    titulo: 'Pedidos sem "pronto"', descricao: "Pedidos que nunca foram marcados como prontos no KDS. Sem essa marca, o tempo de lanche não se mede.",
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`], ["Itens", (l) => l.itens || ""]],
    tela: ["desempenho", "Placar → Cozinha"] },
  tempo_saida: {
    titulo: "Tempo até sair para entrega", descricao: "Entregas, da mais demorada para a mais rápida, entre o aceite e a saída do motoboy.",
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`],
      ["Itens", (l) => l.itens || ""], ["Tempo", (l) => `${l.minutos} min`, (l, m) => (l.minutos > m ? "ruim" : null)]],
    tela: ["desempenho", "Placar → Cozinha"] },
  tempo_entrega: {
    titulo: "Tempo total da entrega", descricao: "Entregas, da mais demorada para a mais rápida, do pedido feito até o pedido fechado.",
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`],
      ["Itens", (l) => l.itens || ""], ["Tempo", (l) => `${l.minutos} min`, (l, m) => (l.minutos > m ? "ruim" : null)]],
    tela: ["desempenho", "Placar → Cozinha"] },
  cmv: {
    titulo: "CMV", descricao: "Os pratos que mais pesam no custo do período: quanto venderam, quanto custaram pela ficha e o CMV de cada um.",
    colunas: [["Prato", (l) => l.prato], ["Vendidos", (l) => num(l.vendidos, 0), null, true], ["Venda", (l) => brl(l.venda), null, true],
      ["Custo", (l) => brl(l.custo), null, true], ["CMV do prato", (l) => (l.cmv == null ? "—" : `${num(l.cmv, 0)}%`), (l, m) => (l.cmv > m ? "ruim" : "bom"), true]],
    tela: ["supply/fichas", "Fichas técnicas"] },
  refeicao_equipe: {
    titulo: "Refeição da equipe", descricao: "O que a equipe comeu no período, pelo custo da ficha. Não entra no CMV. Prato da equipe é o que está na linha \"Janta funcionario\" das Fichas técnicas.",
    colunas: [["Prato", (l) => l.prato], ["Refeições", (l) => num(l.refeicoes, 0), null, true],
      ["Custo", (l) => brl(l.custo), null, true], ["Custo de cada", (l) => brl(l.custo_un), null, true]],
    tela: ["supply/fichas", "Fichas técnicas"] },
  sem_ficha: {
    titulo: "Venda sem ficha técnica", descricao: "Itens vendidos que não têm ficha técnica e por isso entram no CMV sem custo.",
    colunas: [["Item vendido", (l) => l.item], ["Vezes", (l) => num(l.vezes, 0), null, true], ["Venda", (l) => brl(l.venda), null, true]],
    tela: ["supply/fichas", "Fichas técnicas"] },
  faturamento: {
    titulo: "Faturamento", descricao: "Noite a noite, contra a meta da noite (meta do mês ÷ noites abertas).",
    colunas: [["Noite", (l) => noiteCurta(l.noite)], ["Pedidos", (l) => l.pedidos, null, true], ["Ticket", (l) => brl(l.ticket), null, true],
      ["Venda", (l) => brl(l.venda), (l, m) => (l.venda >= m ? "bom" : "ruim"), true],
      ["Meta da noite", (l, m) => (m == null ? "—" : brl(m)), null, true]],
    metaLinha: (metas, ctx) => metas.faturamento / ctx.noitesMes,
    metaPorLinha: (l, metas, ctx) => metaDaNoite(ctx.pesos, l.noite, "fat", metas.faturamento, true),
    tela: ["financeiro/vendas", "Financeiro → Vendas"] },
  entregas_noite: {
    titulo: "Entregas por noite", descricao: "Cada noite do período, por canal.",
    fonte: "faturamento",
    colunas: [["Noite", (l) => noiteCurta(l.noite)], ["Próprio", (l) => l.proprio, null, true], ["iFood", (l) => l.ifood, null, true],
      ["Keeta", (l) => l.keeta, null, true], ["99", (l) => l.food99, null, true], ["Total", (l) => l.entregas, (l, m) => (l.entregas >= m ? "bom" : "ruim"), true],
      ["Meta da noite", (l, m) => (m == null ? "—" : num(m, 0)), null, true]],
    metaPorLinha: (l, metas, ctx) => metaDaNoite(ctx.pesos, l.noite, "ent", metas.entregas_noite),
    tela: ["comercial/operacao", "Comercial → Operação"] },
  pedidos_noite: {
    titulo: "Pedidos por noite", descricao: "Cada noite do período: pedidos fechados, ticket e venda.",
    fonte: "faturamento",
    colunas: [["Noite", (l) => noiteCurta(l.noite)], ["Pedidos", (l) => l.pedidos, (l, m) => (l.pedidos >= m ? "bom" : "ruim"), true],
      ["Meta da noite", (l, m) => (m == null ? "—" : num(m, 0)), null, true],
      ["Ticket", (l) => brl(l.ticket), null, true], ["Venda", (l) => brl(l.venda), null, true]],
    metaPorLinha: (l, metas, ctx) => metaDaNoite(ctx.pesos, l.noite, "ped", metas.pedidos_noite),
    tela: ["comercial", "Comercial"] },
  ticket: {
    titulo: "Ticket médio", descricao: "Por canal: mesa, balcão, cardápio próprio e aplicativos.",
    colunas: [["Canal", (l) => NOME_CANAL[l.canal] || l.canal], ["Pedidos", (l) => l.pedidos, null, true], ["Venda", (l) => brl(l.venda), null, true],
      ["Ticket", (l) => brl(l.ticket), (l, m) => (l.ticket >= m ? "bom" : "ruim"), true]],
    tela: ["financeiro/vendas", "Financeiro → Vendas"] },
  cancelamento: {
    titulo: "Cancelamentos", descricao: "Cada pedido cancelado do período, com o motivo. Teste, duplicado e transferido são internos e não contam como venda perdida.",
    filtro: { campo: "tipo", opcoes: ["venda perdida", "teste sem explicação", "interno (não conta)"] },
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`],
      ["Motivo", (l) => l.motivo], ["Valor", (l) => brl(l.valor), (l) => (l.tipo === "venda perdida" ? "ruim" : null), true]],
    tela: ["comercial", "Comercial"] },
  checklist: {
    titulo: "Checklists", descricao: "Cada checklist de abertura e fechamento: quantas noites foi feito e em quais faltou.",
    colunas: [["Setor", (l) => `${l.setor} · ${l.etapa}`], ["Feitos", (l) => `${l.feitos} de ${l.esperado}`, (l) => (l.feitos < l.esperado ? "ruim" : "bom"), true],
      ["Faltou em", (l) => l.faltaram || "—"]],
    tela: ["checklist", "Checklist Operacional"] },
  google: {
    titulo: "Google", descricao: "Nota lançada pelo administrador em cada mês, no Prêmio da gerente.",
    colunas: [["Mês", (l) => dataCurta(l.mes).slice(3)], ["Nota", (l) => (l.nota == null ? "—" : num(l.nota, 1)), (l, m) => (l.nota >= m ? "bom" : "ruim"), true],
      ["Avaliações", (l) => l.avaliacoes ?? "—", null, true], ["Sem resposta", (l) => l.sem_resposta ?? 0, (l) => (l.sem_resposta > 0 ? "ruim" : null), true]],
    tela: ["sac", "SAC"] },
  custo_pessoal: {
    titulo: "Custo de pessoal", descricao: "As contas de pessoal do período (folha, diárias, entrega), pela competência.",
    colunas: [["Conta", (l) => l.conta], ["Competência", (l) => dataCurta(l.data)], ["Situação", (l) => (l.pago ? "paga" : "em aberto"), (l) => (l.pago ? "bom" : null)],
      ["Valor", (l) => brl(l.valor), null, true]],
    tela: ["financeiro/contaspagar", "Financeiro → Contas a pagar"] },
  hora_extra: {
    titulo: "Hora extra", descricao: "Horas extras previstas por pessoa em cada semana, e se foram aprovadas.",
    colunas: [["Semana", (l) => dataCurta(l.semana)], ["Pessoa", (l) => l.pessoa], ["Motivo", (l) => l.motivo || "—"],
      ["Horas", (l) => `${num(l.horas, 1)} h`, (l) => (l.aprovada ? null : "ruim"), true], ["Aprovada", (l) => (l.aprovada ? "sim" : "não"), (l) => (l.aprovada ? "bom" : "ruim"), true]],
    tela: ["gente", "Gente e Gestão"] },
  notas_no_prazo: {
    titulo: "Notas lançadas no prazo", descricao: "Notas do período, das lançadas com mais atraso para as que entraram no dia.",
    colunas: [["Fornecedor", (l) => l.fornecedor], ["Nota de", (l) => dataCurta(l.nota)], ["Lançada", (l) => dataCurta(l.lancada)],
      ["Atraso", (l) => (l.dias <= 0 ? "no dia" : `${l.dias} dia(s)`), (l) => (l.dias > 1 ? "ruim" : "bom"), true], ["Valor", (l) => brl(l.valor), null, true]],
    tela: ["supply", "Supply Chain"] },
  abaixo_minimo: {
    titulo: "Itens abaixo do mínimo", descricao: "Insumos com estoque abaixo do mínimo cadastrado, agora.",
    colunas: [["Insumo", (l) => l.insumo], ["Tem", (l) => `${num(l.tem, 1)} ${l.unidade || ""}`, null, true],
      ["Mínimo", (l) => `${num(l.minimo, 1)} ${l.unidade || ""}`, null, true], ["Comprar", (l) => `${num(l.comprar, 1)} ${l.unidade || ""}`, () => "ruim", true]],
    tela: ["supply/insumos", "Supply Chain → Insumos"] },
  voltaram: {
    titulo: "Clientes que voltaram", descricao: "Quem comprou no período (identificado no CardápioWeb), de quem mais pediu para quem menos. \"Voltou\" = já tinha comprado nos 6 meses anteriores.",
    filtro: { campo: "voltou", opcoes: [[true, "voltaram"], [false, "primeira vez"]] },
    chamada: (p) => supabase.rpc("crm_placar_clientes_detalhe", { p_chave: "voltaram", p_inicio: p.inicio, p_fim: p.fim }),
    colunas: [["Cliente", (l) => l.cliente], ["Pedidos", (l) => l.pedidos, null, true], ["Gasto", (l) => brl(l.gasto), null, true],
      ["", (l) => (l.voltou ? "voltou" : "novo"), (l) => (l.voltou ? "bom" : null), true]] },
  aceite: {
    titulo: "Aceitaram mensagens", descricao: "Clientes que passaram a aceitar mensagens no período.",
    chamada: (p) => supabase.rpc("crm_placar_clientes_detalhe", { p_chave: "aceite", p_inicio: p.inicio, p_fim: p.fim }),
    colunas: [["Cliente", (l) => l.cliente], ["Quando", (l) => dataCurta(l.quando)], ["Por onde", (l) => l.origem || "—", null, true]] },
};

// Listas das estações (migração 252): vêm de outra função do banco.
function detalheEstacao(setor, titulo) {
  return {
    titulo, descricao: "Pedidos com item desta estação: primeiro os marcados como prontos, do mais demorado; depois os que ficaram sem \"pronto\". \"Junto com\" mostra as outras estações do mesmo pedido.",
    chamada: (p) => supabase.rpc("placar_estacao_detalhe", { p_setor: setor, p_inicio: p.inicio, p_fim: p.fim }),
    filtro: { campo: "situacao", opcoes: [["marcado", "marcados"], ["sem pronto", 'sem "pronto"']] },
    metaLinha: (metas) => Number(metas[`tempo_${setor}`]),
    colunas: [["Noite", (l) => `${noiteCurta(l.noite)} · ${l.hora}`], ["Pedido", (l) => `#${l.pedido} · ${nomeCanal(l.canal)}`],
      ["Itens", (l) => l.itens || ""], ["Junto com", (l) => l.junto || "—"],
      ["Tempo", (l) => (l.minutos == null ? 'sem "pronto"' : `${l.minutos} min`), (l, m) => (l.minutos == null || l.minutos > m ? "ruim" : "bom"), true]],
    tela: ["desempenho", "Placar → Cozinha"],
  };
}
DETALHES.est_chapa = detalheEstacao("chapa", "Chapa");
DETALHES.est_cozinha = detalheEstacao("cozinha", "Fritas");
DETALHES.est_porcoes = detalheEstacao("porcoes", "Porções e petiscos");
DETALHES.est_espetinho = detalheEstacao("espetinho", "Espetinho");
DETALHES.est_bar = detalheEstacao("bar", "Bar e açaí");
DETALHES.est_sem = {
  titulo: "Sem estação no cadastro",
  descricao: "Itens que precisam de preparo mas não têm estação no cadastro do prato. Marque a estação em Fichas técnicas: eles passam a contar na estação certa, inclusive nos meses passados.",
  chamada: (p) => supabase.rpc("placar_estacao_detalhe", { p_setor: "sem", p_inicio: p.inicio, p_fim: p.fim }),
  colunas: [["Item", (l) => l.item], ["Pedidos", (l) => l.pedidos, null, true]],
  tela: ["supply/fichas", "Fichas técnicas"],
};

// Abre outra tela do painel ("supply/fichas" = módulo/aba). O App só lê o
// endereço quando carrega; por isso trocar só o #endereço não mudava nada.
// Sem o onAbrirTela (App antigo), grava o endereço e recarrega.
function abrirTela(chave, onAbrirTela) {
  const [tela, aba, sub] = chave.split("/");
  if (onAbrirTela) { onAbrirTela(tela, aba, sub); return; }
  window.location.hash = chave;
  window.location.reload();
}

const NOME_CANAL = { portal: "balcão / sistema", catalog: "cardápio próprio", ifood: "iFood", keeta: "Keeta", food99: "99Food" };
function nomeCanal(c) { return NOME_CANAL[c] || c || ""; }

// Metas que o Placar mostra na aba Metas. As do prêmio têm a régua no
// Prêmio da gerente; aqui é só a linha do Placar.
const META_INFO = [
  ["faturamento", "Faturamento do mês", "R$"], ["ticket", "Ticket médio", "R$"], ["pedidos_noite", "Pedidos por noite", ""],
  ["cmv", "CMV · máximo", "%"], ["sem_pronto", 'Pedidos sem "pronto" · máximo', "%"], ["sem_ficha", "Venda sem ficha por noite · máximo", "R$"],
  ["tempo_lanche", "Tempo de cozinha (todos) · máximo", "min"],
  ["tempo_chapa", "Chapa · máximo", "min"], ["tempo_cozinha", "Fritas · máximo", "min"],
  ["tempo_porcoes", "Porções e petiscos · máximo", "min"],
  ["tempo_espetinho", "Espetinho · máximo", "min"], ["tempo_bar", "Bar e açaí · máximo", "min"], ["entregas_noite", "Entregas por noite", ""], ["tempo_saida", "Tempo até sair · máximo", "min"],
  ["tempo_entrega", "Tempo total da entrega · máximo", "min"], ["cancelamento", "Cancelamentos · máximo", "%"], ["google", "Nota do Google", "★"],
  ["checklist", "Checklists feitos", "%"], ["custo_pessoal", "Custo de pessoal · máximo", "%"], ["hora_extra", "Hora extra no mês · máximo", "h"],
  ["abaixo_minimo", "Itens abaixo do mínimo · máximo", ""],
];
// As metas dos números de clientes ficam no CRM → Clientes.
const META_INFO_CLIENTES = [
  ["voltaram", "Clientes que voltaram", "%"], ["aceite", "Aceites de mensagem no mês", ""],
];

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------
const ABAS = [["placar", "Placar"], ["cozinha", "Cozinha"], ["premio", "Prêmio da gerente"], ["metas", "Metas"], ["como", "Como funciona"]];

// Aba Cozinha (21/12/2026): o tempo de cozinha saiu do Comercial → Operação
// e veio pra cá, porque é KPI da equipe, não venda. É o mesmo Desempenho,
// embutido, com as três partes dele como sub-abas. Quem vê é quem tem a
// permissão "desempenho" no cargo (ou administrador).
const SUBABAS_COZINHA = [
  { chave: "analise",  label: "Tempo de cozinha" },
  { chave: "produtos", label: "Produtos e setores" },
  { chave: "antes",    label: "Antes da troca" },
];
const ABAS_DO_PREMIO = ["mes", "historico", "regras"];

export default function Placar({ perfil, permissoes, onVoltar, abaInicial, subInicial, onAba, onAbrirTela }) {
  // Link antigo do Painel da gerente (#gerente/historico) abre o Prêmio.
  const abaDoLink = ABAS_DO_PREMIO.includes(abaInicial) ? "premio" : abaInicial;
  const veCozinha = !!perfil?.is_admin || podeVer(permissoes, "desempenho");
  const abasVisiveis = ABAS.filter(([k]) => k !== "cozinha" || veCozinha);
  const [aba, setAbaInterna] = useState(abasVisiveis.some(([k]) => k === abaDoLink) ? abaDoLink : "placar");
  const subDoPremio = ABAS_DO_PREMIO.includes(abaInicial) ? abaInicial : subInicial;
  const [subCozinha, setSubCozinhaInterna] = useState(
    SUBABAS_COZINHA.some((s) => s.chave === subInicial) ? subInicial : "analise");
  const setAba = (a) => {
    setAbaInterna(a);
    if (onAba) onAba(a === "placar" ? null : a, a === "cozinha" ? subCozinha : null);
  };
  const setSubCozinha = (s) => { setSubCozinhaInterna(s); if (onAba) onAba("cozinha", s); };

  if (aba === "premio") {
    return (
      <PainelGerente
        perfil={perfil}
        abaInicial={subDoPremio}
        onAba={(a) => onAba && onAba("premio", a)}
        onVoltar={() => setAba("placar")}
      />
    );
  }

  return (
    <div style={pageStyle}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={onVoltar} style={iconBtn} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "#22231F" }}>Placar</div>
            <div style={{ fontSize: 12, color: "#8A8778" }}>Metas e desempenho de cada departamento</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 7, marginBottom: 16, flexWrap: "wrap" }}>
          {abasVisiveis.map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} style={pilula(aba === k)}>
              {l}{k === "premio" ? " 🔒" : ""}
            </button>
          ))}
        </div>

        {aba === "placar" && <AbaPlacar perfil={perfil} permissoes={permissoes} onAbrirTela={onAbrirTela} />}
        {aba === "cozinha" && veCozinha && (
          <>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 16, padding: 4,
                          background: "#EFE9DA", borderRadius: 12, width: "fit-content", maxWidth: "100%" }}>
              {SUBABAS_COZINHA.map((s) => {
                const ativo = subCozinha === s.chave;
                return (
                  <button key={s.chave} onClick={() => setSubCozinha(s.chave)}
                    style={{ border: "none", borderRadius: 9, padding: "7px 13px", fontSize: 12.5, fontWeight: 700,
                             cursor: "pointer", fontFamily: "inherit",
                             background: ativo ? "#FFFFFF" : "transparent", color: ativo ? "#22231F" : "#55534A",
                             boxShadow: ativo ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}>
                    {s.label}
                  </button>
                );
              })}
            </div>
            <Desempenho embutido perfil={perfil} permissoes={permissoes}
              abaExterna={subCozinha} onIrPara={(a) => setSubCozinha(a)} />
          </>
        )}
        {aba === "metas" && <AbaMetas perfil={perfil} />}
        {aba === "como" && <ComoFunciona />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba Placar
// ---------------------------------------------------------------------------
function AbaPlacar({ perfil, permissoes, onAbrirTela }) {
  const [modo, setModo] = useState("mes");
  const [ancora, setAncora] = useState(ultimaNoiteFechada());
  const [dados, setDados] = useState(null);
  const [anterior, setAnterior] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [aberto, setAberto] = useState(null); // cartão com a lista aberta
  const [pesos, setPesos] = useState(null);

  // Peso de cada noite da semana: uma vez por abertura (migração 273).
  useEffect(() => {
    let vivo = true;
    supabase.rpc("placar_pesos_noite").then(({ data, error }) => {
      if (vivo && !error && data && Object.keys(data).length) setPesos(data);
    });
    return () => { vivo = false; };
  }, []);

  const periodo = useMemo(() => periodoDe(modo, ancora), [modo, ancora]);
  const periodoAnterior = useMemo(() => periodoDe(modo, andar(modo, ancora, -1)), [modo, ancora]);

  // Cada busca ganha um número. Se você troca de Mês para Noite antes do mês
  // terminar de chegar, a resposta do mês (mais lenta) chegava depois e
  // tomava o lugar da noite. Agora só vale a resposta da última busca.
  const buscaAtual = useRef(0);

  const carregar = useCallback(async () => {
    const minhaBusca = ++buscaAtual.current;
    setCarregando(true);
    setErro(null);
    setDados(null);
    setAnterior(null);
    const [atual, ant, est] = await Promise.all([
      supabase.rpc("placar_resumo", { p_inicio: periodo.inicio, p_fim: periodo.fim }),
      supabase.rpc("placar_resumo", { p_inicio: periodoAnterior.inicio, p_fim: periodoAnterior.fim }),
      supabase.rpc("placar_estacoes_resumo", { p_inicio: periodo.inicio, p_fim: periodo.fim }),
    ]);
    if (minhaBusca !== buscaAtual.current) return; // chegou atrasada: outro período já foi pedido
    if (atual.error) {
      setErro(/placar_resumo/.test(atual.error.message || "")
        ? "Falta rodar a migração 250 no Supabase (SQL Editor)."
        : atual.error.message);
      setDados(null);
    } else {
      // Sem a migração 252, os cartões das estações ficam cinza com o aviso.
      const estacoesErro = est.error
        ? (/placar_estacoes_resumo/.test(est.error.message || "") ? "falta rodar a migração 252" : est.error.message)
        : null;
      setDados({ ...atual.data, estacoes: est.error ? null : est.data, estacoesErro });
      setAnterior(ant.error ? null : ant.data);
    }
    setCarregando(false);
  }, [periodo, periodoAnterior]);

  useEffect(() => { carregar(); }, [carregar]);

  // Contexto do período, para as metas que crescem com o tamanho dele.
  const ctx = useMemo(() => {
    const mes = periodoDe("mes", periodo.inicio);
    const noitesMes = noitesAbertas(mes.inicio, mes.fim);
    const noitesPeriodo = noitesAbertas(periodo.inicio, periodo.fim);
    const emAndamento = periodo.fim > ultimaNoiteFechada();
    return {
      noitesMes, noitesTotal: noitesPeriodo,
      fator: noitesMes ? noitesPeriodo / noitesMes : 1,
      projetar: emAndamento && modo !== "noite",
      modo, periodo, pesos, temPesos: !!pesos,
    };
  }, [periodo, modo, pesos]);

  const cartoes = useMemo(() => {
    if (!dados) return [];
    const metas = dados.metas || {};
    return DEPARTAMENTOS.map((dep) => ({
      ...dep,
      cartoes: dep.cartoes.map((c) => avaliar(c, dados, anterior, metas, ctx)),
    }));
  }, [dados, anterior, ctx]);

  const contagem = useMemo(() => {
    const t = { g: 0, y: 0, r: 0, n: 0 };
    cartoes.forEach((d) => d.cartoes.forEach((c) => { t[c.cor] += 1; }));
    return t;
  }, [cartoes]);

  const vermelhos = cartoes.flatMap((d) => d.cartoes.filter((c) => c.cor === "r"));
  const total = contagem.g + contagem.y + contagem.r + contagem.n;
  const podeAvancar = periodoDe(modo, andar(modo, ancora, 1)).inicio <= ultimaNoiteFechada();

  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ display: "flex", background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10, overflow: "hidden" }}>
          {[["noite", "Noite"], ["semana", "Semana"], ["mes", "Mês"]].map(([k, l]) => (
            <button key={k} onClick={() => setModo(k)} style={{
              border: "none", padding: "7px 14px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              background: modo === k ? "#F0EBDD" : "transparent", color: modo === k ? "#22231F" : "#5F5E5A",
            }}>{l}</button>
          ))}
        </div>
        <button onClick={() => setAncora(andar(modo, ancora, -1))} style={iconBtn} aria-label="Anterior"><ChevronLeft size={16} /></button>
        <div style={{ fontSize: 13.5, color: "#22231F" }}>
          <b>{nomePeriodo(modo, periodo)}</b>
          {dados && modo !== "noite" && (
            <span style={{ color: "#8A8778" }}> · {dados.noites} de {ctx.noitesTotal} noites</span>
          )}
        </div>
        <button onClick={() => podeAvancar && setAncora(andar(modo, ancora, 1))} disabled={!podeAvancar}
          style={{ ...iconBtn, opacity: podeAvancar ? 1 : 0.35 }} aria-label="Próximo"><ChevronRight size={16} /></button>
      </div>

      {carregando && (
        <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
          <Loader2 size={16} className="spin" /> Juntando os números…
        </div>
      )}
      {!carregando && erro && <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>}

      {!carregando && dados && !dados.apurado_ate && (
        <div style={avisoBloqueio}><AlertTriangle size={16} /> Esta noite ainda não fechou: os números entram depois das 05:30.</div>
      )}

      {!carregando && dados && dados.apurado_ate && (
        <>
          <div style={{ ...cardStyle, padding: "16px 18px", display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap", marginBottom: 18, borderRadius: 14 }}>
            <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: -1 }}>
              {contagem.g} <span style={{ fontSize: 15, color: "#8A8778", fontWeight: 600 }}>de {total} na meta</span>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Etiqueta cor="g">{contagem.g} na meta</Etiqueta>
              <Etiqueta cor="y">{contagem.y} perto</Etiqueta>
              <Etiqueta cor="r">{contagem.r} abaixo</Etiqueta>
              {contagem.n > 0 && <Etiqueta cor="n">{contagem.n} sem dado</Etiqueta>}
            </div>
            <div style={{ fontSize: 13, color: "#5F5E5A", flex: 1, minWidth: 240, lineHeight: 1.5 }}>
              {vermelhos.length > 0 ? (
                <>O que mais pesa agora: {vermelhos.slice(0, 3).map((c, i) => (
                  <span key={c.chave}>{i > 0 ? (i === Math.min(vermelhos.length, 3) - 1 ? " e " : ", ") : ""}<b>{c.nome} em {c.texto}</b></span>
                ))}. </>
              ) : <>Nenhum número longe da meta. </>}
              Toque em qualquer cartão para ver os itens que deram aquele resultado.
            </div>
          </div>

          {cartoes.map((dep) => (
            <div key={dep.chave} style={{ marginBottom: 18 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "0 2px 8px", flexWrap: "wrap" }}>
                <b style={{ fontSize: 15 }}>{dep.nome}</b>
                <span style={{ fontSize: 12, color: "#8A8778" }}>{dep.fonte}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
                {dep.cartoes.map((c) => <Cartao key={c.chave} c={c} onAbrir={() => c.detalhe && setAberto(c)} />)}
              </div>
            </div>
          ))}

          <div style={{ fontSize: 12, color: "#8A8778", lineHeight: 1.5, marginTop: 6 }}>
            Apurado até a noite de {noiteCurta(dados.apurado_ate)}. A noite de hoje entra amanhã, depois das 05:30.
          </div>
        </>
      )}

      {aberto && (
        <Detalhe
          onAbrirTela={onAbrirTela}
          cartao={aberto}
          periodo={periodo}
          nomePeriodo={nomePeriodo(modo, periodo)}
          metas={dados?.metas || {}}
          ctx={ctx}
          perfil={perfil}
          permissoes={permissoes}
          onFechar={() => setAberto(null)}
        />
      )}
    </>
  );
}

function avaliar(c, d, ant, metas, ctx) {
  if (c.semDado) return { ...c, cor: "n", texto: "—", linhaMeta: c.semDado };
  if (c.soSemanaOuMes && ctx.modo === "noite") {
    return { ...c, cor: "n", texto: "—", linhaMeta: "só na semana ou no mês", detalhe: null };
  }
  const semDado = c.semDadoSe ? c.semDadoSe(d) : null;
  const v = c.v(d);
  if (semDado || v == null || Number.isNaN(v)) {
    return {
      ...c, cor: "n", texto: "—", linhaMeta: semDado || "sem dado no período",
      extra: c.extraCinza ? c.extraCinza(d, metas) : null, extraRuim: false,
    };
  }
  // Meta do mês × noites do período ÷ noites do mês, nos números que somam.
  let meta = metas[c.chave] == null ? null : Number(metas[c.chave]);
  if (meta != null && c.porNoite && ctx.temPesos && ctx.periodo) {
    // Peso das noites do período contra o peso do mês (migração 273).
    const mes = periodoDe("mes", ctx.periodo.inicio);
    const somaMes = somaPesos(ctx.pesos, mes.inicio, mes.fim, c.porNoite);
    const somaPer = somaPesos(ctx.pesos, ctx.periodo.inicio, ctx.periodo.fim, c.porNoite);
    if (somaMes > 0) {
      meta = c.soma ? meta * somaPer / somaMes
        : meta * (somaPer / Math.max(1, ctx.noitesTotal)) / (somaMes / Math.max(1, ctx.noitesMes));
    }
  } else if (meta != null && c.soma) meta *= ctx.fator;
  const comparar = c.comparar ? c.comparar(d, ctx) : v;
  const cor = c.corFixa ? c.corFixa(v) : corDe(comparar, meta, c.menor);

  // Comparação com o período anterior (quando dá para comparar).
  let tendencia = null;
  if (ant && ant.apurado_ate && !c.soma) {
    const va = c.v(ant);
    if (va != null && !Number.isNaN(va)) {
      const dif = v - va;
      if (Math.abs(dif) > 1e-9) {
        const melhor = c.menor ? dif < 0 : dif > 0;
        const txt = c.un === "pts" ? `${num(Math.abs(dif), 1)} pts`
          : c.un === "R$" ? brl(Math.abs(dif))
          : c.un === "min" ? `${num(Math.abs(dif), 1)} min`
          : num(Math.abs(dif), 1);
        tendencia = { texto: `${dif > 0 ? "▲" : "▼"} ${txt} vs período anterior`, melhor };
      }
    }
  }

  const extra = c.extra ? c.extra(d, meta, v) : null;
  return {
    ...c, valor: v, meta, cor, texto: c.fmt(v),
    linhaMeta: meta == null && !c.semMeta ? "" : c.meta(meta, d, ctx),
    extra, tendencia,
    extraRuim: typeof c.extraRuim === "function" ? c.extraRuim(d) : c.extraRuim,
    barra: meta && !c.semMeta ? Math.max(4, Math.min(100, c.menor ? (meta / Math.max(comparar, 1e-9)) * 100 : (comparar / meta) * 100)) : null,
  };
}

function Etiqueta({ cor, children }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 700, padding: "5px 11px", borderRadius: 99, background: CORES[cor].fundo, color: CORES[cor].texto }}>
      {children}
    </span>
  );
}

function Cartao({ c, onAbrir }) {
  const cor = CORES[c.cor];
  const clicavel = !!c.detalhe;
  return (
    <div onClick={onAbrir} role={clicavel ? "button" : undefined} tabIndex={clicavel ? 0 : undefined}
      onKeyDown={(e) => { if (clicavel && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onAbrir(); } }}
      style={{
        background: "#FFFFFF", border: "1px solid #E8E2D2", borderLeft: `5px solid ${cor.borda}`, borderRadius: 12,
        padding: "12px 14px", cursor: clicavel ? "pointer" : "default", minWidth: 0,
      }}>
      <div style={{ fontSize: 11.5, color: "#8A8778", fontWeight: 600, display: "flex", justifyContent: "space-between", gap: 6 }}>
        <span>{c.nome}</span>
        {c.premio && <span style={{ fontSize: 10.5, fontWeight: 700, color: "#6B2FBF", background: "#F1E9FB", padding: "1px 6px", borderRadius: 5 }}>prêmio</span>}
      </div>
      <div style={{ fontSize: 24, fontWeight: 800, margin: "4px 0 2px", letterSpacing: -0.5 }}>{c.texto}</div>
      <div style={{ fontSize: 11.5, color: "#5F5E5A" }}>{c.linhaMeta}</div>
      {c.barra != null && (
        <div style={{ height: 6, borderRadius: 9, background: "#F0EBDD", marginTop: 8, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${c.barra}%`, background: cor.borda, borderRadius: 9 }} />
        </div>
      )}
      {c.extra && <div style={{ fontSize: 11.5, marginTop: 6, color: c.extraRuim ? "#A32D2D" : "#5F5E5A" }}>{c.extra}</div>}
      {c.tendencia && (
        <div style={{ fontSize: 11.5, marginTop: 4, color: c.tendencia.melhor ? "#0F6E56" : "#A32D2D" }}>{c.tendencia.texto}</div>
      )}
      {clicavel && <div style={{ fontSize: 11, color: "#8A6A0F", fontWeight: 600, marginTop: 6 }}>ver os itens ›</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A lista que abre ao tocar no cartão
// ---------------------------------------------------------------------------
function Detalhe({ cartao, periodo, nomePeriodo: rotulo, metas, ctx, perfil, permissoes, onFechar, onAbrirTela }) {
  const def = DETALHES[cartao.detalhe];
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState(null);
  const [filtro, setFiltro] = useState(null);

  useEffect(() => {
    let vivo = true;
    setLinhas(null); setErro(null); setFiltro(null);
    const chamada = def.chamada
      ? def.chamada(periodo)
      : supabase.rpc("placar_detalhe", { p_chave: def.fonte || cartao.detalhe, p_inicio: periodo.inicio, p_fim: periodo.fim });
    chamada
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) setErro(error.message); else setLinhas(Array.isArray(data) ? data : []);
      });
    return () => { vivo = false; };
  }, [cartao.detalhe, def.fonte, periodo.inicio, periodo.fim]);

  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);

  // Meta que cada linha usa para pintar de verde ou vermelho.
  const metaLinha = def.metaLinha ? def.metaLinha(metas, ctx) : Number(metas[cartao.chave]);

  const opcoes = def.filtro
    ? def.filtro.opcoes.map((o) => (Array.isArray(o) ? o : [o, o]))
    : [];
  const visiveis = (linhas || []).filter((l) => filtro == null || l[def.filtro.campo] === filtro);

  const [telaChave, telaNome] = def.tela || [];
  const podeAbrirTela = telaChave && (perfil?.is_admin || podeVer(permissoes, telaChave.split("/")[0]));

  function baixar() {
    const cab = def.colunas.map(([n]) => n || "");
    const corpo = visiveis.map((l) => def.colunas.map(([, f]) => String(f(l) ?? "")));
    const csv = [cab, ...corpo].map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `placar_${cartao.chave}_${periodo.inicio}_${periodo.fim}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget) onFechar(); }} style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", display: "flex", alignItems: "flex-start",
      justifyContent: "center", padding: "40px 12px", overflow: "auto", zIndex: 50,
    }}>
      <div style={{ background: "#FFFFFF", borderRadius: 16, maxWidth: 680, width: "100%", padding: "18px 20px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{def.titulo} · {cartao.texto}</div>
          <button onClick={onFechar} style={{ ...iconBtn, border: "none" }} aria-label="Fechar"><X size={18} /></button>
        </div>
        <div style={{ fontSize: 12.5, color: "#5F5E5A", margin: "4px 0 12px", lineHeight: 1.5 }}>
          {rotulo}. {def.descricao}
        </div>

        {opcoes.length > 0 && linhas && (
          <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
            <button onClick={() => setFiltro(null)} style={chip(filtro == null)}>Todos ({linhas.length})</button>
            {opcoes.map(([valor, nome]) => (
              <button key={String(valor)} onClick={() => setFiltro(valor)} style={chip(filtro === valor)}>
                {nome} ({linhas.filter((l) => l[def.filtro.campo] === valor).length})
              </button>
            ))}
          </div>
        )}

        {!linhas && !erro && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13, padding: "12px 0" }}>
            <Loader2 size={16} className="spin" /> Buscando os itens…
          </div>
        )}
        {erro && <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>}

        {linhas && visiveis.length === 0 && (
          <div style={{ fontSize: 13, color: "#8A8778", padding: "12px 0" }}>Nenhum item neste período.</div>
        )}

        {linhas && visiveis.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr>
                  {def.colunas.map(([nome, , , direita], i) => (
                    <th key={i} style={{ textAlign: direita ? "right" : "left", fontSize: 11, color: "#8A8778", fontWeight: 600, padding: "6px", borderBottom: "1px solid #E8E2D2", whiteSpace: "nowrap" }}>{nome}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((l, i) => {
                  // Meta da própria noite (pelo dia da semana) quando o detalhe tem.
                  const mLinha = def.metaPorLinha ? def.metaPorLinha(l, metas, ctx) : metaLinha;
                  return (
                  <tr key={i}>
                    {def.colunas.map(([, f, tom, direita], j) => {
                      const t = tom ? tom(l, mLinha) : null;
                      return (
                        <td key={j} style={{
                          padding: "8px 6px", borderBottom: "1px solid #F0EBDD", textAlign: direita ? "right" : "left",
                          whiteSpace: direita ? "nowrap" : "normal",
                          color: t === "ruim" ? "#A32D2D" : t === "bom" ? "#0F6E56" : "#22231F",
                          fontWeight: t ? 700 : 400,
                        }}>{f(l, mLinha)}</td>
                      );
                    })}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 12, color: "#8A8778", gap: 10, flexWrap: "wrap" }}>
          <span>{linhas ? `${visiveis.length} item(ns)${linhas.length >= 60 ? " · mostrando os 60 primeiros" : ""}` : ""}</span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {linhas && visiveis.length > 0 && (
              <button onClick={baixar} style={botao2}><Download size={13} style={{ verticalAlign: -2 }} /> Baixar planilha</button>
            )}
            {podeAbrirTela && (
              <button onClick={() => abrirTela(telaChave, onAbrirTela)} style={botao1}>Abrir {telaNome} ›</button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba Metas
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Faturamento mês a mês (migração 272)
//
// A meta de faturamento varia de mês a mês; as de tempo são fixas. Aqui o
// administrador preenche o ano inteiro. Pedidos e entregas por noite
// acompanham na mesma proporção da meta-base — quem calcula é o banco
// (placar_salvar_faturamento_mes), pra tela e Placar nunca discordarem.
// Mês que já passou fica travado.
// ---------------------------------------------------------------------------
const NOMES_MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
function lerReais(bruto) {
  const t = String(bruto ?? "").replace(/[R$\s]/g, "");
  const texto = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/\.(?=\d{3}(\D|$))/g, "");
  const v = Number(texto);
  return texto === "" || Number.isNaN(v) ? null : v;
}
function MetasDoAno({ isAdmin }) {
  const anoAtual = Number(noiteDeHoje().slice(0, 4));
  const [ano, setAno] = useState(() => (Number(noiteDeHoje().slice(5, 7)) === 12 ? anoAtual + 1 : anoAtual));
  const [linhas, setLinhas] = useState(null);
  const [form, setForm] = useState({});
  const [erro, setErro] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    const { data, error } = await supabase.rpc("placar_metas_ano", { p_ano: ano });
    if (error) {
      setErro(/placar_metas_ano/.test(error.message || "") ? "Falta rodar a migração 272 no Supabase (SQL Editor)." : error.message);
      setLinhas([]);
      return;
    }
    setLinhas(data || []);
    setForm(Object.fromEntries((data || []).map((l) => [l.mes, l.faturamento == null ? "" : brl(l.faturamento)])));
  }, [ano]);
  useEffect(() => { setLinhas(null); setAviso(null); carregar(); }, [carregar]);

  // Prévia enquanto digita: a mesma proporção que o banco usa ao salvar.
  const proporcao = (l, valor, campo) => {
    if (!valor || !Number(l.faturamento) || l[campo] == null) return null;
    if (Number(l.faturamento) === valor) return Number(l[campo]);
    return Math.round(Number(l[campo]) * valor / Number(l.faturamento));
  };

  async function salvar() {
    setSalvando(true); setErro(null); setAviso(null);
    let mudou = 0;
    for (const l of linhas || []) {
      if (l.fechado) continue;
      const v = lerReais(form[l.mes]);
      if (v === null || v <= 0) { setErro(`Confira ${NOMES_MES[Number(l.mes.slice(5, 7)) - 1]}: valor vazio ou inválido.`); setSalvando(false); return; }
      if (Number(l.faturamento) === v) continue;
      const { error } = await supabase.rpc("placar_salvar_faturamento_mes", { p_mes: l.mes, p_valor: v });
      if (error) { setErro(error.message); setSalvando(false); return; }
      mudou += 1;
    }
    setSalvando(false);
    setAviso(mudou ? `${mudou} ${mudou === 1 ? "mês salvo" : "meses salvos"}.` : "Nada mudou.");
    carregar();
  }

  function repetir() {
    const v = window.prompt("Valor para repetir em todos os meses abertos (R$):");
    if (v == null) return;
    const n = lerReais(v);
    if (n === null || n <= 0) { setErro("Valor inválido."); return; }
    setForm((f) => Object.fromEntries(Object.entries(f).map(([mes, atual]) => {
      const l = linhas.find((x) => x.mes === mes);
      return [mes, l && !l.fechado ? brl(n) : atual];
    })));
  }

  const valores = (linhas || []).map((l) => (l.fechado ? Number(l.faturamento || 0) : (lerReais(form[l.mes]) || 0)));
  const totalAno = valores.reduce((a, b) => a + b, 0);
  const sem1 = valores.slice(0, 6).reduce((a, b) => a + b, 0);
  const sem2 = valores.slice(6).reduce((a, b) => a + b, 0);
  const totalAnterior = (linhas || []).reduce((a, l) => a + Number(l.realizado_ano_anterior || 0), 0);
  const th2 = { textAlign: "right", fontWeight: 600, color: "#8A8778", fontSize: 11.5, padding: "6px 4px" };
  const td2 = { textAlign: "right", padding: "6px 4px", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ ...cardStyle, padding: "12px 14px", marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 800, fontSize: 14.5 }}>Faturamento mês a mês</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button onClick={() => setAno((a) => a - 1)} style={iconBtn} aria-label="Ano anterior"><ChevronLeft size={16} /></button>
          <b style={{ fontSize: 14, minWidth: 40, textAlign: "center" }}>{ano}</b>
          <button onClick={() => setAno((a) => a + 1)} style={iconBtn} aria-label="Próximo ano"><ChevronRight size={16} /></button>
        </div>
      </div>
      <div style={{ fontSize: 12, color: "#8A8778", margin: "4px 0 8px" }}>
        Pedidos e entregas por noite acompanham o faturamento na mesma proporção. Mês que já passou fica travado.
      </div>
      {linhas === null ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}><Loader2 size={16} className="spin" /> Carregando…</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
            <thead>
              <tr>
                <th style={{ ...th2, textAlign: "left" }}>Mês</th>
                <th style={th2}>Meta de faturamento</th>
                <th style={th2}>Faturou</th>
                <th style={th2}>Mesmo mês {ano - 1}</th>
                <th style={th2}>Pedidos/noite</th>
                <th style={th2}>Entregas/noite</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => {
                const v = l.fechado ? Number(l.faturamento) : lerReais(form[l.mes]);
                const ped = l.fechado ? l.pedidos_noite : proporcao(l, v, "pedidos_noite");
                const ent = l.fechado ? l.entregas_noite : proporcao(l, v, "entregas_noite");
                const bateu = l.realizado != null && l.faturamento != null ? Number(l.realizado) >= Number(l.faturamento) : null;
                return (
                  <tr key={l.mes} style={{ borderTop: i === 6 ? "2px solid #E8E2D2" : "1px solid #F0EBDD" }}>
                    <td style={{ ...td2, textAlign: "left", fontWeight: 700, color: l.fechado ? "#8A8778" : "#22231F" }}>{NOMES_MES[i]}</td>
                    <td style={td2}>
                      {isAdmin && !l.fechado ? (
                        <input value={form[l.mes] ?? ""} inputMode="decimal"
                          onChange={(e) => setForm((f) => ({ ...f, [l.mes]: e.target.value }))}
                          style={{ width: 120, border: "1px solid #E8E2D2", borderRadius: 8, padding: "5px 8px", fontSize: 13, textAlign: "right", fontFamily: "inherit" }} />
                      ) : (
                        <span style={{ color: l.fechado ? "#8A8778" : undefined }}>{l.faturamento != null ? brl(l.faturamento) : "—"}</span>
                      )}
                    </td>
                    <td style={{ ...td2, fontWeight: 700, color: bateu === null ? "#8A8778" : bateu ? "#2F8F5B" : "#C4432B" }}>
                      {l.realizado != null ? brl(l.realizado) : "—"}
                    </td>
                    <td style={{ ...td2, color: "#8A8778" }}>{l.realizado_ano_anterior != null ? brl(l.realizado_ano_anterior) : "—"}</td>
                    <td style={td2}>{ped ?? "—"}</td>
                    <td style={td2}>{ent ?? "—"}</td>
                  </tr>
                );
              })}
              <tr style={{ borderTop: "2px solid #E8E2D2" }}>
                <td style={{ ...td2, textAlign: "left", fontWeight: 800 }}>Ano</td>
                <td style={{ ...td2, fontWeight: 800 }}>{brl(totalAno)}</td>
                <td style={td2}></td>
                <td style={{ ...td2, color: "#8A8778" }}>{totalAnterior ? brl(totalAnterior) : "—"}</td>
                <td colSpan={2} style={{ ...td2, fontSize: 11.5, color: "#8A8778" }}>1º sem. {brl(sem1)} · 2º sem. {brl(sem2)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {isAdmin && linhas && linhas.some((l) => !l.fechado) && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
          <button onClick={salvar} disabled={salvando} style={{ ...botao1, opacity: salvando ? 0.6 : 1 }}>
            {salvando ? "Salvando…" : `Salvar ${ano}`}
          </button>
          <button onClick={repetir} style={{ ...botao1, background: "#FFFFFF", color: "#22231F", border: "1px solid #E8E2D2" }}>
            Repetir um valor nos meses abertos
          </button>
          {aviso && <span style={{ fontSize: 12.5, color: "#0F6E56" }}>{aviso}</span>}
        </div>
      )}
      {erro && <div style={{ fontSize: 12.5, color: "#A32D2D", marginTop: 8 }}>{erro}</div>}
    </div>
  );
}

// Meta de cada noite da semana no mês atual (migração 273). Só leitura:
// os pesos saem sozinhos dos últimos 90 dias.
function MetasPorNoite({ metas }) {
  const [pesos, setPesos] = useState(undefined);
  useEffect(() => {
    let vivo = true;
    supabase.rpc("placar_pesos_noite").then(({ data, error }) => {
      if (vivo) setPesos(error || !data || !Object.keys(data).length ? null : data);
    });
    return () => { vivo = false; };
  }, []);
  if (pesos === undefined) return null;
  if (pesos === null) {
    return (
      <div style={{ ...cardStyle, padding: "10px 14px", marginBottom: 14, fontSize: 12.5, color: "#8A8778" }}>
        Meta por dia da semana: falta rodar a migração 273 no Supabase (SQL Editor).
      </div>
    );
  }
  const hoje = noiteDeHoje();
  const mes = periodoDe("mes", hoje);
  // Uma data qualquer do mês atual em cada dia da semana, pra usar a conta da tela.
  const dataDoDia = (dow) => {
    for (let d = mes.inicio; d <= mes.fim; d = somarDias(d, 1)) {
      const js = deIso(d).getDay();
      if (String(js === 0 ? 7 : js) === dow) return d;
    }
    return null;
  };
  const nomeMes = deIso(mes.inicio).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const th3 = { textAlign: "right", fontWeight: 600, color: "#8A8778", fontSize: 11.5, padding: "6px 4px" };
  const td3 = { textAlign: "right", padding: "6px 4px", fontVariantNumeric: "tabular-nums" };
  return (
    <div style={{ ...cardStyle, padding: "12px 14px", marginBottom: 14 }}>
      <div style={{ fontWeight: 800, fontSize: 14.5 }}>Meta de cada noite</div>
      <div style={{ fontSize: 12, color: "#8A8778", margin: "4px 0 8px" }}>
        {nomeMes} · repartida pelo movimento de cada dia nos últimos 90 dias. Recalcula sozinha.
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>
            <th style={{ ...th3, textAlign: "left" }}>Noite</th>
            <th style={th3}>Pedidos</th>
            <th style={th3}>Entregas</th>
            <th style={th3}>Faturamento</th>
          </tr>
        </thead>
        <tbody>
          {DIAS_SEMANA_PESO.map(([dow, nome]) => {
            const d = dataDoDia(dow);
            const ped = d ? metaDaNoite(pesos, d, "ped", metas.pedidos_noite) : null;
            const ent = d ? metaDaNoite(pesos, d, "ent", metas.entregas_noite) : null;
            const fat = d ? metaDaNoite(pesos, d, "fat", metas.faturamento, true) : null;
            return (
              <tr key={dow} style={{ borderTop: "1px solid #F0EBDD" }}>
                <td style={{ ...td3, textAlign: "left", fontWeight: 700 }}>{nome}</td>
                <td style={td3}>{ped == null ? "—" : num(ped, 0)}</td>
                <td style={td3}>{ent == null ? "—" : num(ent, 0)}</td>
                <td style={td3}>{fat == null ? "—" : brl(fat)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 8 }}>
        Somando todas as noites do mês, dá a meta do mês. Mudou a meta do mês, as noites mudam junto.
      </div>
    </div>
  );
}

function AbaMetas({ perfil, lista = META_INFO, rpcMetas = "placar_resumo", compacto = false }) {
  const isAdmin = !!perfil?.is_admin;
  const [metas, setMetas] = useState(null);
  const [form, setForm] = useState({});
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState(null);

  const carregar = useCallback(async () => {
    // Período de uma noite: só para ler as metas que valem agora.
    const { data, error } = await supabase.rpc(rpcMetas, { p_inicio: noiteDeHoje(), p_fim: noiteDeHoje() });
    if (error) {
      const falta = new RegExp(rpcMetas).test(error.message || "");
      setErro(falta ? `Falta rodar a migração ${rpcMetas === "placar_resumo" ? "250" : "254"} no Supabase (SQL Editor).` : error.message);
      return;
    }
    const m = data?.metas || {};
    setMetas(m);
    setForm(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v).replace(".", ",")])));
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  async function salvar() {
    setSalvando(true); setErro(null); setAviso(null);
    let mudou = 0;
    for (const [chave] of lista.filter(([k]) => metas[k] != null)) {
      // "1.500,50" e "4,7" viram número; "4.7" (com ponto) também vale.
      const bruto = String(form[chave] ?? "").trim();
      const texto = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : bruto;
      const valor = Number(texto);
      if (texto === "" || Number.isNaN(valor)) { setErro("Confira os números: tem meta vazia ou inválida."); setSalvando(false); return; }
      if (Number(metas[chave]) === valor) continue;
      const { error } = await supabase.rpc("placar_salvar_meta", { p_chave: chave, p_valor: valor });
      if (error) { setErro(error.message); setSalvando(false); return; }
      mudou += 1;
    }
    setSalvando(false);
    setAviso(mudou ? `${mudou} meta(s) salva(s). Valem a partir deste mês.` : "Nada mudou.");
    carregar();
  }

  if (erro && !metas) return <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>;
  if (!metas) {
    return (
      <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
        <Loader2 size={16} className="spin" /> Carregando as metas…
      </div>
    );
  }

  return (
    <>
      {!compacto && <MetasDoAno isAdmin={isAdmin} />}
      {!compacto && <MetasPorNoite metas={metas} />}
      <div style={{ ...cardStyle, padding: "6px 14px" }}>
        {lista.filter(([k]) => metas[k] != null).map(([chave, nome, un]) => (
          <div key={chave} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: "1px solid #F0EBDD", fontSize: 13, gap: 10 }}>
            <span>{nome}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {isAdmin ? (
                <input value={form[chave] ?? ""} inputMode="decimal"
                  onChange={(e) => setForm((f) => ({ ...f, [chave]: e.target.value }))}
                  style={{ width: 96, border: "1px solid #E8E2D2", borderRadius: 8, padding: "6px 8px", fontSize: 13, textAlign: "right", fontFamily: "inherit" }} />
              ) : (
                <b>{num(metas[chave], Number(metas[chave]) % 1 ? 1 : 0)}</b>
              )}
              <span style={{ color: "#8A8778", fontSize: 11.5, width: 28 }}>{un}</span>
            </span>
          </div>
        ))}
      </div>
      {isAdmin && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
          <button onClick={salvar} disabled={salvando} style={{ ...botao1, opacity: salvando ? 0.6 : 1 }}>
            {salvando ? "Salvando…" : "Salvar metas"}
          </button>
          {aviso && <span style={{ fontSize: 12.5, color: "#0F6E56" }}>{aviso}</span>}
          {erro && <span style={{ fontSize: 12.5, color: "#A32D2D" }}>{erro}</span>}
        </div>
      )}
      {!compacto && <div style={notaStyle}>
        {isAdmin ? "Só o administrador muda as metas." : "As metas são definidas pelo administrador."} Cada mês guarda as metas que valiam
        nele: mudar hoje vale deste mês em diante e não reescreve o placar dos meses passados.
        As metas de tempo de lanche, tempo de entrega, cancelamentos, Google e checklists aqui são só a linha do Placar;
        o prêmio da gerente usa a régua dele, na aba Prêmio da gerente.
      </div>}
    </>
  );
}

// ---------------------------------------------------------------------------
// Como funciona
// ---------------------------------------------------------------------------
function ComoFunciona() {
  return (
    <div style={{ ...cardStyle, fontSize: 13, color: "#3D3B35", lineHeight: 1.6 }}>
      <p style={{ marginTop: 0 }}><b>O que é.</b> O Placar junta, numa tela só, os números de cada departamento contra uma meta: cozinha, entrega, salão, vendas, gente e compras. Os números de clientes (quem voltou e quem aceitou mensagens) ficam no CRM → Clientes.</p>
      <p><b>As cores.</b> Verde: na meta. Amarelo: perto, até 10% fora. Vermelho: longe da meta. Cinza: ainda não medido.</p>
      <p><b>O período.</b> Noite, semana (terça a domingo) ou mês. A noite vai das 17h às 04h e conta pelo dia em que abriu. A noite de hoje entra amanhã, depois que o robô baixa as vendas às 05:30.</p>
      <p><b>Metas que somam.</b> Faturamento e hora extra crescem com o período: numa semana, a meta é a do mês dividida pelas noites. No mês em andamento, o faturamento compara a projeção (média por noite × noites do mês).</p>
      <p><b>Tocar no cartão.</b> Abre a lista do que deu aquele número, do pior para o melhor, com a planilha para baixar e o atalho para a tela de origem.</p>
      <p><b>Tempo de lanche.</b> Média do aceito até o pronto no KDS. Pedido sem "pronto" entra como 18 min, igual ao prêmio: não vale a pena deixar de marcar.</p>
      <p><b>Tempo por estação.</b> O CardápioWeb marca "pronto" no pedido inteiro, não em cada item. Por isso o tempo da chapa é o tempo dos pedidos que têm item da chapa; pedido com lanche e açaí conta nas duas estações. A média só usa os pedidos marcados, e o cartão mostra junto quantos ficaram sem "pronto". Quando quase ninguém marca, o cartão fica cinza. A estação vem do cadastro do prato, em Fichas técnicas.</p>
      <p style={{ marginBottom: 0 }}><b>O prêmio.</b> A etiqueta <span style={{ fontSize: 10.5, fontWeight: 700, color: "#6B2FBF", background: "#F1E9FB", padding: "1px 6px", borderRadius: 5 }}>prêmio</span> marca os números que pagam a gerente. O cálculo do prêmio continua na aba Prêmio da gerente, com as réguas dele.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------
const pageStyle = {
  fontFamily: "'Inter', system-ui, sans-serif", background: "#F6F1E7", padding: 20,
  minHeight: "100vh", boxSizing: "border-box", color: "#22231F",
};
const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, minWidth: 0 };
const iconBtn = {
  width: 34, height: 34, borderRadius: 8, border: "1px solid #E8E2D2", background: "#FFFFFF",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#22231F", flexShrink: 0,
};
const avisoBloqueio = {
  display: "flex", alignItems: "center", gap: 8, background: "#FBF3D9",
  border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13,
};
const notaStyle = {
  background: "#FFFDF6", border: "1px dashed #D6CFBD", borderRadius: 12, padding: "12px 14px",
  fontSize: 12.5, color: "#5F5E5A", lineHeight: 1.55, marginTop: 16,
};
const botao1 = {
  background: "#22231F", color: "#FFFFFF", border: "none", borderRadius: 9, padding: "8px 13px",
  fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
};
const botao2 = {
  background: "#F6F1E7", color: "#22231F", border: "none", borderRadius: 9, padding: "8px 13px",
  fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
};
function pilula(on) {
  return {
    border: "1px solid " + (on ? "#22231F" : "#E8E2D2"),
    background: on ? "#22231F" : "#FFFFFF",
    color: on ? "#F3EFE3" : "#55534A",
    borderRadius: 999, padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
  };
}
function chip(on) {
  return {
    fontSize: 11.5, padding: "4px 10px", borderRadius: 99, border: "none", cursor: "pointer", fontFamily: "inherit",
    background: on ? "#22231F" : "#F6F1E7", color: on ? "#FFFFFF" : "#5F5E5A", fontWeight: 700,
  };
}

// ---------------------------------------------------------------------------
// PlacarClientes: os dois números de clientes, no topo do CRM → Clientes.
// Mesmo cálculo, cores e lista do Placar, pela migração 254 (a atendente
// do CRM vê, sem precisar da permissão do Placar). Metas: só administrador.
// ---------------------------------------------------------------------------
export function PlacarClientes({ perfil, permissoes }) {
  const [modo, setModo] = useState("mes");
  const [ancora, setAncora] = useState(ultimaNoiteFechada());
  const [dados, setDados] = useState(null);
  const [anterior, setAnterior] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [aberto, setAberto] = useState(null);
  const [verMetas, setVerMetas] = useState(false);

  const periodo = useMemo(() => periodoDe(modo, ancora), [modo, ancora]);
  const periodoAnterior = useMemo(() => periodoDe(modo, andar(modo, ancora, -1)), [modo, ancora]);

  // Só vale a resposta da última busca (ver AbaPlacar).
  const buscaAtual = useRef(0);
  const carregar = useCallback(async () => {
    const minhaBusca = ++buscaAtual.current;
    setCarregando(true); setErro(null); setDados(null); setAnterior(null);
    const [atual, ant] = await Promise.all([
      supabase.rpc("crm_placar_clientes", { p_inicio: periodo.inicio, p_fim: periodo.fim }),
      supabase.rpc("crm_placar_clientes", { p_inicio: periodoAnterior.inicio, p_fim: periodoAnterior.fim }),
    ]);
    if (minhaBusca !== buscaAtual.current) return;
    if (atual.error) {
      setErro(/crm_placar_clientes/.test(atual.error.message || "")
        ? "Falta rodar a migração 254 no Supabase (SQL Editor)." : atual.error.message);
    } else {
      setDados(atual.data);
      setAnterior(ant.error ? null : ant.data);
    }
    setCarregando(false);
  }, [periodo, periodoAnterior]);

  useEffect(() => { carregar(); }, [carregar]);

  const ctx = useMemo(() => {
    const mes = periodoDe("mes", periodo.inicio);
    const noitesMes = noitesAbertas(mes.inicio, mes.fim);
    const noitesPeriodo = noitesAbertas(periodo.inicio, periodo.fim);
    return { noitesMes, noitesTotal: noitesPeriodo, fator: noitesMes ? noitesPeriodo / noitesMes : 1, projetar: false, modo };
  }, [periodo, modo]);

  const cartoes = useMemo(() => (dados && dados.apurado_ate
    ? CARTOES_CLIENTES.map((c) => avaliar(c, dados, anterior, dados.metas || {}, ctx)) : []), [dados, anterior, ctx]);
  const podeAvancar = periodoDe(modo, andar(modo, ancora, 1)).inicio <= ultimaNoiteFechada();
  const isAdmin = !!perfil?.is_admin || !!dados?.eh_admin;

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10, overflow: "hidden" }}>
          {[["noite", "Noite"], ["semana", "Semana"], ["mes", "Mês"]].map(([k, l]) => (
            <button key={k} onClick={() => setModo(k)} style={{
              border: "none", padding: "7px 14px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              background: modo === k ? "#F0EBDD" : "transparent", color: modo === k ? "#22231F" : "#5F5E5A",
            }}>{l}</button>
          ))}
        </div>
        <button onClick={() => setAncora(andar(modo, ancora, -1))} style={iconBtn} aria-label="Anterior"><ChevronLeft size={16} /></button>
        <b style={{ fontSize: 13.5, color: "#22231F" }}>{nomePeriodo(modo, periodo)}</b>
        <button onClick={() => podeAvancar && setAncora(andar(modo, ancora, 1))} disabled={!podeAvancar}
          style={{ ...iconBtn, opacity: podeAvancar ? 1 : 0.35 }} aria-label="Próximo"><ChevronRight size={16} /></button>
        {isAdmin && (
          <button onClick={() => setVerMetas((v) => !v)} style={{ ...botao2, marginLeft: "auto" }}>
            {verMetas ? "Fechar metas" : "Metas"}
          </button>
        )}
      </div>

      {verMetas && isAdmin && (
        <div style={{ marginBottom: 10 }}>
          <AbaMetas perfil={{ ...perfil, is_admin: true }} lista={META_INFO_CLIENTES} rpcMetas="crm_placar_clientes" compacto />
        </div>
      )}

      {carregando && (
        <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
          <Loader2 size={16} className="spin" /> Juntando os números…
        </div>
      )}
      {!carregando && erro && <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>}
      {!carregando && dados && !dados.apurado_ate && (
        <div style={avisoBloqueio}><AlertTriangle size={16} /> Esta noite ainda não fechou: os números entram depois das 05:30.</div>
      )}
      {!carregando && cartoes.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10 }}>
          {cartoes.map((c) => <Cartao key={c.chave} c={c} onAbrir={() => c.detalhe && setAberto(c)} />)}
        </div>
      )}

      {aberto && (
        <Detalhe
          cartao={aberto}
          periodo={periodo}
          nomePeriodo={nomePeriodo(modo, periodo)}
          metas={dados?.metas || {}}
          ctx={ctx}
          perfil={perfil}
          permissoes={permissoes}
          onFechar={() => setAberto(null)}
        />
      )}
    </div>
  );
}

// ===== PainelGerente.jsx =====
// Prêmio da gerência por KPI, modelo novo (combinado com o Clécio em
// 17/12/2026; substitui o plano de 09/12 com 4 KPIs em faixas).
//
//   * Duas pessoas: a GERENTE (Luísa: cozinha, pedido do dia, qualidade)
//     e a SUBGERENTE (Lidiane: salão, delivery, sorvetes, recibos).
//   * Cada uma tem uma nota de 0 a 100 no mês. Cada KPI vale X pontos:
//       - no "zera" ou pior → 0%
//       - na meta → 100%
//       - na supermeta ou melhor → 130% (teto)
//     e entre um ponto e outro o percentual anda em linha reta.
//     Checklist não tem supermeta: 100% é o máximo.
//   * Prêmio = nota × valor máximo de cada uma (Luísa R$ 2.500,
//     Lidiane R$ 1.500). Com tudo na supermeta, chega a 130%.
//   * Falta injustificada ou advertência no mês zera o prêmio de quem teve.
//   * Transição só da gerente (ela ganhava % do faturamento): meses 1 e 2
//     pagam o MAIOR entre o modelo antigo e o novo; mês 3 tem prêmio
//     mínimo de R$ 1.500; depois, só o modelo novo.
//
// Os números vêm da função painel_gerente (migrações 229 e 245):
//   * tempo de lanche: média do aceito → pronto no KDS. Pedido sem
//     "pronto" entra na média como 18 min (o ponto que zera), para não
//     valer a pena deixar de marcar.
//   * tempo de entrega: delivery, do pedido criado ao fechado.
//   * cancelamentos e faturamento: o cache de pedidos.
//   * checklists: registros_checklist, separados por setor. Conta o que
//     foi feito, em qualquer horário da noite (Clécio, 17/12/2026).
//   * CMV real × ficha: função painel_gerente_cmv (migração 246). CMV da
//     ficha igual ao do DRE; a perda além da ficha sai das contagens de
//     estoque do mês (o que o sistema esperava − o contado, × custo).
//   * Google, recibos e advertências: gerente_premio_mes, que só o
//     administrador lança.
//
// Quem vê o quê: administrador vê as duas e lança; cargo Gerente vê só o
// cartão da gerente; cargo Subgerente vê só o da subgerente.
// Chave de permissão: "gerente" (lib/permissoes.js, modulos e
// cargo_permissoes).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, AlertTriangle, Lock } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// ---------------------------------------------------------------------------
// Regras do plano
// ---------------------------------------------------------------------------
const FIXO = 2200;
const GARANTIA_MES3 = 1500;     // prêmio mínimo da gerente no mês 3
const TETO = 130;               // supermeta: até 130%
const PENALIDADE_GOOGLE = 10;   // pontos percentuais por avaliação sem resposta
const TEMPO_SEM_PRONTO = 18;    // pedido sem "pronto" entra na média com isso

// zera, meta e supermeta de cada KPI. "menor" = quanto menor, melhor.
const METAS = {
  tempo:        { zera: 18,  meta: 12,  sup: 10,  un: "min", menor: true },
  entrega:      { zera: 60,  meta: 35,  sup: 30,  un: "min", menor: true },
  cmv:          { zera: 5,   meta: 2,   sup: 1,   un: "pts", menor: true },
  checklist:    { zera: 80,  meta: 100, sup: null, un: "%",  menor: false },
  cancelamento: { zera: 4,   meta: 1.5, sup: 0.8, un: "%",  menor: true },
  google:       { zera: 4.3, meta: 4.7, sup: 4.9, un: "",   menor: false },
  faturamento:  { zera: 100, meta: 140, sup: 160, un: "mil", menor: false },
};

// Setores do checklist de cada uma.
const SETORES_GERENTE = ["chapa", "cozinha", "espetinho", "gerencia"];
const SETORES_SUB = ["caixa", "garcom", "bar"];

const PESSOAS = {
  gerente: {
    nome: "Luísa", cargo: "Gerente", area: "cozinha, pedido do dia e qualidade", maximo: 2500,
    pesos: { tempo: 20, cmv: 35, checklist: 15, cancelamento: 10, google: 10, faturamento: 10 },
  },
  sub: {
    nome: "Lidiane", cargo: "Subgerente", area: "salão, delivery, sorvetes e recibos", maximo: 1500,
    pesos: { entrega: 30, checklist: 25, cancelamento: 25, google: 10, faturamento: 10 },
  },
};

const FASES = {
  antes:    "antes do plano",
  mes1:     "mês 1 da transição",
  mes2:     "mês 2 da transição",
  mes3:     "mês 3 da transição",
  completo: "modelo novo",
};

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function pad(n) { return String(n).padStart(2, "0"); }
function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function brl0(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
function num(v, casas = 1) {
  return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });
}
function arred(v, casas) { const f = 10 ** casas; return Math.round((Number(v) || 0) * f) / f; }
function dataCurta(iso) { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}`; }
function nomeMes(iso) {
  const [a, m] = String(iso).split("-").map(Number);
  const n = NOMES_MES[m - 1];
  return `${n[0].toUpperCase()}${n.slice(1)} de ${a}`;
}
function nomeMesCurto(iso) {
  const [a, m] = String(iso).split("-").map(Number);
  return `${NOMES_MES[m - 1].slice(0, 3)}/${String(a).slice(2)}`;
}
// A noite das 17h às 04h conta pelo dia em que abriu (corte às 05h).
function mesDaNoiteAtual() {
  const d = new Date(Date.now() - 5 * 3600 * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}
function somarMeses(iso, n) {
  const [a, m] = String(iso).split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}
function irPara(hash) { window.location.hash = hash; }

// Valor do KPI → percentual (0 a 130). Funciona para "menor é melhor" e
// "maior é melhor", porque a conta usa a distância entre os pontos.
function percentual(valor, m) {
  if (valor == null || Number.isNaN(valor)) return 0;
  const t = (valor - m.zera) / (m.meta - m.zera);
  if (t <= 1 || m.sup == null) return Math.max(0, Math.min(1, t)) * 100;
  return 100 + (TETO - 100) * Math.min(1, (valor - m.meta) / (m.sup - m.meta));
}

function fmtMeta(chave) {
  const m = METAS[chave];
  const f = (v) => {
    if (chave === "faturamento") return `R$ ${num(v, 0)} mil`;
    if (chave === "google") return num(v, 1);
    if (chave === "cmv") return `${num(v, 1)} ${v === 1 ? "ponto" : "pontos"}`;
    return `${num(v, 1)}${m.un === "min" ? " min" : m.un}`;
  };
  return { zera: f(m.zera), meta: f(m.meta), sup: m.sup == null ? "não tem" : f(m.sup) };
}

// ---------------------------------------------------------------------------
// A conta do prêmio. Recebe o que a função painel_gerente devolve e
// devolve só dados (nada de função), porque é isso que vai para o
// histórico quando o mês fecha.
// ---------------------------------------------------------------------------
function calcular(d) {
  const cfg = d.config || {};
  const fase = cfg.fase || d.fase || "completo";
  const noitesApuradas = Number(d.noites_apuradas) || 0;
  const noitesNoMes = Number(d.noites_no_mes) || 0;
  const faturamento = Number(d.faturamento) || 0;
  const faturamentoProjetado = noitesApuradas > 0
    ? Math.max(faturamento, (faturamento / noitesApuradas) * noitesNoMes)
    : 0;

  // --- leituras de cada KPI (iguais para quem usa o mesmo KPI) -------------
  const leituras = {};

  {
    const t = d.tempo || {};
    const com = Number(t.com_tempo) || 0;
    const sem = Number(t.sem_pronto) || 0;
    const media = t.media_min != null ? Number(t.media_min) : null;
    const total = com + sem;
    const v = total > 0 ? arred(((media || 0) * com + TEMPO_SEM_PRONTO * sem) / total, 1) : null;
    leituras.tempo = {
      rotulo: "Tempo de lanche", valor: v,
      valorTxt: v == null ? "—" : `${num(v)} min`,
      detalhe: total > 0
        ? `média do aceito ao pronto · ${com} pedidos com "pronto"${media != null ? ` (média ${num(media)} min)` : ""}`
        : "nenhum pedido com tempo no mês",
      obs: sem > 0 ? `${sem} pedidos sem "pronto" no KDS entraram na média como ${TEMPO_SEM_PRONTO} min.` : null,
      link: ["#desempenho", "abrir o Desempenho"],
    };
  }
  {
    const e = d.entrega || {};
    const v = e.media_min != null ? Number(e.media_min) : null;
    leituras.entrega = {
      rotulo: "Tempo de entrega", valor: v,
      valorTxt: v == null ? "—" : `${num(v)} min`,
      detalhe: v == null ? "nenhum delivery com tempo no mês" : `delivery, do pedido ao fechamento · ${Number(e.com_tempo) || 0} pedidos`,
      obs: "Conta até o pedido ser fechado no CardápioWeb. Fechar na hora em que o entregador volta deixa o número certo.",
    };
  }
  {
    const c = d.cmv || {};
    const receita = Number(c.receita) || 0;
    const contagens = Number(c.contagens) || 0;
    const ficha = receita > 0 ? arred((Number(c.cmv_ficha_rs) / receita) * 100, 2) : null;
    const perdas = Number(c.perdas_rs) || 0;
    const v = contagens > 0 && receita > 0 ? arred((perdas / receita) * 100, 2) : null;
    leituras.cmv = {
      rotulo: "CMV real × ficha técnica", valor: v == null ? null : Math.max(0, v),
      valorTxt: v == null ? "—" : `${num(v, 2)} ${Math.abs(v) === 1 ? "ponto" : "pontos"}`,
      detalhe: v == null
        ? `nenhuma contagem de estoque no mês${ficha != null ? ` · CMV pela ficha ${num(ficha, 1)}%` : ""}`
        : `real ${num(ficha + v, 1)}% × ficha ${num(ficha, 1)}% · perda de ${brl0(perdas)} em ${contagens} ${contagens > 1 ? "contagens" : "contagem"}`,
      obs: v == null
        ? "Sem contagem do estoque, este KPI fica zerado. Conte pelo menos uma vez por semana, feita ou conferida por quem não é a gerente."
        : `A perda é o que o sistema esperava ter menos o que foi contado, vezes o custo. Última contagem: ${dataCurta(c.ultima_contagem)}.`,
      link: ["#checklist", "abrir o Checklist (contagem)"],
    };
  }
  {
    const c = d.cancelamentos || {};
    const perdido = Number(c.valor) || 0;
    const v = faturamento > 0 ? arred((perdido / faturamento) * 100, 2) : null;
    const testes = c.testes || [];
    leituras.cancelamento = {
      rotulo: "Cancelamento", valor: v,
      valorTxt: v == null ? "—" : `${num(v, 2)}%`,
      detalhe: `venda perdida ÷ faturamento · ${brl0(perdido)} de ${brl0(faturamento)}`,
      obs: testes.length > 0
        ? `Inclui ${testes.length} "teste${testes.length > 1 ? "s" : ""}" com valor, em horário de serviço, sem dizer quem nem por quê (${brl(testes.reduce((s, x) => s + (Number(x.valor) || 0), 0))}).`
        : null,
    };
  }
  {
    const nota = cfg.google_nota != null ? Number(cfg.google_nota) : null;
    const semResposta = Number(cfg.google_sem_resposta) || 0;
    const qtd = Number(cfg.google_avaliacoes) || 0;
    leituras.google = {
      rotulo: "Google: nota e reclamações", valor: nota, semResposta,
      valorTxt: nota == null ? "—" : num(nota, 2),
      detalhe: nota == null ? "ainda não lançado neste mês" : `nota das avaliações novas do mês · ${qtd} avaliações · ${semResposta} sem resposta`,
      obs: semResposta > 0 ? `Cada reclamação sem resposta tira ${PENALIDADE_GOOGLE} pontos deste KPI (−${semResposta * PENALIDADE_GOOGLE}).` : null,
    };
  }
  {
    const v = faturamentoProjetado > 0 ? arred(faturamentoProjetado / 1000, 1) : null;
    leituras.faturamento = {
      rotulo: "Faturamento", valor: v,
      valorTxt: v == null ? "—" : brl0(faturamentoProjetado),
      detalhe: noitesApuradas < noitesNoMes
        ? `projetado para o mês · ${brl0(faturamento)} em ${noitesApuradas} de ${noitesNoMes} noites`
        : "faturamento do mês",
    };
  }

  const checklist = (setores, recibos) => {
    const linhas = (d.checklists || []).filter((l) => setores.includes(l.setor));
    let esperado = 0, pontos = 0;
    linhas.forEach((l) => {
      esperado += Number(l.esperado) || 0;
      pontos += (Number(l.no_horario) || 0) + (Number(l.fora) || 0);
    });
    const semRecibo = recibos ? Math.min(noitesApuradas, Number(cfg.noites_sem_recibo) || 0) : 0;
    if (recibos) { esperado += noitesApuradas; pontos += noitesApuradas - semRecibo; }
    const v = esperado > 0 ? arred((pontos / esperado) * 100, 1) : null;
    const piores = linhas
      .map((l) => ({ ...l, faltou: (Number(l.esperado) || 0) - (Number(l.no_horario) || 0) - (Number(l.fora) || 0) }))
      .filter((l) => l.faltou > 0)
      .sort((a, b) => b.faltou - a.faltou)
      .slice(0, 3);
    const nomes = [...new Set(linhas.map((l) => l.label))].join(", ");
    return {
      rotulo: recibos ? "Checklist da frente e recibos" : "Checklist da cozinha e estoque", valor: v,
      valorTxt: v == null ? "—" : `${num(v)}%`,
      detalhe: esperado > 0
        ? `${nomes}${recibos ? " + recibo assinado" : ""} · abertura e fechamento · ${num(pontos, 0)} de ${esperado} feitos`
        : "nenhuma noite apurada",
      obs: [
        piores.length > 0 ? `Quem mais falta: ${piores.map((p) => `${p.label} (${p.etapa}, ${p.faltou}×)`).join(", ")}.` : null,
        recibos && semRecibo > 0 ? `${semRecibo} ${semRecibo > 1 ? "noites" : "noite"} sem recibo assinado.` : null,
      ].filter(Boolean).join(" ") || null,
      link: ["#checklist", "abrir o Checklist"],
    };
  };

  // --- monta cada pessoa ----------------------------------------------------
  const montar = (chavePessoa) => {
    const p = PESSOAS[chavePessoa];
    const kpis = Object.entries(p.pesos).map(([chave, peso]) => {
      const l = chave === "checklist"
        ? checklist(chavePessoa === "gerente" ? SETORES_GERENTE : SETORES_SUB, chavePessoa === "sub")
        : leituras[chave];
      let pct = l.valor == null ? 0 : percentual(l.valor, METAS[chave]);
      if (chave === "google" && l.valor != null) pct = Math.max(0, pct - PENALIDADE_GOOGLE * (l.semResposta || 0));
      pct = arred(pct, 1);
      return {
        chave, peso, rotulo: l.rotulo, valor: l.valor, valorTxt: l.valorTxt,
        detalhe: l.detalhe, obs: l.obs || null, link: l.link || null,
        pct, pontos: arred((peso * pct) / 100, 1), metas: fmtMeta(chave),
      };
    });
    const nota = arred(kpis.reduce((s, k) => s + (k.peso * k.pct) / 100, 0), 1);
    const falta = chavePessoa === "gerente" ? !!cfg.falta_advertencia : !!cfg.falta_advertencia_sub;
    const premioNovo = falta ? 0 : arred((p.maximo * nota) / 100, 2);

    // Transição: só a gerente, que ganhava % do faturamento.
    let premio = premioNovo, comparaModelos = false, pagaAntigo = false, garantiaAplicada = false;
    let percentualAntigo = null, variavelAntigo = null;
    if (chavePessoa === "gerente") {
      percentualAntigo = Number(d.percentual_antigo) || 2;
      variavelAntigo = arred(faturamentoProjetado * (percentualAntigo / 100), 2);
      comparaModelos = fase === "mes1" || fase === "mes2";
      if (comparaModelos && variavelAntigo > premioNovo) { premio = variavelAntigo; pagaAntigo = true; }
      if (fase === "mes3" && premio < GARANTIA_MES3) { premio = GARANTIA_MES3; garantiaAplicada = true; }
    }
    return {
      chave: chavePessoa, nome: p.nome, cargo: p.cargo, area: p.area, maximo: p.maximo,
      kpis, nota, falta, premioNovo, premio, total: FIXO + premio,
      comparaModelos, pagaAntigo, garantiaAplicada, percentualAntigo, variavelAntigo,
    };
  };

  return {
    v: 2, fase, faturamento, faturamentoProjetado, noitesApuradas, noitesNoMes,
    gerente: montar("gerente"),
    sub: montar("sub"),
  };
}

// ---------------------------------------------------------------------------
// Pedaços da tela
// ---------------------------------------------------------------------------
function corDoPct(pct) {
  if (pct > 100) return { cor: "#1F4E96", fundo: "#DCE8FA", barra: "#3A7BD5" };
  if (pct >= 100) return { cor: "#0F6E56", fundo: "#DDF2E8", barra: "#1BAF7A" };
  if (pct > 0) return { cor: "#8A6A0F", fundo: "#FBF0CF", barra: "#E3B341" };
  return { cor: "#A32D2D", fundo: "#FBE4E1", barra: "#D9534F" };
}

function Pilula({ pct }) {
  const c = corDoPct(pct);
  return (
    <span style={{
      display: "inline-block", fontSize: 11, fontWeight: 800, padding: "3px 9px",
      borderRadius: 999, background: c.fundo, color: c.cor, whiteSpace: "nowrap",
    }}>{num(pct, 0)}%</span>
  );
}

function LinhaKpi({ k, extra }) {
  const c = corDoPct(k.pct);
  return (
    <div style={{ padding: "12px 0", borderTop: "1px solid #F0EBDD" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{k.rotulo}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <Pilula pct={k.pct} />
          <b style={{ fontVariantNumeric: "tabular-nums", fontSize: 14 }}>{num(k.pontos, 1)} / {k.peso}</b>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
        <div style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: k.pct === 0 && k.valor != null ? "#A32D2D" : "#22231F" }}>{k.valorTxt}</div>
        <div style={{ ...cinza, textAlign: "right" }}>meta {k.metas.meta}{k.metas.sup !== "não tem" ? ` · super ${k.metas.sup}` : ""} · zera {k.metas.zera}</div>
      </div>
      <div style={{ height: 8, background: "#F0EBDD", borderRadius: 5, overflow: "hidden", marginTop: 6 }}>
        <span style={{ display: "block", height: "100%", width: `${Math.min(100, (k.pct / TETO) * 100)}%`, background: c.barra }} />
      </div>
      <div style={{ ...cinza, marginTop: 4 }}>{k.detalhe}</div>
      {(k.obs || k.link || extra) && (
        <div style={caixaBege}>
          {k.obs && <div>{k.obs}</div>}
          {k.link && <div style={{ marginTop: k.obs ? 4 : 0 }}><button onClick={() => irPara(k.link[0])} style={linkBtn}>{k.link[1]}</button></div>}
          {extra}
        </div>
      )}
    </div>
  );
}

function CartaoPessoa({ p, fase, fechado, testes, verTestes, setVerTestes }) {
  const ativoTransicao = p.chave === "gerente" && (p.comparaModelos || fase === "mes3");
  return (
    <div style={{ ...cardStyle, padding: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{p.nome}</div>
          <div style={cinza}>{p.cargo} · {p.area}</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={miniLabel}>Nota do mês</div>
          <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
            {num(p.nota, 0)}<span style={{ fontSize: 15, color: "#8A8778" }}> /100</span>
          </div>
          <div style={{ ...cinza, fontSize: 11 }}>pode chegar a {TETO}</div>
        </div>
      </div>
      <div style={{ height: 10, background: "#F0EBDD", borderRadius: 6, overflow: "hidden", marginTop: 12 }}>
        <span style={{ display: "block", height: "100%", width: `${Math.min(100, p.nota)}%`, background: "#22231F" }} />
      </div>

      <div style={{ marginTop: 10 }}>
        {p.kpis.map((k) => (
          <LinhaKpi key={k.chave} k={k} extra={
            k.chave === "cancelamento" && testes.length > 0 ? (
              <div style={{ marginTop: 4 }}>
                <button onClick={() => setVerTestes(!verTestes)} style={linkBtn}>{verTestes ? "esconder a lista" : "ver a lista"}</button>
                {verTestes && (
                  <div style={{ marginTop: 6 }}>
                    {testes.map((t, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "3px 0", borderTop: i ? "1px solid #E8E2D2" : "none" }}>
                        <span>{dataCurta(t.dia)} às {t.hora}</span><b>{brl(t.valor)}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null
          } />
        ))}
      </div>

      <div style={{ background: "#22231F", color: "#F3EFE3", borderRadius: 10, padding: 14, marginTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, color: "#BDB8A6" }}>
            {p.falta ? "Prêmio zerado (falta ou advertência)" : `${num(p.nota, 1)}% de ${brl0(p.maximo)}`}
          </div>
          <div style={{ fontSize: 26, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{brl(p.premio)}</div>
        </div>
        <div style={{ fontSize: 12, color: "#BDB8A6", marginTop: 2 }}>
          {fechado ? "prêmio do mês" : "prêmio previsto, se o mês fechar como está"} · total com o fixo {brl(p.total)}
        </div>
      </div>

      {ativoTransicao && (
        <div style={caixaBege}>
          {p.comparaModelos ? (
            <>
              <b>{FASES[fase]}:</b> ela recebe o maior entre o modelo antigo ({num(p.percentualAntigo, 1)}% do faturamento{fechado ? "" : " projetado"}: {brl(p.variavelAntigo)}) e o novo ({brl(p.premioNovo)}).
              {" "}{p.pagaAntigo ? "Este mês vale o antigo." : "Este mês vale o novo."}
            </>
          ) : (
            <>
              <b>{FASES[fase]}:</b> modelo novo, com prêmio mínimo de {brl(GARANTIA_MES3)}.
              {p.garantiaAplicada ? ` O cálculo deu ${brl(p.premioNovo)}, então vale o mínimo.` : ""}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------
export default function PainelGerente({ perfil, onVoltar, abaInicial, onAba }) {
  const isAdmin = !!perfil?.is_admin;
  const [aba, setAbaInterna] = useState(["mes", "historico", "regras"].includes(abaInicial) ? abaInicial : "mes");
  const setAba = (a) => { setAbaInterna(a); if (onAba) onAba(a === "mes" ? null : a); };
  const [mes, setMes] = useState(mesDaNoiteAtual());
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [verTestes, setVerTestes] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    const [{ data, error }, cmvResp] = await Promise.all([
      supabase.rpc("painel_gerente", { p_mes: mes }),
      supabase.rpc("painel_gerente_cmv", { p_mes: mes }),
    ]);
    if (!error && cmvResp.error) {
      setErro(/painel_gerente_cmv/.test(cmvResp.error.message || "")
        ? "Falta rodar a migração 246 no Supabase (SQL Editor)."
        : cmvResp.error.message);
      setDados(null);
    } else if (error) {
      setErro(/painel_gerente/.test(error.message || "") && /function|função/i.test(error.message || "")
        ? "Falta rodar a migração 245 no Supabase."
        : error.message);
      setDados(null);
    } else if (data && !data.entrega) {
      setErro("Falta rodar a migração 245 no Supabase (SQL Editor).");
      setDados(null);
    } else {
      setDados({ ...data, cmv: cmvResp.data || {} });
    }
    setCarregando(false);
  }, [mes]);

  useEffect(() => { carregar(); }, [carregar]);

  // Fechamento do modelo antigo (sem "v": 2) é ignorado: recalcula ao vivo.
  const fechadoCfg = dados?.config?.fechamento;
  const fechado = fechadoCfg && fechadoCfg.v === 2 ? fechadoCfg : null;
  const calculo = useMemo(() => {
    if (!dados) return null;
    return fechado || calcular(dados);
  }, [dados, fechado]);

  // Quem aparece: admin vê as duas; Subgerente só a dela; o resto (Gerente)
  // só a da gerente.
  const verTudo = isAdmin || !!dados?.eh_admin;
  const quem = verTudo ? ["gerente", "sub"] : dados?.meu_cargo === "Subgerente" ? ["sub"] : ["gerente"];

  const mesAtual = mesDaNoiteAtual();
  const podeAvancar = mes < mesAtual;

  return (
    <div style={pageStyle}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={onVoltar} style={iconBtn} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "#22231F" }}>Prêmio da gerência</div>
            <div style={{ fontSize: 12, color: "#8A8778" }}>Nota de 0 a 100 por KPI · até 130 com as supermetas</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 7, marginBottom: 16, flexWrap: "wrap" }}>
          {[["mes", "Este mês"], ["historico", "Histórico"], ["regras", "Como funciona"]].map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} style={{
              border: "1px solid " + (aba === k ? "#22231F" : "#E8E2D2"),
              background: aba === k ? "#22231F" : "#FFFFFF",
              color: aba === k ? "#F3EFE3" : "#55534A",
              borderRadius: 999, padding: "7px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
            }}>{k === "mes" && mes !== mesAtual ? nomeMesCurto(mes) : l}</button>
          ))}
        </div>

        {aba === "regras" && <ComoFunciona quem={quem} />}

        {aba !== "regras" && carregando && (
          <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
            <Loader2 size={16} className="spin" /> Juntando os números do mês…
          </div>
        )}
        {aba !== "regras" && !carregando && erro && (
          <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>
        )}

        {aba === "mes" && !carregando && dados && calculo && (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <button onClick={() => setMes(somarMeses(mes, -1))} style={iconBtn} aria-label="Mês anterior"><ChevronLeft size={16} /></button>
              <div style={{ flex: 1, textAlign: "center", fontWeight: 800, fontSize: 14 }}>
                {nomeMes(mes)}{fechado && <> · <Lock size={11} style={{ verticalAlign: -1 }} /> fechado</>}
              </div>
              <button onClick={() => podeAvancar && setMes(somarMeses(mes, 1))} disabled={!podeAvancar}
                style={{ ...iconBtn, opacity: podeAvancar ? 1 : 0.35, cursor: podeAvancar ? "pointer" : "default" }} aria-label="Próximo mês">
                <ChevronRight size={16} />
              </button>
            </div>

            {!fechado && dados.apurado_ate && (
              <div style={{ ...cinza, textAlign: "center", marginBottom: 10 }}>
                Até a noite de {dataCurta(dados.apurado_ate)} · {calculo.noitesApuradas} de {calculo.noitesNoMes} noites · a noite de hoje entra amanhã às 05:30
              </div>
            )}
            {calculo.fase === "antes" && (
              <div style={{ ...avisoBloqueio, marginBottom: 10 }}>
                <AlertTriangle size={16} /> Este mês é de antes do plano. Os números aparecem só para comparação.
              </div>
            )}

            <div style={grid2}>
              {quem.map((q) => (
                <CartaoPessoa key={q} p={calculo[q]} fase={calculo.fase} fechado={!!fechado}
                  testes={dados.cancelamentos?.testes || []} verTestes={verTestes} setVerTestes={setVerTestes} />
              ))}
            </div>

            {verTudo && <Lancamento mes={mes} dados={dados} calculo={calculo} fechado={!!fechado} aoSalvar={carregar} />}
          </>
        )}

        {aba === "historico" && !carregando && dados && (
          <Historico dados={dados} atual={fechado ? null : calculo} mes={mes} mesAtual={mesAtual} quem={quem} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Só administrador: o que o painel não sabe sozinho, e o fechamento do mês.
// ---------------------------------------------------------------------------
function Lancamento({ mes, dados, calculo, fechado, aoSalvar }) {
  const cfg = dados.config || {};
  const [form, setForm] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState(null);

  const txt = (v) => (v != null ? String(v).replace(".", ",") : "");
  useEffect(() => {
    setForm({
      google_nota: txt(cfg.google_nota),
      google_avaliacoes: cfg.google_avaliacoes != null ? String(cfg.google_avaliacoes) : "",
      google_sem_resposta: String(cfg.google_sem_resposta || 0),
      noites_sem_recibo: String(cfg.noites_sem_recibo || 0),
      falta_advertencia: !!cfg.falta_advertencia,
      falta_advertencia_sub: !!cfg.falta_advertencia_sub,
      fase: cfg.fase || "",
      observacao: cfg.observacao || "",
    });
    setMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes, dados]);

  const mesInteiroApurado = dados.apurado_ate && dados.apurado_ate === dados.fim_mes;

  async function gravar(extra) {
    setSalvando(true);
    setMsg(null);
    const linha = { mes, ...configDoForm(form), observacao: form.observacao || null, atualizado_em: new Date().toISOString(), ...extra };
    const erroForm = validar(linha);
    if (erroForm) { setMsg({ erro: true, texto: erroForm }); setSalvando(false); return; }
    const { error } = await supabase.from("gerente_premio_mes").upsert(linha, { onConflict: "mes" });
    setSalvando(false);
    if (error) { setMsg({ erro: true, texto: error.message }); return; }
    setMsg({ erro: false, texto: "Salvo." });
    aoSalvar();
  }

  function fecharMes() {
    const c = calcular({ ...dados, config: { ...dados.config, ...configDoForm(form) } });
    if (!window.confirm(`Fechar ${nomeMes(mes)}? Os prêmios ficam congelados (${c.gerente.nome} ${brl(c.gerente.premio)}, ${c.sub.nome} ${brl(c.sub.premio)}) e vão para o histórico.`)) return;
    gravar({ fechamento: c, fechado_em: new Date().toISOString() });
  }
  function reabrir() {
    if (!window.confirm(`Reabrir ${nomeMes(mes)}? Os números voltam a ser calculados ao vivo.`)) return;
    gravar({ fechamento: null, fechado_em: null });
  }

  const campo = (rotulo, chave, props = {}) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#55534A" }}>
      {rotulo}
      <input value={form[chave] ?? ""} onChange={(e) => setForm({ ...form, [chave]: e.target.value })}
        disabled={fechado} style={inputStyle} {...props} />
    </label>
  );
  const simNao = (rotulo, chave) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#55534A" }}>
      {rotulo}
      <select value={form[chave] ? "sim" : "nao"} disabled={fechado}
        onChange={(e) => setForm({ ...form, [chave]: e.target.value === "sim" })} style={inputStyle}>
        <option value="nao">Não</option>
        <option value="sim">Sim (zera o prêmio)</option>
      </select>
    </label>
  );

  return (
    <>
      <div style={sectionLabel}>Só administrador vê e lança</div>
      <div style={{ ...cardStyle, border: "1.5px dashed #C9BEE8", background: "#FBFAFE" }}>
        <div style={{ ...miniLabel, marginBottom: 8 }}>Google (as duas)</div>
        <div style={grid3}>
          {campo("Nota das avaliações novas do mês", "google_nota", { inputMode: "decimal", placeholder: "ex.: 4,6" })}
          {campo("Avaliações novas no mês", "google_avaliacoes", { inputMode: "numeric" })}
          {campo("Reclamações sem resposta", "google_sem_resposta", { inputMode: "numeric" })}
        </div>
        <div style={{ ...miniLabel, margin: "14px 0 8px" }}>{calculo.gerente.nome} (gerente)</div>
        <div style={grid3}>
          {simNao("Falta injustificada ou advertência", "falta_advertencia")}
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#55534A" }}>
            Fase da transição
            <select value={form.fase} disabled={fechado} onChange={(e) => setForm({ ...form, fase: e.target.value })} style={inputStyle}>
              <option value="">Automática ({FASES[dados.fase] || dados.fase})</option>
              <option value="mes1">Mês 1</option>
              <option value="mes2">Mês 2</option>
              <option value="mes3">Mês 3</option>
              <option value="completo">Modelo novo</option>
            </select>
          </label>
        </div>
        <div style={{ ...miniLabel, margin: "14px 0 8px" }}>{calculo.sub.nome} (subgerente)</div>
        <div style={grid3}>
          {campo("Noites sem recibo assinado", "noites_sem_recibo", { inputMode: "numeric" })}
          {simNao("Falta injustificada ou advertência", "falta_advertencia_sub")}
          {campo("Observação", "observacao")}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
          {!fechado && <button onClick={() => gravar({})} disabled={salvando} style={botaoEscuro}>{salvando ? "Salvando…" : "Salvar"}</button>}
          {!fechado && (
            <button onClick={fecharMes} disabled={salvando || !mesInteiroApurado} style={{ ...botaoClaro, opacity: mesInteiroApurado ? 1 : 0.5 }}
              title={mesInteiroApurado ? "" : "Só fecha depois que a última noite do mês estiver apurada"}>
              Fechar o mês
            </button>
          )}
          {fechado && <button onClick={reabrir} disabled={salvando} style={botaoClaro}>Reabrir o mês</button>}
          {msg && <span style={{ fontSize: 12, color: msg.erro ? "#A32D2D" : "#0F6E56", fontWeight: 700 }}>{msg.texto}</span>}
        </div>
        <div style={{ ...cinza, marginTop: 8 }}>
          {fechado
            ? `Mês fechado${cfg.fechado_em ? ` em ${dataCurta(cfg.fechado_em)}` : ""}: os números estão congelados. Para mudar, reabra.`
            : mesInteiroApurado
              ? "O mês inteiro já está apurado. Lance o Google, confira e feche: os prêmios congelam e vão para o histórico."
              : "O botão de fechar libera depois que a última noite do mês estiver apurada."}
        </div>
      </div>
    </>
  );
}

function decimal(v) {
  const s = String(v ?? "").replace(",", ".").trim();
  return s === "" ? null : Number(s);
}
function configDoForm(form) {
  return {
    google_nota: decimal(form.google_nota),
    google_avaliacoes: form.google_avaliacoes === "" || form.google_avaliacoes == null ? null : parseInt(form.google_avaliacoes, 10),
    google_sem_resposta: parseInt(form.google_sem_resposta, 10) || 0,
    noites_sem_recibo: parseInt(form.noites_sem_recibo, 10) || 0,
    falta_advertencia: !!form.falta_advertencia,
    falta_advertencia_sub: !!form.falta_advertencia_sub,
    fase: form.fase || null,
  };
}
function validar(l) {
  if (l.google_nota != null && (Number.isNaN(l.google_nota) || l.google_nota < 1 || l.google_nota > 5)) return "A nota do Google vai de 1 a 5.";
  return null;
}

// ---------------------------------------------------------------------------
// Aba "Histórico"
// ---------------------------------------------------------------------------
function Historico({ dados, atual, mes, mesAtual, quem }) {
  const meses = (dados.historico || [])
    .filter((h) => h.fechamento && h.fechamento.v === 2)
    .map((h) => ({ mes: h.mes, c: h.fechamento, fechado: true }));
  if (atual && mes === mesAtual && !meses.some((m) => m.mes === mes)) meses.unshift({ mes, c: atual, fechado: false });

  if (meses.length === 0) {
    return <div style={{ ...cardStyle, fontSize: 13, color: "#8A8778" }}>Nenhum mês fechado ainda. O primeiro aparece aqui quando o Clécio fechar o mês.</div>;
  }

  return (
    <>
      {quem.map((q) => (
        <div key={q}>
          <div style={sectionLabel}>{PESSOAS[q].nome} · nota e prêmio por mês</div>
          <div style={cardStyle}>
            {meses.map((m) => {
              const p = m.c?.[q];
              if (!p) return null;
              return (
                <div key={m.mes} style={{ display: "grid", gridTemplateColumns: "60px minmax(0,1fr) 110px", gap: 8, alignItems: "center", fontSize: 12.5, padding: "8px 0", borderTop: "1px solid #F0EBDD" }}>
                  <b style={{ textTransform: "capitalize" }}>{nomeMesCurto(m.mes)}</b>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ flex: 1, height: 12, borderRadius: 4, overflow: "hidden", background: "#F0EBDD" }}>
                      <span style={{ display: "block", height: "100%", width: `${Math.min(100, (p.nota / TETO) * 100)}%`, background: corDoPct(p.nota).barra }} />
                    </div>
                    <span style={{ fontVariantNumeric: "tabular-nums", width: 30, textAlign: "right" }}>{num(p.nota, 0)}</span>
                  </div>
                  <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                    {m.fechado ? <b>{brl(p.premio)}</b> : <span style={cinza}>em andamento</span>}
                  </span>
                </div>
              );
            })}
            <div style={{ ...cinza, marginTop: 8 }}>A barra vai até {TETO} pontos. O prêmio é pago com o salário do mês seguinte.</div>
          </div>

          {meses.filter((m) => m.fechado && m.c?.[q]).map((m) => {
            const p = m.c[q];
            return (
              <div key={m.mes} style={{ ...cardStyle, marginTop: 10 }}>
                <div style={{ fontWeight: 800, marginBottom: 6 }}>{nomeMes(m.mes)}</div>
                <div style={{ overflowX: "auto" }}>
                  <table style={tabela}>
                    <thead><tr><th style={th}>KPI</th><th style={{ ...th, textAlign: "right" }}>Resultado</th><th style={{ ...th, textAlign: "right" }}>%</th><th style={{ ...th, textAlign: "right" }}>Pontos</th></tr></thead>
                    <tbody>
                      {p.kpis.map((k) => (
                        <tr key={k.chave}>
                          <td style={td}>{k.rotulo}</td>
                          <td style={tdR}>{k.valorTxt}</td>
                          <td style={tdR}>{num(k.pct, 0)}%</td>
                          <td style={tdR}>{num(k.pontos, 1)} / {k.peso}</td>
                        </tr>
                      ))}
                      {p.falta && <tr><td style={td} colSpan={4}>Prêmio zerado (falta ou advertência)</td></tr>}
                      <tr>
                        <td style={td} colSpan={3}><b>Prêmio</b> · nota {num(p.nota, 1)}{p.pagaAntigo ? " · valeu o modelo antigo" : ""}{p.garantiaAplicada ? " · valeu o mínimo garantido" : ""}</td>
                        <td style={tdR}><b>{brl(p.premio)}</b></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Aba "Como funciona"
// ---------------------------------------------------------------------------
const COMO_MEDE = {
  tempo: `Média do pedido aceito até o "pronto" no KDS. Pedido sem "pronto" entra como ${TEMPO_SEM_PRONTO} min.`,
  entrega: "Delivery, do pedido criado até ser fechado no CardápioWeb.",
  cmv: "Quanto o CMV real passou do CMV pela ficha técnica, em pontos do faturamento. Sai sozinho: a perda é o que o sistema esperava ter no estoque menos o que foi contado, vezes o custo. Sem contagem no mês, fica zerado. A contagem é feita ou conferida por quem não é a gerente.",
  checklist: "Abertura e fechamento dos setores dela, nas noites em que a casa abriu. Vale ter feito, em qualquer horário da noite. Na subgerente, o recibo assinado conta como mais um item por noite.",
  cancelamento: "Venda perdida dividida pelo faturamento do mês.",
  google: `Nota das avaliações novas do mês. Cada reclamação sem resposta tira ${PENALIDADE_GOOGLE} pontos do KPI.`,
  faturamento: "Faturamento do mês (projetado enquanto o mês não acaba).",
};

function ComoFunciona({ quem }) {
  return (
    <>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        Cada KPI vale um número de pontos. No ponto que <b>zera</b>, não ganha nada; na <b>meta</b>, ganha 100% dos pontos;
        na <b>supermeta</b>, ganha {TETO}% e para aí. Entre um e outro, anda em linha reta. A soma é a nota do mês, e o
        prêmio é a nota vezes o valor máximo. Falta injustificada ou advertência no mês zera o prêmio.
      </div>

      {quem.map((q) => {
        const p = PESSOAS[q];
        return (
          <div key={q}>
            <div style={sectionLabel}>{p.nome} · {p.cargo} · até {brl0(p.maximo)} na nota 100 ({brl0((p.maximo * TETO) / 100)} no máximo)</div>
            <div style={{ ...cardStyle, overflowX: "auto" }}>
              <table style={{ ...tabela, minWidth: 520 }}>
                <thead>
                  <tr>
                    <th style={th}>KPI</th><th style={{ ...th, textAlign: "right" }}>Pontos</th>
                    <th style={th}>Zera</th><th style={th}>Meta (100%)</th><th style={th}>Supermeta ({TETO}%)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(p.pesos).map(([chave, peso]) => {
                    const m = fmtMeta(chave);
                    const rot = { tempo: "Tempo de lanche", entrega: "Tempo de entrega", cmv: "CMV real × ficha", checklist: q === "sub" ? "Checklist da frente e recibos" : "Checklist da cozinha e estoque", cancelamento: "Cancelamento", google: "Google", faturamento: "Faturamento" }[chave];
                    return (
                      <tr key={chave}>
                        <td style={td}><b>{rot}</b><div style={cinza}>{COMO_MEDE[chave]}</div></td>
                        <td style={tdR}>{peso}</td>
                        <td style={td}>{m.zera}</td><td style={td}>{m.meta}</td><td style={td}>{m.sup}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {quem.includes("gerente") && (
        <>
          <div style={sectionLabel}>Transição da gerente</div>
          <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
            • Meses 1 e 2: ela recebe o <b>maior</b> valor entre o modelo antigo (% do faturamento) e o prêmio novo.<br />
            • Mês 3: prêmio novo, com mínimo garantido de {brl(GARANTIA_MES3)}.<br />
            • Mês 4 em diante: só o prêmio novo.
          </div>
        </>
      )}

      <div style={sectionLabel}>Regras gerais</div>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        • O fixo de {brl(FIXO)} não muda; o prêmio é a mais.<br />
        • A noite vai das 17h às 04h e conta pelo dia em que abriu.<br />
        • Pagamento junto com o salário do mês seguinte. Metas revistas a cada 3 meses.
      </div>
    </>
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
const inputStyle = {
  width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 8,
  border: "1px solid #E8E2D2", fontSize: 14, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit",
};
const sectionLabel = {
  fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", margin: "20px 0 8px",
};
const miniLabel = { fontSize: 11, color: "#8A8778", textTransform: "uppercase", letterSpacing: 0.3, fontWeight: 700 };
const cinza = { fontSize: 12, color: "#8A8778", lineHeight: 1.5 };
const caixaBege = { marginTop: 8, padding: "8px 10px", background: "#F6F1E7", borderRadius: 8, fontSize: 12, lineHeight: 1.5 };
const grid2 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12, alignItems: "start" };
const grid3 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 };
const tabela = { width: "100%", borderCollapse: "collapse", fontSize: 12.5 };
const th = { textAlign: "left", fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4, color: "#8A8778", padding: "7px 8px", background: "#F6F1E7" };
const td = { padding: 8, borderTop: "1px solid #F0EBDD", fontVariantNumeric: "tabular-nums", verticalAlign: "top" };
const tdR = { ...td, textAlign: "right" };
const linkBtn = { background: "none", border: 0, padding: 0, color: "#185FA5", textDecoration: "underline", fontSize: 12, cursor: "pointer", fontFamily: "inherit" };
const botaoEscuro = { border: 0, background: "#22231F", color: "#F3EFE3", borderRadius: 8, padding: "9px 14px", fontWeight: 700, fontSize: 13, fontFamily: "inherit", cursor: "pointer" };
const botaoClaro = { border: "1px solid #22231F", background: "#FFFFFF", color: "#22231F", borderRadius: 8, padding: "9px 14px", fontWeight: 700, fontSize: 13, fontFamily: "inherit", cursor: "pointer" };
const avisoBloqueio = {
  display: "flex", alignItems: "center", gap: 8, background: "#FBF3D9",
  border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13,
};

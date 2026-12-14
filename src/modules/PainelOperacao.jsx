// ===== PainelOperacao.jsx =====
// Dashboard → aba Operação. Faturamento, canais, linhas de produto,
// cancelamentos e checklists do período, sempre comparando com o período
// anterior de mesmo tamanho.
//
// Os números vêm do banco, já somados:
//   * painel_operacao (migração 190): faturamento, canais, cancelamentos,
//     checklists e setores
//   * desempenho_linhas (migração 079): faturamento por linha de produto
//   * painel_ritmo e painel_ritmo_pedidos (migração 230): "Ritmo da
//     semana" — entregas e cancelamentos por dia da semana, horário de
//     pico da entrega e do salão, e a planilha com todos os pedidos
// Todas leem o cache de pedidos, que o robô grava de madrugada. Por isso
// o período termina na noite de ontem.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2, TrendingUp, TrendingDown, ChevronDown, ChevronRight, Download } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function brlCurto(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function somarDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function dataBR(iso) { const [, m, d] = String(iso).split("-"); return `${d}/${m}`; }
function variacao(atual, anterior) {
  if (!anterior || anterior <= 0) return null;
  return ((atual - anterior) / anterior) * 100;
}
function pctTexto(v) {
  if (v == null) return "novo";
  const s = Math.abs(v).toFixed(1).replace(".", ",");
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}%`;
}

// Mesma regra de período do resto do Dashboard: 7 e 30 dias terminam
// ontem (a noite de hoje ainda não está no cache); "mês" compara com os
// mesmos dias do mês passado.
function janelas(modo) {
  const hoje = new Date();
  if (modo === "mes") {
    const ontem = somarDias(hoje, -1);
    const ini = new Date(ontem.getFullYear(), ontem.getMonth(), 1);
    const iniAnt = new Date(ini.getFullYear(), ini.getMonth() - 1, 1);
    const ultimoAnt = new Date(ini.getFullYear(), ini.getMonth(), 0).getDate();
    return {
      ini, fim: ontem, iniAnt,
      fimAnt: new Date(iniAnt.getFullYear(), iniAnt.getMonth(), Math.min(ontem.getDate(), ultimoAnt)),
      comparado: "mesmos dias do mês passado",
    };
  }
  const n = modo === "7" ? 7 : modo === "90" ? 90 : 30;
  return {
    ini: somarDias(hoje, -n), fim: somarDias(hoje, -1),
    iniAnt: somarDias(hoje, -2 * n), fimAnt: somarDias(hoje, -n - 1),
    comparado: `os ${n} dias anteriores`,
  };
}

// Motivo de cancelamento como chega das plataformas, em português.
function motivoBonito(m) {
  if (!m) return "sem motivo";
  if (/order_late|atrasad/i.test(m)) return "atraso";
  if (/sem entregador/i.test(m)) return "sem entregador";
  if (/cliente (solicitou|desistiu)/i.test(m)) return "cliente desistiu";
  if (/fechou/i.test(m)) return "loja fechou";
  return m.replace(/_+/g, " ");
}

const CANAIS = ["Mesa", "Delivery próprio", "Retirada", "iFood", "Keeta", "99Food"];
const ETAPAS = [["abertura", "Entrada"], ["fechamento", "Saída"]];

// ---------------------------------------------------------------------------
// Peças de tela
// ---------------------------------------------------------------------------
function Delta({ v, inverso = false, grande = false, novo = false }) {
  if (v == null) return <span style={{ fontSize: grande ? 13 : 11.5, color: "#8A8778" }}>{novo ? "novo" : "sem comparação"}</span>;
  const bom = inverso ? v < 0 : v >= 0;
  const Icone = v >= 0 ? TrendingUp : TrendingDown;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: grande ? 13 : 11.5, fontWeight: 700,
                   color: bom ? "#0F6E56" : "#A32D2D" }}>
      <Icone size={grande ? 15 : 13} /> {pctTexto(v)}
    </span>
  );
}

function Kpi({ rotulo, valor, delta, inverso, extra, cor }) {
  return (
    <div style={cardStyle}>
      <div style={labelStyle}>{rotulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: cor || "#22231F", fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
        {delta !== undefined && <Delta v={delta} inverso={inverso} />}
        {extra && <span style={{ fontSize: 11.5, color: "#8A8778" }}>{extra}</span>}
      </div>
    </div>
  );
}

// Faturamento por noite: o período atual em área azul e o anterior em
// linha tracejada, alinhados pela posição da noite (1ª com 1ª…).
function GraficoNoites({ atual, anterior, ini, iniAnt, dias }) {
  const [foco, setFoco] = useState(null);
  const mapaA = Object.fromEntries((atual || []).map((n) => [n.dia, Number(n.valor) || 0]));
  const mapaP = Object.fromEntries((anterior || []).map((n) => [n.dia, Number(n.valor) || 0]));
  const pontos = Array.from({ length: dias }, (_, i) => {
    const dA = ymd(somarDias(ini, i));
    const dP = ymd(somarDias(iniAnt, i));
    return { dia: dA, a: mapaA[dA] ?? null, p: mapaP[dP] ?? null, diaAnt: dP };
  });
  const max = Math.max(1, ...pontos.map((x) => Math.max(x.a || 0, x.p || 0)));
  const W = 640, H = 190, PE = 44, PD = 8, PT = 10, PB = 22;
  const x = (i) => PE + (dias <= 1 ? 0 : (i * (W - PE - PD)) / (dias - 1));
  const y = (v) => PT + (H - PT - PB) * (1 - v / max);
  const caminho = (k) => {
    let d = "", aberto = false;
    pontos.forEach((pt, i) => {
      if (pt[k] == null) { aberto = false; return; }
      d += `${aberto ? "L" : "M"}${x(i).toFixed(1)},${y(pt[k]).toFixed(1)} `;
      aberto = true;
    });
    return d;
  };
  const area = (() => {
    const seg = [];
    let atualSeg = [];
    pontos.forEach((pt, i) => {
      if (pt.a == null) { if (atualSeg.length) seg.push(atualSeg); atualSeg = []; return; }
      atualSeg.push(i);
    });
    if (atualSeg.length) seg.push(atualSeg);
    return seg.map((s) => `M${x(s[0])},${y(0)} ` + s.map((i) => `L${x(i)},${y(pontos[i].a)}`).join(" ") + ` L${x(s[s.length - 1])},${y(0)} Z`).join(" ");
  })();
  const grades = [0, 0.5, 1].map((f) => max * f);
  const passo = Math.max(1, Math.ceil(dias / 8));
  const pt = foco != null ? pontos[foco] : null;
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}
           onMouseLeave={() => setFoco(null)}
           onMouseMove={(e) => {
             const r = e.currentTarget.getBoundingClientRect();
             const px = ((e.clientX - r.left) / r.width) * W;
             const i = Math.round(((px - PE) / (W - PE - PD)) * (dias - 1));
             setFoco(Math.max(0, Math.min(dias - 1, i)));
           }}>
        {grades.map((g, i) => (
          <g key={i}>
            <line x1={PE} x2={W - PD} y1={y(g)} y2={y(g)} stroke="#EFE9DA" strokeWidth="1" />
            <text x={PE - 6} y={y(g) + 4} textAnchor="end" fontSize="10" fill="#8A8778">
              {g >= 1000 ? `${(g / 1000).toFixed(1).replace(".", ",")}k` : Math.round(g)}
            </text>
          </g>
        ))}
        <path d={area} fill="#2A78D6" opacity="0.10" />
        <path d={caminho("p")} fill="none" stroke="#A9A496" strokeWidth="1.5" strokeDasharray="5 4" strokeLinejoin="round" />
        <path d={caminho("a")} fill="none" stroke="#2A78D6" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        {pontos.map((p, i) => (i % passo === 0 || i === dias - 1) && (
          <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#8A8778">{dataBR(p.dia)}</text>
        ))}
        {pt && (
          <g>
            <line x1={x(foco)} x2={x(foco)} y1={PT} y2={y(0)} stroke="#D8D1BF" strokeWidth="1" />
            {pt.a != null && <circle cx={x(foco)} cy={y(pt.a)} r="4.5" fill="#2A78D6" stroke="#FFFFFF" strokeWidth="2" />}
          </g>
        )}
      </svg>
      {pt && (
        <div style={{ position: "absolute", top: 4, left: `${Math.min(72, (x(foco) / W) * 100)}%`, background: "#22231F", color: "#FFFFFF",
                      borderRadius: 8, padding: "6px 9px", fontSize: 11.5, pointerEvents: "none", whiteSpace: "nowrap" }}>
          <div><b>{dataBR(pt.dia)}</b> · {pt.a == null ? "fechado" : brl(pt.a)}</div>
          <div style={{ opacity: 0.75 }}>{dataBR(pt.diaAnt)} · {pt.p == null ? "fechado" : brl(pt.p)}</div>
        </div>
      )}
    </div>
  );
}

// Barra de checklist: verde = no horário, amarelo = fora, fundo = não feito.
function BarraChecklist({ noHorario, fora, esperado }) {
  if (!esperado) return <span style={{ fontSize: 11, color: "#B4AF9E" }}>sem tarefas</span>;
  const pc = (n) => `${Math.min(100, (n / esperado) * 100)}%`;
  return (
    <div>
      <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", background: "#EFE9DA", gap: 2 }}>
        {noHorario > 0 && <div style={{ width: pc(noHorario), background: "#1BAF7A" }} />}
        {fora > 0 && <div style={{ width: pc(fora), background: "#EDA100" }} />}
      </div>
      <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 3, fontVariantNumeric: "tabular-nums" }}>
        {noHorario + fora}/{esperado}{fora > 0 ? ` · ${fora} fora do horário` : ""}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ritmo da semana
// ---------------------------------------------------------------------------
// Dia da semana como vem do banco: 1 = segunda … 7 = domingo.
const NOME_DIA = { 1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom" };
const NOME_DIA_LONGO = { 1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo" };
// Horas da noite, na ordem em que acontecem (17h até 04h).
const HORAS_NOITE = [17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4];
const CANAIS_ENTREGA = [["Delivery próprio", "#2A78D6"], ["iFood", "#E5484D"], ["Keeta", "#F2B233"], ["99Food", "#F5821F"]];
const NOME_GRUPO = { entrega: "Entrega", salao: "Salão", retirada: "Retirada" };

function num1(v) { return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
function diaSemanaDe(iso) {
  const [a, m, d] = String(iso).split("-").map(Number);
  const w = new Date(a, m - 1, d).getDay();
  return w === 0 ? 7 : w;
}
function dataBRAno(iso) { const [a, m, d] = String(iso).split("-"); return `${d}/${m}/${a}`; }
// Mistura a cor com branco: a = 0 é branco, a = 1 é a cor cheia.
function tom(hex, a) {
  const c = hex.replace("#", "").match(/\w\w/g).map((h) => parseInt(h, 16));
  return `rgb(${c.map((v) => Math.round(255 + (v - 255) * a)).join(",")})`;
}

// Mapa de calor dia da semana × hora: média de pedidos por noite.
function MapaCalor({ grupo, ritmo, dias, noites, cor }) {
  const m = useMemo(() => {
    const qtd = {};
    let total = 0, madrugada = 0, fora = 0;
    const porHora = {};
    (ritmo.por_hora || []).forEach((x) => {
      if (x.grupo !== grupo) return;
      const n = Number(x.qtd) || 0;
      total += n;
      if (!HORAS_NOITE.includes(x.hora)) { fora += n; return; }
      qtd[`${x.dia_semana}|${x.hora}`] = n;
      porHora[x.hora] = (porHora[x.hora] || 0) + n;
      if (x.hora <= 4) madrugada += n;
    });
    const cel = {};
    let max = 0, melhor = null;
    dias.forEach((d) => HORAS_NOITE.forEach((h) => {
      const q = qtd[`${d}|${h}`] || 0;
      const media = noites[d] ? q / noites[d] : null;
      cel[`${d}|${h}`] = { q, media };
      if (media != null && media > max) { max = media; melhor = { d, h, media }; }
    }));
    const totalNoites = dias.reduce((s, d) => s + (noites[d] || 0), 0);
    let pico = null;
    HORAS_NOITE.forEach((h) => {
      const media = totalNoites ? (porHora[h] || 0) / totalNoites : 0;
      if (!pico || media > pico.media) pico = { h, media };
    });
    return { cel, max, melhor, pico, total, madrugada, fora };
  }, [grupo, ritmo, dias, noites]);

  if (!m.total) return <div style={{ fontSize: 12, color: "#8A8778" }}>Nenhum pedido no período.</div>;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        {m.pico && <span style={chipStyle}>Pico da semana <b>{m.pico.h}h–{(m.pico.h + 1) % 24}h</b> · {num1(m.pico.media)} por noite</span>}
        {m.melhor && <span style={chipStyle}>Mais cheio <b>{NOME_DIA_LONGO[m.melhor.d]} {m.melhor.h}h</b> · {num1(m.melhor.media)}</span>}
        <span style={chipStyle}>Depois da meia-noite <b>{Math.round((m.madrugada / m.total) * 100)}%</b></span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "separate", borderSpacing: 3, fontSize: 11, width: "100%", minWidth: 480 }}>
          <thead>
            <tr>
              <th />
              {HORAS_NOITE.map((h) => <th key={h} style={{ color: "#8A8778", fontWeight: 500, padding: 2 }}>{h}h</th>)}
            </tr>
          </thead>
          <tbody>
            {dias.map((d) => (
              <tr key={d}>
                <td style={{ color: "#8A8778", paddingRight: 6 }}>{NOME_DIA[d]}</td>
                {HORAS_NOITE.map((h) => {
                  const c = m.cel[`${d}|${h}`];
                  if (c.media == null) return <td key={h} style={{ height: 28, borderRadius: 5, background: "#F6F3EA" }} />;
                  const a = m.max ? 0.06 + 0.94 * (c.media / m.max) : 0;
                  return (
                    <td key={h} title={`${NOME_DIA_LONGO[d]} · ${h}h · média ${num1(c.media)} · total ${c.q} em ${noites[d]} noites`}
                        style={{ height: 28, borderRadius: 5, textAlign: "center", fontWeight: 600, fontVariantNumeric: "tabular-nums",
                                 background: tom(cor, a), color: a > 0.55 ? "#FFFFFF" : "#22231F" }}>
                      {c.media >= 0.5 ? num1(c.media) : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#8A8778", marginTop: 6, flexWrap: "wrap" }}>
        menos <span style={{ width: 100, height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${tom(cor, 0.06)}, ${cor})` }} /> mais
        {m.fora > 0 && <span style={{ marginLeft: 8 }}>· {m.fora} pedidos fora das 17h–04h não entram no mapa</span>}
      </div>
    </div>
  );
}

function RitmoDaSemana({ ritmo, cancelados, modo, onBaixar, baixando }) {
  const [diaAberto, setDiaAberto] = useState(null);

  const r = useMemo(() => {
    const noites = {};
    (ritmo.noites || []).forEach((n) => { noites[n.dia_semana] = Number(n.qtd) || 0; });
    // Segunda só aparece se a casa abriu em alguma (feriado).
    const dias = [1, 2, 3, 4, 5, 6, 7].filter((d) => d !== 1 || noites[1] > 0);

    const ent = {}, canc = {};
    dias.forEach((d) => { ent[d] = {}; canc[d] = { fechados: 0, cancelados: 0, valor: 0 }; });
    (ritmo.por_dia || []).forEach((x) => {
      const d = x.dia_semana;
      if (!canc[d]) return;
      ent[d][x.canal] = (ent[d][x.canal] || 0) + (Number(x.fechados) || 0);
      canc[d].fechados += Number(x.fechados) || 0;
      canc[d].cancelados += Number(x.cancelados) || 0;
      canc[d].valor += Number(x.valor_cancelado) || 0;
    });

    const barras = dias.map((d) => {
      const partes = CANAIS_ENTREGA.map(([k, cor]) => ({ canal: k, cor, media: noites[d] ? (ent[d][k] || 0) / noites[d] : 0 }));
      return { d, partes, total: partes.reduce((s, p) => s + p.media, 0), noites: noites[d] || 0 };
    });
    const maxBarra = Math.max(0.1, ...barras.map((b) => b.total));
    const melhorEnt = barras.reduce((a, b) => (b.total > (a?.total || 0) ? b : a), null);

    const linhasCanc = dias.map((d) => {
      const x = canc[d];
      const base = x.fechados + x.cancelados;
      return { d, ...x, taxa: base ? (x.cancelados / base) * 100 : null };
    });
    const maxTaxa = Math.max(0.1, ...linhasCanc.map((l) => l.taxa || 0));
    const piorCanc = linhasCanc.reduce((a, b) => ((b.taxa || 0) > (a?.taxa || 0) ? b : a), null);

    return { noites, dias, barras, maxBarra, melhorEnt, linhasCanc, maxTaxa, piorCanc };
  }, [ritmo]);

  const listaDoDia = (d) => (cancelados || [])
    .filter((x) => !x.interno && diaSemanaDe(x.dia) === d)
    .sort((a, b) => (a.dia + a.hora < b.dia + b.hora ? 1 : -1));

  const poucasNoites = Math.min(...r.dias.filter((d) => d !== 1).map((d) => r.noites[d] || 0));

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: "#22231F" }}>Ritmo da semana</div>
          <div style={{ fontSize: 12, color: "#8A8778" }}>
            Médias por noite, no período escolhido lá em cima.
            {modo !== "90" && poucasNoites < 8 && " Com poucas noites de cada dia a média oscila: para analisar, escolha 90 dias."}
          </div>
        </div>
        <button onClick={onBaixar} disabled={baixando} style={botaoStyle}>
          {baixando ? <Loader2 size={14} /> : <Download size={14} />} Baixar planilha (todos os pedidos do período)
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 10, marginBottom: 10 }}>
        {/* Entregas por dia da semana */}
        <div style={cardStyle}>
          <div style={tituloStyle}>Entregas por dia da semana</div>
          <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: -4, marginBottom: 8 }}>
            Média de entregas por noite (Delivery próprio + iFood + Keeta + 99Food)
          </div>
          {r.melhorEnt && r.melhorEnt.total > 0 && (
            <span style={destaqueStyle}>{NOME_DIA_LONGO[r.melhorEnt.d]} é o dia mais forte: {num1(r.melhorEnt.total)} entregas por noite</span>
          )}
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${r.barras.length}, 1fr)`, gap: 8, alignItems: "end", height: 170, marginTop: 8 }}>
            {r.barras.map((b) => (
              <div key={b.d} title={`${NOME_DIA_LONGO[b.d]} · ${b.noites} noites\n` + b.partes.map((p) => `${p.canal}: ${num1(p.media)}`).join("\n")}
                   style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%", gap: 3 }}>
                <span style={{ fontSize: 12, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{b.noites ? num1(b.total) : "—"}</span>
                <div style={{ width: "70%", maxWidth: 44, height: `${(b.total / r.maxBarra) * 120}px`, display: "flex", flexDirection: "column-reverse",
                              borderRadius: "6px 6px 0 0", overflow: "hidden" }}>
                  {b.partes.map((p) => <div key={p.canal} style={{ height: `${b.total ? (p.media / b.total) * 100 : 0}%`, background: p.cor }} />)}
                </div>
                <span style={{ fontSize: 11.5, color: "#8A8778" }}>{NOME_DIA[b.d]}</span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 8, fontSize: 11, color: "#8A8778", flexWrap: "wrap" }}>
            {CANAIS_ENTREGA.map(([k, cor]) => (
              <span key={k} style={{ display: "flex", alignItems: "center", gap: 4 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: cor }} />{k}</span>
            ))}
          </div>
        </div>

        {/* Cancelamentos por dia da semana */}
        <div style={cardStyle}>
          <div style={tituloStyle}>Cancelamentos por dia da semana</div>
          <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: -4, marginBottom: 8 }}>
            Só venda perdida (sem teste, transferência e duplicado). Taxa = cancelados ÷ pedidos daquele dia.
          </div>
          {r.piorCanc && r.piorCanc.taxa > 0 && (
            <span style={{ ...destaqueStyle, background: "#A32D2D" }}>
              {NOME_DIA_LONGO[r.piorCanc.d]} cancela mais: {num1(r.piorCanc.taxa)}% dos pedidos
            </span>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "54px 74px 92px minmax(0, 1fr)", gap: 8, fontSize: 11, color: "#8A8778",
                        padding: "8px 0 4px", borderBottom: "1px solid #E8E2D2" }}>
            <span>Dia</span><span style={{ textAlign: "right" }}>Cancelados</span><span style={{ textAlign: "right" }}>Perdido</span><span>Taxa</span>
          </div>
          {r.linhasCanc.map((l) => {
            const aberto = diaAberto === l.d;
            const pior = r.piorCanc && l.d === r.piorCanc.d && l.taxa > 0;
            return (
              <div key={l.d} style={{ borderBottom: "1px solid #F0EBDD" }}>
                <div onClick={() => setDiaAberto(aberto ? null : l.d)}
                     style={{ display: "grid", gridTemplateColumns: "54px 74px 92px minmax(0, 1fr)", gap: 8, alignItems: "center", fontSize: 12.5,
                              padding: "7px 0", cursor: "pointer", background: pior ? "#FBEFEF" : "transparent" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
                    {aberto ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{NOME_DIA[l.d]}
                  </span>
                  <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.cancelados}</span>
                  <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{brlCurto(l.valor)}</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ flex: 1, height: 8, background: "#F0ECE2", borderRadius: 4, overflow: "hidden" }}>
                      <span style={{ display: "block", height: "100%", width: `${((l.taxa || 0) / r.maxTaxa) * 100}%`, background: "#A32D2D" }} />
                    </span>
                    <span style={{ width: 40, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.taxa == null ? "—" : `${num1(l.taxa)}%`}</span>
                  </span>
                </div>
                {aberto && (
                  <div style={{ background: "#FBF8F1", borderRadius: 8, padding: "6px 8px", marginBottom: 8 }}>
                    {listaDoDia(l.d).length === 0 && <div style={{ fontSize: 11.5, color: "#8A8778" }}>Nenhum cancelamento.</div>}
                    {listaDoDia(l.d).map((x, i) => (
                      <div key={i} style={{ display: "grid", gridTemplateColumns: "40px 40px 92px minmax(0, 1fr) 70px", gap: 6, fontSize: 11.5, padding: "2px 0" }}>
                        <span style={{ color: "#8A8778" }}>{dataBR(x.dia)}</span>
                        <span style={{ color: "#8A8778" }}>{x.hora}</span>
                        <span>{x.canal}</span>
                        <span style={{ color: "#8A8778", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={x.motivo || ""}>
                          {motivoBonito(x.motivo)}
                        </span>
                        <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{brl(x.valor)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 10 }}>
        <div style={cardStyle}>
          <div style={tituloStyle}>Horário de pico · Entrega</div>
          <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: -4, marginBottom: 8 }}>
            Média de entregas por hora, pela hora em que o pedido entrou
          </div>
          <MapaCalor grupo="entrega" ritmo={ritmo} dias={r.dias} noites={r.noites} cor="#2A78D6" />
        </div>
        <div style={cardStyle}>
          <div style={tituloStyle}>Horário de pico · Salão</div>
          <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: -4, marginBottom: 8 }}>
            Média de pedidos de mesa por hora, pela hora em que a mesa abriu
          </div>
          <MapaCalor grupo="salao" ritmo={ritmo} dias={r.dias} noites={r.noites} cor="#C46A12" />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------
export default function PainelOperacao() {
  const [modo, setModo] = useState("30");
  const [dados, setDados] = useState(null);
  const [linhas, setLinhas] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [erroLinhas, setErroLinhas] = useState("");
  const [setorAberto, setSetorAberto] = useState(null);
  const [ritmo, setRitmo] = useState(null);
  const [erroRitmo, setErroRitmo] = useState("");
  const [baixando, setBaixando] = useState(false);

  const j = useMemo(() => janelas(modo), [modo]);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro(""); setErroLinhas(""); setErroRitmo("");
    const args = { p_inicio: ymd(j.ini), p_fim: ymd(j.fim), p_inicio_ant: ymd(j.iniAnt), p_fim_ant: ymd(j.fimAnt) };
    const [rOp, rLin, rRit] = await Promise.all([
      supabase.rpc("painel_operacao", args),
      supabase.rpc("desempenho_linhas", args),
      supabase.rpc("painel_ritmo", { p_inicio: args.p_inicio, p_fim: args.p_fim }),
    ]);
    if (rRit.error) {
      setErroRitmo(/does not exist|não existe|schema cache/i.test(rRit.error.message || "")
        ? "O Ritmo da semana ainda não foi instalado no banco: falta rodar a migração 230."
        : rRit.error.message);
      setRitmo(null);
    } else {
      setRitmo(rRit.data || {});
    }
    if (rOp.error) {
      setErro(/does not exist|não existe|schema cache/i.test(rOp.error.message || "")
        ? "O painel da operação ainda não foi instalado no banco: falta rodar a migração 190."
        : rOp.error.message);
      setDados(null);
    } else {
      setDados(rOp.data || {});
    }
    if (rLin.error) { setErroLinhas(rLin.error.message); setLinhas(null); }
    else setLinhas(rLin.data || []);
    setCarregando(false);
  }, [j]);
  useEffect(() => { carregar(); }, [carregar]);

  // Planilha com um pedido por linha, separada por ";" e com vírgula
  // decimal, para abrir direto no Excel e no Numbers em português.
  const baixarPlanilha = useCallback(async () => {
    setBaixando(true);
    const { data, error } = await supabase.rpc("painel_ritmo_pedidos", { p_inicio: ymd(j.ini), p_fim: ymd(j.fim) });
    setBaixando(false);
    if (error) { alert(`Não consegui montar a planilha: ${error.message}`); return; }
    const cab = ["Noite", "Dia da semana", "Hora", "Canal", "Tipo", "Valor", "Situação", "Motivo do cancelamento"];
    const campo = (s) => { const t = String(s ?? ""); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const linhasCsv = (data || []).map((p) => [
      dataBRAno(p.noite), NOME_DIA_LONGO[p.dia_semana] || "", p.hora, p.canal, NOME_GRUPO[p.grupo] || p.grupo,
      (Number(p.valor) || 0).toFixed(2).replace(".", ","), p.situacao, p.motivo || "",
    ]);
    const csv = "﻿" + [cab, ...linhasCsv].map((l) => l.map(campo).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedidos_${ymd(j.ini)}_a_${ymd(j.fim)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, [j]);

  // ---- contas ----
  const c = useMemo(() => {
    if (!dados) return null;
    const at = dados.atual || {}, an = dados.anterior || {};
    const fat = Number(at.faturamento) || 0, fatAnt = Number(an.faturamento) || 0;
    const ped = Number(at.pedidos) || 0, pedAnt = Number(an.pedidos) || 0;
    const ticket = ped ? fat / ped : 0, ticketAnt = pedAnt ? fatAnt / pedAnt : 0;

    const canalMapa = (lista) => Object.fromEntries((lista || []).map((k) => [k.canal, k]));
    const cA = canalMapa(at.por_canal), cP = canalMapa(an.por_canal);
    const canais = CANAIS.map((nome) => ({
      nome,
      valor: Number(cA[nome]?.valor) || 0,
      pedidos: Number(cA[nome]?.pedidos) || 0,
      ant: Number(cP[nome]?.valor) || 0,
    }));

    const cancel = dados.cancelados || [];
    const perdidos = cancel.filter((x) => !x.interno);
    const internos = cancel.filter((x) => x.interno);
    const valorPerdido = perdidos.reduce((s, x) => s + (Number(x.valor) || 0), 0);
    const valorInterno = internos.reduce((s, x) => s + (Number(x.valor) || 0), 0);
    const porCanal = {};
    perdidos.forEach((x) => {
      const k = x.canal;
      if (!porCanal[k]) porCanal[k] = { canal: k, qtd: 0, valor: 0, motivos: {} };
      porCanal[k].qtd += 1;
      porCanal[k].valor += Number(x.valor) || 0;
      const m = motivoBonito(x.motivo);
      porCanal[k].motivos[m] = (porCanal[k].motivos[m] || 0) + 1;
    });
    const perdasCanal = Object.values(porCanal)
      .map((p) => ({ ...p, motivo: Object.entries(p.motivos).sort((a, b) => b[1] - a[1])[0][0] }))
      .sort((a, b) => b.valor - a.valor);
    // "Teste" com valor dentro do horário da casa (17h às 4h): é o que
    // merece conferência com quem lançou.
    const testesSuspeitos = internos
      .filter((x) => Number(x.valor) > 0 && /teste/i.test(x.motivo || "")
        && (x.hora >= "17:00" || x.hora < "04:00"))
      .sort((a, b) => Number(b.valor) - Number(a.valor));

    // checklists
    const noites = [...(dados.noites || [])].sort();
    const reg = {};
    (dados.checklists || []).forEach((r) => { reg[`${r.dia}|${r.setor}|${r.etapa}`] = r; });
    const setores = (dados.setores || []).map((s) => {
      const etapas = {};
      ETAPAS.forEach(([et]) => {
        const temItens = !!s[et];
        let noHorario = 0, fora = 0;
        noites.forEach((n) => {
          const r = reg[`${n}|${s.chave}|${et}`];
          if (!r) return;
          if (r.no_horario) noHorario += 1; else fora += 1;
        });
        etapas[et] = { esperado: temItens ? noites.length : 0, noHorario, fora };
      });
      return { ...s, etapas };
    });
    let esperado = 0, feitos = 0, noHorarioTotal = 0;
    setores.forEach((s) => ETAPAS.forEach(([et]) => {
      esperado += s.etapas[et].esperado;
      if (s.etapas[et].esperado) {
        feitos += s.etapas[et].noHorario + s.etapas[et].fora;
        noHorarioTotal += s.etapas[et].noHorario;
      }
    }));
    const noitesSemSaida = noites.filter((n) => !setores.some((s) => reg[`${n}|${s.chave}|fechamento`])).length;

    // não conformes repetidos
    const nc = {};
    (dados.checklists || []).forEach((r) => (r.nao_conformes || []).forEach((it) => {
      const k = `${r.setor}|${it.item}`;
      if (!nc[k]) nc[k] = { setor: r.setor, item: it.item, vezes: 0, motivo: null, dia: "" };
      nc[k].vezes += 1;
      if (r.dia >= nc[k].dia) { nc[k].dia = r.dia; nc[k].motivo = it.motivo; }
    }));
    const rotuloSetor = Object.fromEntries(setores.map((s) => [s.chave, s.label]));
    const repetidos = Object.values(nc).filter((x) => x.vezes >= 2).sort((a, b) => b.vezes - a.vezes);

    const antCancel = dados.cancelados_anterior || {};
    return {
      fat, fatAnt, ped, pedAnt, ticket, ticketAnt, canais,
      valorPerdido, qtdPerdidos: perdidos.length, valorInterno, qtdInternos: internos.length,
      valorPerdidoAnt: Number(antCancel.valor) || 0,
      perdasCanal, testesSuspeitos,
      noites, reg, setores, esperado, feitos, noHorarioTotal, noitesSemSaida, repetidos, rotuloSetor,
    };
  }, [dados]);

  const linhasProduto = useMemo(() => {
    if (!linhas) return null;
    const ls = linhas.map((l) => ({ nome: l.linha || "Sem linha definida", atual: Number(l.valor_atual) || 0, ant: Number(l.valor_ant) || 0 }))
      .filter((l) => l.atual > 0 || l.ant > 0)
      .sort((a, b) => b.atual - a.atual);
    return { ls, max: Math.max(1, ...ls.map((l) => l.atual)) };
  }, [linhas]);

  const dias = Math.round((j.fim - j.ini) / 86400000) + 1;

  // ---- render ----
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <select value={modo} onChange={(e) => setModo(e.target.value)} style={selectStyle}>
          <option value="30">Últimos 30 dias</option>
          <option value="7">Últimos 7 dias</option>
          <option value="90">Últimos 90 dias</option>
          <option value="mes">Este mês</option>
        </select>
        <span style={{ fontSize: 12, color: "#8A8778" }}>
          {dataBR(ymd(j.ini))} a {dataBR(ymd(j.fim))} · comparado com {j.comparado}
        </span>
        {carregando && <Loader2 size={15} color="#8A8778" />}
      </div>

      {erro && <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>}

      {c && (
        <>
          {/* Faturamento em destaque + KPIs */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: 10 }}>
            <div style={{ ...cardStyle, gridColumn: "span 2", background: "#22231F", border: "none" }}>
              <div style={{ ...labelStyle, color: "#B9B3A4" }}>Faturamento</div>
              <div style={{ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 40, lineHeight: 1.1, color: "#FFFFFF",
                            fontVariantNumeric: "tabular-nums" }}>
                {brlCurto(c.fat)}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
                <span style={{ background: "#FFFFFF", borderRadius: 99, padding: "2px 9px" }}><Delta v={variacao(c.fat, c.fatAnt)} grande /></span>
                <span style={{ fontSize: 12, color: "#B9B3A4" }}>eram {brlCurto(c.fatAnt)}</span>
              </div>
            </div>
            <Kpi rotulo="Pedidos" valor={c.ped.toLocaleString("pt-BR")} delta={variacao(c.ped, c.pedAnt)} />
            <Kpi rotulo="Ticket médio" valor={brl(c.ticket)} delta={variacao(c.ticket, c.ticketAnt)} />
            <Kpi rotulo="Vendas perdidas" valor={brlCurto(c.valorPerdido)} cor="#A32D2D"
                 delta={variacao(c.valorPerdido, c.valorPerdidoAnt)} inverso extra={`${c.qtdPerdidos} cancelados`} />
          </div>

          {/* Faturamento por noite */}
          <div style={{ ...cardStyle, marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
              <div style={tituloStyle}>Faturamento por noite</div>
              <div style={{ display: "flex", gap: 14, fontSize: 11.5, color: "#8A8778" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 14, height: 3, background: "#2A78D6", borderRadius: 2 }} />Este período</span>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 14, borderTop: "2px dashed #A9A496" }} />Período anterior</span>
              </div>
            </div>
            <GraficoNoites atual={dados.atual?.por_noite} anterior={dados.anterior?.por_noite} ini={j.ini} iniAnt={j.iniAnt} dias={dias} />
          </div>

          {/* Canais */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: 10 }}>
            {c.canais.map((k) => (
              <div key={k.nome} style={cardStyle}>
                <div style={labelStyle}>{k.nome}</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums" }}>{brlCurto(k.valor)}</div>
                <Delta v={variacao(k.valor, k.ant)} />
                <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 2 }}>
                  {k.pedidos} pedidos · {c.fat ? Math.round((k.valor / c.fat) * 100) : 0}% do total
                </div>
              </div>
            ))}
          </div>

          {/* Linhas de produto */}
          <div style={{ ...cardStyle, marginBottom: 10 }}>
            <div style={tituloStyle}>Faturamento por linha de produto</div>
            {erroLinhas && <div style={{ fontSize: 12, color: "#A32D2D" }}>{erroLinhas}</div>}
            {linhasProduto && linhasProduto.ls.length === 0 && <div style={{ fontSize: 12, color: "#8A8778" }}>Sem vendas com item no período.</div>}
            {linhasProduto && linhasProduto.ls.map((l) => (
              <div key={l.nome} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 160px) minmax(0, 1fr) 96px 64px", gap: 8,
                                         alignItems: "center", fontSize: 12.5, padding: "5px 0" }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#22231F" }}>{l.nome}</span>
                <div style={{ background: "#F3EFE4", borderRadius: "0 5px 5px 0", height: 12 }}>
                  <div style={{ width: `${(l.atual / linhasProduto.max) * 100}%`, height: "100%", background: "#2A78D6", borderRadius: "0 5px 5px 0" }} />
                </div>
                <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{brlCurto(l.atual)}</span>
                <span style={{ textAlign: "right" }}><Delta v={variacao(l.atual, l.ant)} novo={!l.ant} /></span>
              </div>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 10, marginBottom: 10 }}>
            {/* Cancelamentos */}
            <div style={cardStyle}>
              <div style={tituloStyle}>Cancelamentos</div>
              <div style={{ display: "flex", gap: 20, marginBottom: 8, flexWrap: "wrap" }}>
                <div>
                  <div style={labelStyle}>Venda perdida</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "#A32D2D" }}>{brl(c.valorPerdido)}</div>
                  <div style={{ fontSize: 11, color: "#8A8778" }}>{c.qtdPerdidos} pedidos</div>
                </div>
                <div>
                  <div style={labelStyle}>Internos (teste, transferência…)</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "#854F0B" }}>{brl(c.valorInterno)}</div>
                  <div style={{ fontSize: 11, color: "#8A8778" }}>{c.qtdInternos} lançamentos</div>
                </div>
              </div>
              {c.perdasCanal.length === 0 && <div style={{ fontSize: 12, color: "#8A8778" }}>Nenhuma venda perdida no período.</div>}
              {c.perdasCanal.map((p) => (
                <div key={p.canal} style={{ display: "grid", gridTemplateColumns: "92px minmax(0, 1fr) 84px", gap: 8, fontSize: 12.5,
                                            padding: "6px 0", borderTop: "1px solid #F0EBDD" }}>
                  <span>{p.canal}</span>
                  <span style={{ color: "#8A8778", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.motivo}>
                    {p.qtd} · {p.motivo}
                  </span>
                  <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{brl(p.valor)}</span>
                </div>
              ))}
              {c.testesSuspeitos.length > 0 && (
                <div style={{ marginTop: 10, background: "#FBF0D5", borderRadius: 10, padding: "9px 11px" }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, fontWeight: 700, color: "#854F0B", marginBottom: 4 }}>
                    <AlertTriangle size={14} /> "Teste" com valor em horário de serviço
                  </div>
                  {c.testesSuspeitos.map((t, i) => (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "44px 42px 78px minmax(0, 1fr)", gap: 6, fontSize: 12, color: "#633806", padding: "2px 0" }}>
                      <span>{dataBR(t.dia)}</span><span>{t.hora}</span>
                      <span style={{ textAlign: "right", fontWeight: 700 }}>{brl(t.valor)}</span>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.quem || "sem nome"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Checklists */}
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                <div style={tituloStyle}>Checklists</div>
                <div style={{ fontSize: 12, color: "#8A8778" }}>
                  <b style={{ color: "#22231F" }}>{c.esperado ? Math.round((c.feitos / c.esperado) * 100) : 0}%</b> feitos ·{" "}
                  {c.noites.length} noites · {c.noitesSemSaida} sem nenhuma saída
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "92px 1fr 1fr", gap: 10, fontSize: 11, color: "#8A8778", margin: "6px 0 2px" }}>
                <span /><span>Entrada · 17h–20h</span><span>Saída · 23h–04h</span>
              </div>
              {c.setores.map((s) => {
                const aberto = setorAberto === s.chave;
                return (
                  <div key={s.chave} style={{ borderTop: "1px solid #F0EBDD" }}>
                    <div onClick={() => setSetorAberto(aberto ? null : s.chave)}
                         style={{ display: "grid", gridTemplateColumns: "92px 1fr 1fr", gap: 10, alignItems: "center", padding: "7px 0", cursor: "pointer" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 12.5, color: "#22231F" }}>
                        {aberto ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{s.label}
                      </span>
                      {ETAPAS.map(([et]) => <BarraChecklist key={et} {...s.etapas[et]} />)}
                    </div>
                    {aberto && (
                      <div style={{ background: "#FBF8F1", borderRadius: 8, padding: "6px 8px", marginBottom: 8 }}>
                        {[...c.noites].reverse().map((n) => (
                          <div key={n} style={{ display: "grid", gridTemplateColumns: "44px 1fr 1fr", gap: 8, fontSize: 11.5, padding: "3px 0" }}>
                            <span style={{ color: "#8A8778" }}>{dataBR(n)}</span>
                            {ETAPAS.map(([et]) => {
                              const r = c.reg[`${n}|${s.chave}|${et}`];
                              if (!s.etapas[et].esperado) return <span key={et} style={{ color: "#B4AF9E" }}>—</span>;
                              if (!r) return <span key={et} style={{ color: "#A32D2D" }}>não fez</span>;
                              return (
                                <span key={et} style={{ color: r.no_horario ? "#0F6E56" : "#854F0B" }} title={(r.nao_conformes || []).map((x) => `${x.item}: ${x.motivo || "sem motivo"}`).join("\n")}>
                                  {r.quando?.slice(6)} · {String(r.responsavel || "").split(" ")[0]}
                                  {(r.nao_conformes || []).length > 0 && ` · ${r.nao_conformes.length} NC`}
                                </span>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ display: "flex", gap: 12, marginTop: 8, fontSize: 11, color: "#8A8778", flexWrap: "wrap" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "#1BAF7A" }} />no horário</span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "#EDA100" }} />fora do horário</span>
                <span style={{ display: "flex", alignItems: "center", gap: 4 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "#EFE9DA" }} />não feito</span>
              </div>
            </div>
          </div>

          {/* Não conformes que se repetem */}
          {c.repetidos.length > 0 && (
            <div style={cardStyle}>
              <div style={tituloStyle}>Não conformes que se repetem</div>
              {c.repetidos.map((r) => (
                <div key={`${r.setor}|${r.item}`} style={{ display: "grid", gridTemplateColumns: "90px minmax(0, 1fr) 54px minmax(0, 1fr)", gap: 8,
                                                          fontSize: 12.5, padding: "6px 0", borderTop: "1px solid #F0EBDD" }}>
                  <span style={{ color: "#8A8778" }}>{c.rotuloSetor[r.setor] || r.setor}</span>
                  <span>{r.item}</span>
                  <span style={{ textAlign: "right", fontWeight: 700 }}>{r.vezes}×</span>
                  <span style={{ color: "#8A8778", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    último ({dataBR(r.dia)}): {r.motivo || "sem motivo"}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Ritmo da semana */}
          {erroRitmo && <div style={{ ...avisoStyle, marginTop: 20 }}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erroRitmo}</div></div>}
          {ritmo && (
            <RitmoDaSemana ritmo={ritmo} cancelados={dados.cancelados} modo={modo}
                           onBaixar={baixarPlanilha} baixando={baixando} />
          )}
        </>
      )}
    </div>
  );
}

const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 14, padding: "14px 16px" };
const labelStyle = { fontSize: 10.5, color: "#8A8778", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 4 };
const tituloStyle = { fontSize: 14, fontWeight: 800, color: "#22231F", marginBottom: 8 };
const selectStyle = { padding: "8px 10px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 13, background: "#FFFFFF", color: "#22231F" };
const chipStyle = { background: "#F4F1E8", borderRadius: 8, padding: "5px 9px", fontSize: 12, color: "#22231F" };
const destaqueStyle = { display: "inline-block", background: "#22231F", color: "#FFFFFF", borderRadius: 8, padding: "3px 8px", fontSize: 12, fontWeight: 600 };
const botaoStyle = { display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 8, border: "1px solid #E8E2D2",
                     background: "#FFFFFF", color: "#22231F", fontSize: 12.5, fontWeight: 600, cursor: "pointer" };
const avisoStyle = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 14 };

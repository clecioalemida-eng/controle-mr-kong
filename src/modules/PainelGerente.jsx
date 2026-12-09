// ===== PainelGerente.jsx =====
// Painel da gerente: o prêmio mensal pelos 4 indicadores (KPIs), que
// substitui os 2% do faturamento (plano combinado com o Clécio em
// 09/12/2026; mockup em docs/mockup_painel_gerente.html).
//
//   Fixo R$ 2.200 + prêmio de até R$ 3.300. Cada KPI vale R$ 687,50 na
//   meta e paga 0% / 50% / 100% / 120% conforme a faixa. Cada KPI é
//   apurado separado: ir mal em um não zera os outros.
//
// Os números vêm da função painel_gerente (migração 229), que junta:
//   * tempo de lanche: aceito → pronto no KDS do CardápioWeb (migração 175)
//   * cancelamentos e faturamento: o cache de pedidos, como o card Operação
//   * checklists e não conformes: registros_checklist
//   * Google, falta/advertência e fase da transição: gerente_premio_mes,
//     que só o administrador lança
// A conta do prêmio (faixas, descontos, transição) fica toda AQUI, em
// calcular(). Quando o mês fecha, a tela grava o resultado dessa conta em
// gerente_premio_mes.fechamento, e o histórico mostra essa foto.
//
// Chave de permissão: "gerente" (lib/permissoes.js, tabela modulos e
// cargo_permissoes). O cargo Gerente vê; só administrador lança e fecha.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, AlertTriangle, Lock } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// ---------------------------------------------------------------------------
// Regras do plano
// ---------------------------------------------------------------------------
const FIXO = 2200;
const VALOR_KPI = 687.5;                 // cada KPI na meta
const FATORES = [0, 0.5, 1, 1.2];        // abaixo do mínimo, mínimo, meta, excelente
const TETO_DESCONTOS = 500;
const DESCONTO_GOOGLE = 50;              // avaliação 1–2★ sem resposta em 24 h
const DESCONTO_NAO_CONFORME = 100;       // mesmo item não conforme 3+ vezes no mês
const GARANTIA_MES3 = 1500;              // prêmio mínimo no mês 3 da transição
const MIN_AVALIACOES = 30;               // abaixo disso o Google paga no máximo 50%

const FAIXAS = [
  { nome: "abaixo do mínimo", fundo: "#FBE4E1", cor: "#A32D2D", borda: "#D9534F", regua: "#F3C6C0" },
  { nome: "mínimo",           fundo: "#FBF0CF", cor: "#8A6A0F", borda: "#E3B341", regua: "#F4DE96" },
  { nome: "meta",             fundo: "#DDF2E8", cor: "#0F6E56", borda: "#1BAF7A", regua: "#A9DFC6" },
  { nome: "excelente",        fundo: "#DCE8FA", cor: "#1F4E96", borda: "#3A7BD5", regua: "#ADC8F0" },
];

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
  return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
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
  const noitesQueFaltam = Number(d.noites_que_faltam) || 0;
  const faturamento = Number(d.faturamento) || 0;
  const faturamentoProjetado = noitesApuradas > 0
    ? Math.max(faturamento, (faturamento / noitesApuradas) * noitesNoMes)
    : 0;

  const kpis = [];

  // 1. Tempo de lanche ------------------------------------------------------
  {
    const t = d.tempo || {};
    const total = Number(t.pedidos) || 0;
    const noTempo = Number(t.no_tempo) || 0;
    const v = total > 0 ? arred((noTempo / total) * 100, 1) : null;
    const faixa = v == null ? 0 : v >= 90 ? 3 : v >= 80 ? 2 : v >= 70 ? 1 : 0;
    let falta = null;
    if (v != null && faixa < 3) {
      const alvo = [70, 80, 90][faixa];
      const pedidosAMais = Math.max(1, Math.ceil((alvo / 100) * total - noTempo));
      falta = { texto: `Faltam ${num(alvo - v)} pontos (uns ${pedidosAMais} pedidos a mais no tempo) para a faixa ${FAIXAS[faixa + 1].nome}.`, ganho: VALOR_KPI * (FATORES[faixa + 1] - FATORES[faixa]) };
    }
    kpis.push({
      chave: "tempo", rotulo: "Tempo de lanche", icone: "⏱",
      valor: v, valorTxt: v == null ? "—" : `${num(v)}%`,
      detalhe: total > 0 ? `pedidos prontos em até 20 min (aceito → pronto) · ${noTempo} de ${total}` : "nenhum pedido com tempo no mês",
      obs: Number(t.sem_pronto) > 0 ? `${t.sem_pronto} pedidos sem "pronto" no KDS contam como fora do tempo.` : null,
      faixa, pagou: VALOR_KPI * FATORES[faixa], falta,
      regua: { min: 0, max: 100, cortes: [70, 80, 90], invertida: false },
    });
  }

  // 2. Cancelamentos --------------------------------------------------------
  {
    const c = d.cancelamentos || {};
    const perdido = Number(c.valor) || 0;
    const v = faturamento > 0 ? arred((perdido / faturamento) * 100, 2) : null;
    const faixa = v == null ? 0 : v > 1.5 ? 0 : v >= 1.0 ? 1 : v >= 0.6 ? 2 : 3;
    let falta = null;
    if (v != null && faixa < 3) {
      const base = faturamentoProjetado || faturamento;
      const limitePct = [1.5, 0.99, 0.59][faixa];
      const limite = (limitePct / 100) * base;
      falta = {
        texto: perdido <= limite
          ? `Para a faixa ${FAIXAS[faixa + 1].nome}, a venda perdida do mês precisa fechar em até ${brl0(limite)} (com o faturamento projetado de ${brl0(base)}). Hoje está em ${brl0(perdido)}: dá para chegar se as próximas noites quase não perderem venda.`
          : `Para a faixa ${FAIXAS[faixa + 1].nome}, a venda perdida do mês precisa fechar em até ${brl0(limite)} (com o faturamento projetado de ${brl0(base)}). Já está em ${brl0(perdido)}.`,
        ganho: VALOR_KPI * (FATORES[faixa + 1] - FATORES[faixa]),
      };
    }
    const testes = c.testes || [];
    kpis.push({
      chave: "cancelamentos", rotulo: "Cancelamentos", icone: "✕",
      valor: v, valorTxt: v == null ? "—" : `${num(v, 2)}%`,
      detalhe: `venda perdida ÷ faturamento · ${brl0(perdido)} de ${brl0(faturamento)}`,
      obs: testes.length > 0
        ? `Inclui ${testes.length} "teste${testes.length > 1 ? "s" : ""}" com valor, em horário de serviço, sem dizer quem nem por quê (${brl(testes.reduce((s, x) => s + (Number(x.valor) || 0), 0))}).`
        : null,
      faixa, pagou: VALOR_KPI * FATORES[faixa], falta,
      regua: { min: 0, max: 2, cortes: [0.6, 1.0, 1.5], invertida: true },
    });
  }

  // 3. Google ---------------------------------------------------------------
  {
    const nota = cfg.google_nota != null ? Number(cfg.google_nota) : null;
    const qtd = Number(cfg.google_avaliacoes) || 0;
    const faixaNota = nota == null ? 0 : nota >= 4.8 ? 3 : nota >= 4.6 ? 2 : nota >= 4.3 ? 1 : 0;
    const comTeto = nota != null && qtd < MIN_AVALIACOES && faixaNota > 1;
    const faixa = comTeto ? 1 : faixaNota;
    let falta = null;
    if (nota != null && comTeto) {
      falta = { texto: `A nota está na faixa ${FAIXAS[faixaNota].nome}, mas com menos de ${MIN_AVALIACOES} avaliações novas paga no máximo 50%. Faltam ${MIN_AVALIACOES - qtd} avaliações.`, ganho: VALOR_KPI * (FATORES[faixaNota] - FATORES[1]) };
    } else if (nota != null && faixa < 3) {
      const alvo = [4.3, 4.6, 4.8][faixa];
      const extra = qtd < MIN_AVALIACOES && faixa + 1 > 1 ? ` E precisa de ${MIN_AVALIACOES - qtd} avaliações a mais para valer acima de 50%.` : "";
      falta = { texto: `A nota precisa subir para ${num(alvo, 1)} para a faixa ${FAIXAS[faixa + 1].nome}.${extra}`, ganho: VALOR_KPI * (FATORES[faixa + 1] - FATORES[faixa]) };
    }
    kpis.push({
      chave: "google", rotulo: "Google", icone: "★",
      valor: nota, valorTxt: nota == null ? "—" : num(nota, Math.round(nota * 100) % 10 === 0 ? 1 : 2),
      detalhe: nota == null ? "ainda não lançado neste mês" : `nota média das avaliações novas do mês · ${qtd} avaliações`,
      obs: nota == null ? "O Clécio lança a nota e a quantidade de avaliações do mês." : null,
      faixa, teto: comTeto, pagou: VALOR_KPI * FATORES[faixa], falta,
      regua: { min: 3.6, max: 5, cortes: [4.3, 4.6, 4.8], invertida: false },
    });
  }

  // 4. Checklists -----------------------------------------------------------
  {
    const linhas = d.checklists || [];
    let esperado = 0, pontos = 0, esperadoPorNoite = 0;
    linhas.forEach((l) => {
      esperado += Number(l.esperado) || 0;
      pontos += (Number(l.no_horario) || 0) + 0.5 * (Number(l.fora) || 0);
    });
    esperadoPorNoite = linhas.length;
    const v = esperado > 0 ? arred((pontos / esperado) * 100, 1) : null;
    const faixa = v == null ? 0 : v >= 95 ? 3 : v >= 80 ? 2 : v >= 60 ? 1 : 0;
    let falta = null;
    if (v != null && faixa < 3) {
      const alvo = [60, 80, 95][faixa];
      const totalMes = esperadoPorNoite * noitesNoMes;
      const restante = esperadoPorNoite * noitesQueFaltam;
      const precisa = (alvo / 100) * totalMes - pontos;
      if (restante > 0 && precisa <= restante) {
        const pct = Math.max(0, Math.ceil((precisa / restante) * 100));
        falta = { texto: `Nas ${noitesQueFaltam} noites que faltam, precisa de uns ${pct}% no horário para fechar o mês na faixa ${FAIXAS[faixa + 1].nome} (${alvo}%).`, ganho: VALOR_KPI * (FATORES[faixa + 1] - FATORES[faixa]) };
      } else if (restante > 0) {
        falta = { texto: `Mesmo com 100% nas ${noitesQueFaltam} noites que faltam, o mês não chega mais a ${alvo}%.`, ganho: 0 };
      }
    }
    const piores = linhas
      .map((l) => ({ ...l, faltou: (Number(l.esperado) || 0) - (Number(l.no_horario) || 0) - (Number(l.fora) || 0) }))
      .filter((l) => l.faltou > 0)
      .sort((a, b) => b.faltou - a.faltou)
      .slice(0, 3);
    kpis.push({
      chave: "checklists", rotulo: "Checklists", icone: "✓",
      valor: v, valorTxt: v == null ? "—" : `${num(v)}%`,
      detalhe: esperado > 0
        ? `todos os setores × abertura e fechamento · ${num(pontos, pontos % 1 ? 1 : 0)} de ${esperado} (fora do horário vale meio)`
        : "nenhuma noite apurada",
      obs: piores.length > 0
        ? `Quem mais falta: ${piores.map((p) => `${p.label} (${p.etapa}, ${p.faltou}×)`).join(", ")}.`
        : null,
      faixa, pagou: VALOR_KPI * FATORES[faixa], falta,
      regua: { min: 0, max: 100, cortes: [60, 80, 95], invertida: false },
    });
  }

  // Descontos ---------------------------------------------------------------
  const descontos = [];
  const semResposta = Number(cfg.google_sem_resposta) || 0;
  if (semResposta > 0) {
    descontos.push({
      item: `Avaliação 1–2★ no Google${semResposta > 1 ? ` (${semResposta})` : ""}`,
      motivo: "sem resposta em 24 h",
      valor: semResposta * DESCONTO_GOOGLE,
    });
  }
  (d.nao_conformes || []).filter((n) => Number(n.vezes) >= 3).forEach((n) => {
    descontos.push({
      quando: n.ultimo,
      item: `${n.label} · "${n.item}"`,
      motivo: `não conforme ${n.vezes} vezes no mês`,
      valor: DESCONTO_NAO_CONFORME,
    });
  });
  const perto = (d.nao_conformes || []).filter((n) => Number(n.vezes) === 2)
    .map((n) => ({ item: `${n.label} · "${n.item}"`, motivo: n.motivo }));
  const somaDescontos = descontos.reduce((s, x) => s + x.valor, 0);
  const descontoAplicado = Math.min(somaDescontos, TETO_DESCONTOS);

  // Prêmio --------------------------------------------------------------------
  const bruto = kpis.reduce((s, k) => s + k.pagou, 0);
  let premio = Math.max(0, bruto - descontoAplicado);
  const falta = !!cfg.falta_advertencia;
  if (falta) premio = premio / 2;
  let garantiaAplicada = false;
  if (fase === "mes3" && premio < GARANTIA_MES3) { premio = GARANTIA_MES3; garantiaAplicada = true; }
  const totalNovo = FIXO + premio;

  const percentualAntigo = Number(d.percentual_antigo) || 2;
  const variavelAntigo = faturamentoProjetado * (percentualAntigo / 100);
  const totalAntigo = FIXO + variavelAntigo;
  const comparaModelos = fase === "mes1" || fase === "mes2";
  const pagaAntigo = comparaModelos && totalAntigo > totalNovo;
  const totalPago = pagaAntigo ? totalAntigo : totalNovo;

  return {
    fase, faturamento, faturamentoProjetado, noitesApuradas, noitesNoMes, noitesQueFaltam,
    kpis, descontos, perto, somaDescontos, descontoAplicado,
    bruto, premio, falta, garantiaAplicada, totalNovo,
    percentualAntigo, variavelAntigo, totalAntigo, comparaModelos, pagaAntigo, totalPago,
  };
}

// ---------------------------------------------------------------------------
// Pedaços da tela
// ---------------------------------------------------------------------------
function Pilula({ faixa, texto }) {
  const f = FAIXAS[faixa] || FAIXAS[0];
  return (
    <span style={{
      display: "inline-block", fontSize: 10, fontWeight: 800, letterSpacing: 0.3, textTransform: "uppercase",
      padding: "3px 9px", borderRadius: 999, background: f.fundo, color: f.cor, whiteSpace: "nowrap",
    }}>{texto || f.nome}</span>
  );
}

// Régua das faixas, com a marca de onde o KPI está.
function Regua({ regua, valor }) {
  const { min, max, cortes, invertida } = regua;
  const pos = (x) => ((Math.min(max, Math.max(min, x)) - min) / (max - min)) * 100;
  const limites = [min, ...cortes, max];
  const segmentos = [];
  for (let i = 0; i < 4; i += 1) {
    const faixa = invertida ? 3 - i : i;
    segmentos.push({ largura: pos(limites[i + 1]) - pos(limites[i]), cor: FAIXAS[faixa].regua });
  }
  const fmt = (x) => String(x).replace(".", ",");
  return (
    <div style={{ margin: "12px 0 2px" }}>
      <div style={{ position: "relative" }}>
        <div style={{ display: "flex", height: 10, borderRadius: 6, overflow: "hidden" }}>
          {segmentos.map((s, i) => <span key={i} style={{ width: `${s.largura}%`, background: s.cor }} />)}
        </div>
        {valor != null && (
          <div style={{ position: "absolute", top: -4, left: `calc(${pos(valor)}% - 1.5px)`, width: 3, height: 18, background: "#22231F", borderRadius: 2 }} />
        )}
      </div>
      <div style={{ position: "relative", height: 14, fontSize: 10, color: "#8A8778", marginTop: 3 }}>
        {cortes.map((c) => (
          <span key={c} style={{ position: "absolute", left: `${pos(c)}%`, transform: "translateX(-50%)" }}>{fmt(c)}</span>
        ))}
      </div>
    </div>
  );
}

function CartaoKpi({ k, extra }) {
  const f = FAIXAS[k.faixa];
  return (
    <div style={{ ...cardStyle, borderLeft: `5px solid ${f.borda}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={miniLabel}>{k.icone} {k.rotulo}</div>
        <Pilula faixa={k.faixa} texto={k.teto ? "mínimo (teto)" : null} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 6 }}>
        <div style={{ fontSize: 24, fontWeight: 800, color: k.faixa === 0 && k.valor != null ? "#A32D2D" : "#22231F", fontVariantNumeric: "tabular-nums" }}>{k.valorTxt}</div>
        <div style={{ fontSize: 17, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{brl(k.pagou)}</div>
      </div>
      <div style={cinza}>{k.detalhe}</div>
      <Regua regua={k.regua} valor={k.valor} />
      {(k.falta || k.obs || extra) && (
        <div style={caixaBege}>
          {k.falta && (
            <div>
              {k.falta.texto}
              {k.falta.ganho > 0 && <> → <b style={{ color: "#0F6E56" }}>+{brl(k.falta.ganho)}</b></>}
            </div>
          )}
          {k.obs && <div style={{ ...cinza, marginTop: k.falta ? 4 : 0 }}>{k.obs}</div>}
          {extra}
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
    const { data, error } = await supabase.rpc("painel_gerente", { p_mes: mes });
    if (error) {
      setErro(/painel_gerente/.test(error.message || "") && /function|função/i.test(error.message || "")
        ? "Falta rodar a migração 229 no Supabase."
        : error.message);
      setDados(null);
    } else {
      setDados(data);
    }
    setCarregando(false);
  }, [mes]);

  useEffect(() => { carregar(); }, [carregar]);

  const fechado = dados?.config?.fechamento || null;
  const calculo = useMemo(() => {
    if (!dados) return null;
    return fechado || calcular(dados);
  }, [dados, fechado]);

  const mesAtual = mesDaNoiteAtual();
  const podeAvancar = mes < mesAtual;

  return (
    <div style={pageStyle}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={onVoltar} style={iconBtn} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "#22231F" }}>Painel da gerente</div>
            <div style={{ fontSize: 12, color: "#8A8778" }}>Prêmio por indicadores</div>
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

        {aba === "regras" && <ComoFunciona />}

        {aba !== "regras" && carregando && (
          <div style={{ ...cardStyle, display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
            <Loader2 size={16} className="spin" /> Juntando os números do mês…
          </div>
        )}
        {aba !== "regras" && !carregando && erro && (
          <div style={avisoBloqueio}><AlertTriangle size={16} /> {erro}</div>
        )}

        {aba === "mes" && !carregando && dados && calculo && (
          <EsteMes
            mes={mes} setMes={setMes} podeAvancar={podeAvancar}
            dados={dados} c={calculo} fechado={!!fechado}
            verTestes={verTestes} setVerTestes={setVerTestes}
            isAdmin={isAdmin} aoSalvar={carregar}
          />
        )}

        {aba === "historico" && !carregando && dados && (
          <Historico dados={dados} atual={fechado ? null : calculo} mes={mes} mesAtual={mesAtual} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba "Este mês"
// ---------------------------------------------------------------------------
function EsteMes({ mes, setMes, podeAvancar, dados, c, fechado, verTestes, setVerTestes, isAdmin, aoSalvar }) {
  const testes = dados.cancelamentos?.testes || [];
  const apuradoAte = dados.apurado_ate;
  const progresso = c.noitesNoMes > 0 ? Math.min(100, (c.noitesApuradas / c.noitesNoMes) * 100) : 0;

  return (
    <>
      {/* troca de mês */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <button onClick={() => setMes(somarMeses(mes, -1))} style={iconBtn} aria-label="Mês anterior"><ChevronLeft size={16} /></button>
        <div style={{ flex: 1, textAlign: "center", fontWeight: 800, fontSize: 14 }}>{nomeMes(mes)}</div>
        <button onClick={() => podeAvancar && setMes(somarMeses(mes, 1))} disabled={!podeAvancar}
          style={{ ...iconBtn, opacity: podeAvancar ? 1 : 0.35, cursor: podeAvancar ? "pointer" : "default" }} aria-label="Próximo mês">
          <ChevronRight size={16} />
        </button>
      </div>

      {c.fase === "antes" && (
        <div style={{ ...avisoBloqueio, marginBottom: 10 }}>
          <AlertTriangle size={16} /> Este mês é de antes do plano. Os números aparecem só para comparação.
        </div>
      )}

      {/* total do mês */}
      <div style={{ ...cardStyle, background: "#22231F", borderColor: "#22231F", color: "#F3EFE3" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
          <div>
            <div style={{ ...miniLabel, color: "#BDB8A6" }}>
              {fechado ? "Mês fechado" : apuradoAte ? `${nomeMes(mes).split(" ")[0]} · até a noite de ${dataCurta(apuradoAte)}` : nomeMes(mes)}
            </div>
            <div style={{ fontSize: 32, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{brl(c.totalPago)}</div>
            <div style={{ fontSize: 12, color: "#BDB8A6" }}>
              {fechado ? "total do mês (fixo + prêmio)" : "total previsto do mês (fixo + prêmio), se o mês fechar como está"}
            </div>
          </div>
          <span style={{ background: "#FFE9A8", color: "#22231F", fontWeight: 800, fontSize: 11, padding: "3px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>
            {fechado && <Lock size={10} style={{ marginRight: 3, verticalAlign: -1 }} />}{FASES[c.fase] || c.fase}
          </span>
        </div>
        {!fechado && (
          <>
            <div style={{ height: 8, background: "#3A3B35", borderRadius: 6, overflow: "hidden", marginTop: 10 }}>
              <span style={{ display: "block", height: "100%", width: `${progresso}%`, background: "#FFE9A8" }} />
            </div>
            <div style={{ fontSize: 12, color: "#BDB8A6", marginTop: 4 }}>
              {c.noitesApuradas} de {c.noitesNoMes} noites apuradas · a noite de hoje entra amanhã às 05:30
            </div>
          </>
        )}
      </div>

      <div style={{ ...grid3, marginTop: 10 }}>
        <div style={cardStyle}>
          <div style={miniLabel}>Fixo</div>
          <div style={numMedio}>{brl(FIXO)}</div>
          <div style={cinza}>não muda</div>
        </div>
        <div style={cardStyle}>
          <div style={miniLabel}>Prêmio dos KPIs</div>
          <div style={numMedio}>{brl(c.premio)}</div>
          <div style={cinza}>
            {brl(c.bruto)} dos KPIs{c.descontoAplicado > 0 ? ` − ${brl(c.descontoAplicado)} de descontos` : ""}
            {c.falta ? " · pela metade (falta ou advertência)" : ""}
            {c.garantiaAplicada ? ` · garantido ${brl(GARANTIA_MES3)} no mês 3` : ""}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={miniLabel}>Prêmio na meta</div>
          <div style={{ ...numMedio, color: "#8A8778" }}>{brl(VALOR_KPI * 4)}</div>
          <div style={cinza}>os 4 KPIs na meta · máximo {brl(VALOR_KPI * 1.2 * 4)}</div>
        </div>
      </div>

      {/* transição */}
      {c.comparaModelos && (
        <>
          <div style={sectionLabel}>Transição: modelo antigo × novo</div>
          <div style={cardStyle}>
            <table style={tabela}>
              <thead>
                <tr><th style={th}></th><th style={{ ...th, textAlign: "right" }}>Modelo antigo</th><th style={{ ...th, textAlign: "right" }}>Modelo novo</th></tr>
              </thead>
              <tbody>
                <tr><td style={td}>Fixo</td><td style={tdR}>{brl(FIXO)}</td><td style={tdR}>{brl(FIXO)}</td></tr>
                <tr>
                  <td style={td}>Variável</td>
                  <td style={tdR}>{brl(c.variavelAntigo)}<div style={cinza}>{num(c.percentualAntigo, c.percentualAntigo % 1 ? 1 : 0)}% de {brl0(c.faturamentoProjetado)}{fechado ? "" : " (projetado)"}</div></td>
                  <td style={tdR}>{brl(c.premio)}<div style={cinza}>KPIs − descontos</div></td>
                </tr>
                <tr>
                  <td style={td}><b>Total</b></td>
                  <td style={tdR}><b>{brl(c.totalAntigo)}</b>{c.pagaAntigo && <div style={{ marginTop: 3 }}><Pilula faixa={2} texto="é o que paga" /></div>}</td>
                  <td style={tdR}><b>{brl(c.totalNovo)}</b>{!c.pagaAntigo && <div style={{ marginTop: 3 }}><Pilula faixa={2} texto="é o que paga" /></div>}</td>
                </tr>
              </tbody>
            </table>
            <div style={caixaBege}>
              Nos meses 1 e 2 ela recebe o <b>maior</b> dos dois. No mês 3 vale o modelo novo, com prêmio mínimo de {brl(GARANTIA_MES3)}. Do mês 4 em diante, só o modelo novo.
            </div>
          </div>
        </>
      )}

      {/* KPIs */}
      <div style={sectionLabel}>Os 4 indicadores · cada um vale até {brl(VALOR_KPI * 1.2)}</div>
      <div style={grid2}>
        {c.kpis.map((k) => (
          <CartaoKpi key={k.chave} k={k} extra={
            k.chave === "cancelamentos" && testes.length > 0 ? (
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
            ) : k.chave === "checklists" ? (
              <div style={{ marginTop: 4 }}><button onClick={() => irPara("#checklist")} style={linkBtn}>abrir o Checklist</button></div>
            ) : null
          } />
        ))}
      </div>

      {/* descontos */}
      <div style={sectionLabel}>Descontos do mês · teto {brl(TETO_DESCONTOS)}</div>
      <div style={cardStyle}>
        {c.descontos.length === 0 ? (
          <div style={{ fontSize: 13, color: "#0F6E56", fontWeight: 700 }}>Nenhum desconto neste mês.</div>
        ) : (
          <table style={tabela}>
            <thead><tr><th style={th}>Quando</th><th style={th}>Item</th><th style={th}>Motivo</th><th style={{ ...th, textAlign: "right" }}>Valor</th></tr></thead>
            <tbody>
              {c.descontos.map((x, i) => (
                <tr key={i}>
                  <td style={td}>{x.quando ? dataCurta(x.quando) : "no mês"}</td>
                  <td style={td}>{x.item}</td>
                  <td style={td}>{x.motivo}</td>
                  <td style={{ ...tdR, color: "#A32D2D" }}>−{brl(x.valor)}</td>
                </tr>
              ))}
              <tr>
                <td style={td} colSpan={3}><b>Total</b>{c.somaDescontos > TETO_DESCONTOS ? ` (${brl(c.somaDescontos)}, limitado ao teto)` : ""}</td>
                <td style={{ ...tdR, color: "#A32D2D" }}><b>−{brl(c.descontoAplicado)}</b></td>
              </tr>
            </tbody>
          </table>
        )}
        {(
          <div style={caixaBege}>
            {c.perto.length > 0 && (
              <div style={{ marginBottom: 4 }}>
                Chegando perto: {c.perto.map((p, i) => <span key={i}>{i ? ", " : ""}<b>{p.item}</b></span>)}{" "}
                {c.perto.length === 1 ? "está" : "estão"} não conforme 2 vezes. Na 3ª vira −{brl(DESCONTO_NAO_CONFORME)}.
              </div>
            )}
            <span style={cinza}>
              Falta injustificada ou advertência no mês corta o prêmio pela metade. Este mês: {c.falta ? <b style={{ color: "#A32D2D" }}>sim</b> : "nenhuma"}.
            </span>
          </div>
        )}
      </div>

      {isAdmin && <Lancamento mes={mes} dados={dados} calculo={c} fechado={fechado} aoSalvar={aoSalvar} />}
    </>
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

  useEffect(() => {
    setForm({
      google_nota: cfg.google_nota != null ? String(cfg.google_nota).replace(".", ",") : "",
      google_avaliacoes: cfg.google_avaliacoes != null ? String(cfg.google_avaliacoes) : "",
      google_sem_resposta: String(cfg.google_sem_resposta || 0),
      falta_advertencia: !!cfg.falta_advertencia,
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
    const nota = String(form.google_nota || "").replace(",", ".").trim();
    const linha = {
      mes,
      google_nota: nota === "" ? null : Number(nota),
      google_avaliacoes: form.google_avaliacoes === "" ? null : parseInt(form.google_avaliacoes, 10),
      google_sem_resposta: parseInt(form.google_sem_resposta, 10) || 0,
      falta_advertencia: !!form.falta_advertencia,
      fase: form.fase || null,
      observacao: form.observacao || null,
      atualizado_em: new Date().toISOString(),
      ...extra,
    };
    if (linha.google_nota != null && (Number.isNaN(linha.google_nota) || linha.google_nota < 1 || linha.google_nota > 5)) {
      setMsg({ erro: true, texto: "A nota do Google vai de 1 a 5." });
      setSalvando(false);
      return;
    }
    const { error } = await supabase.from("gerente_premio_mes").upsert(linha, { onConflict: "mes" });
    setSalvando(false);
    if (error) { setMsg({ erro: true, texto: error.message }); return; }
    setMsg({ erro: false, texto: "Salvo." });
    aoSalvar();
  }

  function fecharMes() {
    if (!window.confirm(`Fechar ${nomeMes(mes)}? O prêmio fica congelado em ${brl(calculo.premio)} e vai para o histórico.`)) return;
    gravar({ fechamento: { ...calcular({ ...dados, config: { ...dados.config, ...configDoForm(form) } }) }, fechado_em: new Date().toISOString() });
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

  return (
    <>
      <div style={sectionLabel}>Só administrador vê e lança</div>
      <div style={{ ...cardStyle, border: "1.5px dashed #C9BEE8", background: "#FBFAFE" }}>
        <div style={grid3}>
          {campo("Nota média do mês no Google", "google_nota", { inputMode: "decimal", placeholder: "ex.: 4,6" })}
          {campo("Avaliações novas no mês", "google_avaliacoes", { inputMode: "numeric" })}
          {campo("Avaliação 1–2★ sem resposta em 24 h", "google_sem_resposta", { inputMode: "numeric" })}
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#55534A" }}>
            Falta injustificada ou advertência
            <select value={form.falta_advertencia ? "sim" : "nao"} disabled={fechado}
              onChange={(e) => setForm({ ...form, falta_advertencia: e.target.value === "sim" })} style={inputStyle}>
              <option value="nao">Não</option>
              <option value="sim">Sim</option>
            </select>
          </label>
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
          {campo("Observação", "observacao")}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}>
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
              ? "O mês inteiro já está apurado. Lance o Google, confira e feche: o prêmio congela e vai para o histórico."
              : "O botão de fechar libera depois que a última noite do mês estiver apurada."}
        </div>
      </div>
    </>
  );
}

function configDoForm(form) {
  const nota = String(form.google_nota || "").replace(",", ".").trim();
  return {
    google_nota: nota === "" ? null : Number(nota),
    google_avaliacoes: form.google_avaliacoes === "" ? null : parseInt(form.google_avaliacoes, 10),
    google_sem_resposta: parseInt(form.google_sem_resposta, 10) || 0,
    falta_advertencia: !!form.falta_advertencia,
    fase: form.fase || null,
  };
}

// ---------------------------------------------------------------------------
// Aba "Histórico"
// ---------------------------------------------------------------------------
const CORES_KPI = { tempo: "#E3B341", cancelamentos: "#D9534F", google: "#3A7BD5", checklists: "#1BAF7A" };

function Historico({ dados, atual, mes, mesAtual }) {
  const meses = [...(dados.historico || []).map((h) => ({ mes: h.mes, c: h.fechamento, fechado: true }))];
  if (atual && mes === mesAtual && !meses.some((m) => m.mes === mes)) meses.unshift({ mes, c: atual, fechado: false });
  const maximo = VALOR_KPI * 1.2 * 4;

  if (meses.length === 0) {
    return <div style={{ ...cardStyle, fontSize: 13, color: "#8A8778" }}>Nenhum mês fechado ainda. O primeiro aparece aqui quando o Clécio fechar o mês.</div>;
  }

  return (
    <>
      <div style={sectionLabel}>Prêmio por mês</div>
      <div style={cardStyle}>
        <div style={{ ...cinza, marginBottom: 6, display: "flex", gap: 10, flexWrap: "wrap" }}>
          {Object.entries(CORES_KPI).map(([k, cor]) => (
            <span key={k} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: cor }} />
              {{ tempo: "Tempo", cancelamentos: "Cancelamentos", google: "Google", checklists: "Checklists" }[k]}
            </span>
          ))}
        </div>
        {meses.map((m) => (
          <div key={m.mes} style={{ display: "grid", gridTemplateColumns: "60px 1fr 96px", gap: 8, alignItems: "center", fontSize: 12.5, padding: "7px 0", borderTop: "1px solid #F0EBDD" }}>
            <b style={{ textTransform: "capitalize" }}>{nomeMesCurto(m.mes)}</b>
            <div style={{ display: "flex", height: 14, borderRadius: 4, overflow: "hidden", background: "#F0EBDD" }}>
              {(m.c?.kpis || []).map((k) => (
                <span key={k.chave} style={{ width: `${(k.pagou / maximo) * 100}%`, background: CORES_KPI[k.chave] }} />
              ))}
            </div>
            <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
              {m.fechado ? <b>{brl(m.c?.premio)}</b> : <span style={cinza}>em andamento</span>}
            </span>
          </div>
        ))}
        <div style={{ ...cinza, marginTop: 8 }}>Cada barra vai até {brl(maximo)}, o máximo. O prêmio é pago com o salário do mês seguinte.</div>
      </div>

      {meses.filter((m) => m.fechado).map((m) => (
        <div key={m.mes}>
          <div style={sectionLabel}>{nomeMes(m.mes)}</div>
          <div style={cardStyle}>
            <table style={tabela}>
              <thead><tr><th style={th}>KPI</th><th style={{ ...th, textAlign: "right" }}>Resultado</th><th style={th}>Faixa</th><th style={{ ...th, textAlign: "right" }}>Pagou</th></tr></thead>
              <tbody>
                {(m.c?.kpis || []).map((k) => (
                  <tr key={k.chave}>
                    <td style={td}>{k.rotulo}</td>
                    <td style={tdR}>{k.valorTxt}</td>
                    <td style={td}><Pilula faixa={k.faixa} texto={k.teto ? "mínimo (teto)" : null} /></td>
                    <td style={tdR}>{brl(k.pagou)}</td>
                  </tr>
                ))}
                {m.c?.descontoAplicado > 0 && (
                  <tr><td style={td} colSpan={3}>Descontos</td><td style={{ ...tdR, color: "#A32D2D" }}>−{brl(m.c.descontoAplicado)}</td></tr>
                )}
                {m.c?.falta && <tr><td style={td} colSpan={4}>Prêmio pela metade (falta ou advertência)</td></tr>}
                <tr>
                  <td style={td} colSpan={3}><b>Prêmio</b>{m.c?.pagaAntigo ? " · valeu o modelo antigo" : ""}</td>
                  <td style={tdR}><b>{brl(m.c?.premio)}</b></td>
                </tr>
                <tr>
                  <td style={td} colSpan={3}>Total pago no mês</td>
                  <td style={tdR}>{brl(m.c?.totalPago)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Aba "Como funciona"
// ---------------------------------------------------------------------------
function ComoFunciona() {
  const linhas = [
    ["Tempo ≤ 20 min", "< 70%", "70–79%", "80–89%", "≥ 90%"],
    ["Cancelamentos", "> 1,5%", "1,0–1,5%", "0,6–0,99%", "< 0,6%"],
    ["Google", "< 4,3", "4,3–4,59", "4,6–4,79", "≥ 4,8"],
    ["Checklists", "< 60%", "60–79%", "80–94%", "≥ 95%"],
  ];
  return (
    <>
      <div style={{ ...sectionLabel, marginTop: 0 }}>Faixas de cada KPI</div>
      <div style={{ ...cardStyle, overflowX: "auto" }}>
        <table style={tabela}>
          <thead>
            <tr>
              <th style={th}>KPI</th>
              {[0, 1, 2, 3].map((f) => <th key={f} style={th}><Pilula faixa={f} texto={`${FATORES[f] * 100}%`} /></th>)}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => <tr key={l[0]}>{l.map((x, i) => <td key={i} style={td}>{x}</td>)}</tr>)}
            <tr>
              <td style={{ ...td, color: "#8A8778" }}>vale</td>
              {FATORES.map((f) => <td key={f} style={td}>{brl(VALOR_KPI * f)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>

      <div style={sectionLabel}>Remuneração</div>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        Fixo de {brl(FIXO)}, que não muda, mais o prêmio de até {brl(VALOR_KPI * 1.2 * 4)}.
        Cada KPI vale 25% do prêmio ({brl(VALOR_KPI)} na meta) e é apurado separado: ir mal em um não zera os outros.
        Com os 4 na meta o prêmio é {brl(VALOR_KPI * 4)}, e o mês fecha em {brl(FIXO + VALOR_KPI * 4)}.
      </div>

      <div style={sectionLabel}>Como cada um é medido</div>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        <b>Tempo de lanche:</b> do pedido aceito até o "pronto" no KDS do CardápioWeb. Delivery conta até sair pronto da cozinha, não até a entrega. Pedido sem "pronto" conta como fora do tempo.<br />
        <b>Cancelamentos:</b> venda perdida dividida pelo faturamento do mês. "Teste" com valor, em horário de serviço, sem dizer quem nem por quê, conta como venda perdida.<br />
        <b>Google:</b> nota média das avaliações novas do mês, positivas e negativas. Com menos de {MIN_AVALIACOES} avaliações novas, paga no máximo 50%.<br />
        <b>Checklists:</b> abertura e fechamento de todos os setores, nas noites em que a casa abriu. Feito no horário vale 1, fora do horário vale meio.
      </div>

      <div style={sectionLabel}>Descontos e regras</div>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        • Avaliação de 1 ou 2★ no Google sem resposta em até 24 h: −{brl(DESCONTO_GOOGLE)} cada.<br />
        • Mesmo item não conforme 3 vezes ou mais no mês: −{brl(DESCONTO_NAO_CONFORME)} por item.<br />
        • Os descontos somam no máximo {brl(TETO_DESCONTOS)} por mês.<br />
        • Falta injustificada ou advertência formal no mês: o prêmio cai pela metade.<br />
        • O prêmio nunca fica negativo e nunca mexe no fixo.<br />
        • Mês fechado. A noite vai das 17h às 04h e conta pelo dia em que abriu.<br />
        • Pagamento junto com o salário do mês seguinte. Metas revistas a cada 3 meses.
      </div>

      <div style={sectionLabel}>Transição</div>
      <div style={{ ...cardStyle, fontSize: 13, lineHeight: 1.7 }}>
        • Meses 1 e 2: os KPIs são medidos e mostrados, e ela recebe o <b>maior</b> valor entre o modelo antigo ({brl(FIXO)} + 2% do faturamento) e o novo.<br />
        • Mês 3: modelo novo, com prêmio mínimo garantido de {brl(GARANTIA_MES3)}.<br />
        • Mês 4 em diante: modelo novo completo.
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
const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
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
const numMedio = { fontSize: 22, fontWeight: 800, fontVariantNumeric: "tabular-nums" };
const caixaBege = { marginTop: 10, padding: "8px 10px", background: "#F6F1E7", borderRadius: 8, fontSize: 12, lineHeight: 1.5 };
const grid2 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 };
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

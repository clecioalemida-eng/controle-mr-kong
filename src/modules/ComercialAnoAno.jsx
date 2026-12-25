// ===== ComercialAnoAno.jsx =====
// Comercial → Mês: "Mês a mês × ano passado" (migração 246).
//
// Gráfico de colunas: cada mês do ano lado a lado com o mesmo mês do ano
// anterior, em faturamento, pedidos ou ticket médio. Em cima de cada par, a
// % de diferença. Embaixo, os totais do período comparável e uma tabela
// mês a mês, onde dá para lançar à mão o total de um mês que o painel não
// tem (o histórico automático começa em 22/05/2026).
//
// Regras da comparação:
//   - DIA ABERTO NÃO ENTRA: o mês corrente vai até o último dia fechado
//     (mesma regra do resto do Comercial).
//   - Mês corrente compara com o MESMO PEDAÇO do mês do ano passado (1 a 23
//     com 1 a 23). Se o ano passado só tem o total do mês, faz a proporção
//     pelos dias e avisa.
//   - Mês que o histórico pegou pela metade (maio/2026, desde o dia 22)
//     aparece riscado, sem %, e fica fora dos totais.
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Loader2, AlertTriangle, Pencil, X, Check, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { ultimoDiaFechado } from "./ComercialLinhaTempo";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const COR_ATUAL = "#C4432B";
const COR_PASSADO = "#C9C2AE";
const MEDIDAS = [
  { chave: "fat", nome: "Faturamento" },
  { chave: "ped", nome: "Pedidos" },
  { chave: "tic", nome: "Ticket médio" },
];

function brl(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function milReais(v) {
  if (v === null || v === undefined) return "—";
  return v >= 1000 ? `R$ ${Math.round(v / 1000).toLocaleString("pt-BR")} mil` : brl(v);
}
function formatar(chave, v) {
  if (v === null || v === undefined || !isFinite(v)) return "—";
  if (chave === "fat") return milReais(v);
  if (chave === "ped") return Math.round(v).toLocaleString("pt-BR");
  return brl(v);
}
// Rótulo curto para ir dentro da coluna (texto de pé).
function rotuloColuna(chave, v) {
  if (v === null || v === undefined || !isFinite(v)) return "";
  if (chave === "fat") return v >= 1000 ? `R$ ${Math.round(v / 1000).toLocaleString("pt-BR")} mil` : brl(v);
  if (chave === "ped") return Math.round(v).toLocaleString("pt-BR");
  return brl(v);
}
// Texto de pé numa coluna: dentro dela quando cabe, logo acima quando não.
function ValorNaColuna({ x, largura, base, altura, texto, corDentro, corFora }) {
  if (!texto) return null;
  const tamanho = 11;
  const comprimento = texto.length * tamanho * 0.58 + 8;
  const cabe = altura >= comprimento;
  const cx = x + largura / 2;
  const y = cabe ? base - 6 : base - altura - 4;
  return (
    <text x={cx} y={y} transform={`rotate(-90 ${cx} ${y})`} textAnchor="start" dominantBaseline="central"
      fontSize={tamanho} fontWeight="700" fill={cabe ? corDentro : corFora} style={{ pointerEvents: "none" }}>
      {texto}
    </text>
  );
}

function diaBr(iso) {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}
function diasNoMes(ano, mes) { return new Date(ano, mes, 0).getDate(); }
function ymd(ano, mes, dia) {
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
function lerNumero(txt) {
  const s = String(txt || "").replace(/\s|R\$/g, "");
  if (!s) return null;
  const n = parseFloat(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return isFinite(n) ? n : null;
}
function variacao(a, b) {
  if (a === null || b === null || !b) return null;
  return a / b - 1;
}

export default function ComercialAnoAno() {
  const fechado = ultimoDiaFechado();                     // "AAAA-MM-DD"
  const [anoF, mesF, diaF] = fechado.split("-").map(Number);
  const [ano, setAno] = useState(anoF);
  const [linhas, setLinhas] = useState([]);
  const [pedacoPassado, setPedacoPassado] = useState(null); // { fat, ped, proporcional }
  const [carregando, setCarregando] = useState(true);
  const [falta246, setFalta246] = useState(false);
  const [erro, setErro] = useState("");
  const [medida, setMedida] = useState("fat");
  const [editando, setEditando] = useState(null); // { ano, mes, fat, ped }
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    const { data, error } = await supabase.rpc("vendas_mes_a_mes", { p_ano: ano });
    if (error) {
      if (/vendas_mes_a_mes|does not exist|Could not find|schema cache/i.test(error.message || "")) setFalta246(true);
      else setErro(error.message);
      setLinhas([]);
      setCarregando(false);
      return;
    }
    setFalta246(false);
    const ls = (data || []).map((r) => ({
      ano: r.ano, mes: r.mes,
      fat: r.faturamento === null ? null : Number(r.faturamento),
      ped: r.pedidos === null ? null : Number(r.pedidos),
      primeiro: r.primeiro_dia, ultimo: r.ultimo_dia, fonte: r.fonte,
    }));
    setLinhas(ls);

    // Mês aberto: o mesmo pedaço do mês do ano passado.
    if (ano === anoF) {
      const ini = ymd(ano - 1, mesF, 1);
      const fim = ymd(ano - 1, mesF, Math.min(diaF, diasNoMes(ano - 1, mesF)));
      const r = await supabase.rpc("vendas_intervalo", { p_inicio: ini, p_fim: fim });
      const row = Array.isArray(r.data) ? r.data[0] : r.data;
      if (!r.error && row && Number(row.dias) > 0) {
        setPedacoPassado({ fat: Number(row.faturamento), ped: Number(row.pedidos), proporcional: false });
      } else {
        const total = ls.find((l) => l.ano === ano - 1 && l.mes === mesF);
        if (total && total.fat !== null) {
          const frac = diaF / diasNoMes(ano - 1, mesF);
          setPedacoPassado({ fat: total.fat * frac, ped: total.ped === null ? null : total.ped * frac, proporcional: true });
        } else setPedacoPassado(null);
      }
    } else setPedacoPassado(null);
    setCarregando(false);
  }, [ano, anoF, mesF, diaF]);

  useEffect(() => { carregar(); }, [carregar]);

  // ---- monta os 12 pares --------------------------------------------------
  const pares = useMemo(() => {
    const achar = (a, m) => linhas.find((l) => l.ano === a && l.mes === m) || null;
    return MESES.map((nome, i) => {
      const m = i + 1;
      const at = achar(ano, m);
      const pa = achar(ano - 1, m);
      const futuro = ano > anoF || (ano === anoF && m > mesF);
      const aberto = ano === anoF && m === mesF;
      // mês pego pela metade: começa depois do dia 3 (não é segunda fechada)
      const meioAt = at && at.fat !== null && at.fonte === "diario" && at.primeiro && Number(at.primeiro.slice(8)) > 3 && !aberto;
      const meioPa = pa && pa.fat !== null && pa.fonte === "diario" && pa.primeiro && Number(pa.primeiro.slice(8)) > 3;
      let refPa = pa && pa.fat !== null ? { fat: pa.fat, ped: pa.ped } : null;
      if (aberto && refPa) refPa = pedacoPassado ? { fat: pedacoPassado.fat, ped: pedacoPassado.ped } : refPa;
      const valor = (o, k) => {
        if (!o) return null;
        if (k === "fat") return o.fat;
        if (k === "ped") return o.ped;
        return o.fat !== null && o.ped ? o.fat / o.ped : null;
      };
      return {
        m, nome, at, pa, futuro, aberto, meioAt, meioPa,
        vAt: (k) => (futuro || !at ? null : valor(at, k)),
        vPa: (k) => valor(pa && pa.fat !== null ? { fat: pa.fat, ped: pa.ped } : null, k),
        vRef: (k) => valor(refPa, k),   // o que compara com o deste ano
        comparavel: !futuro && at && at.fat !== null && refPa && !meioAt && !meioPa,
      };
    });
  }, [linhas, ano, anoF, mesF, pedacoPassado]);

  const totais = useMemo(() => {
    const usados = pares.filter((p) => p.comparavel);
    if (!usados.length) return null;
    const s = (f) => usados.reduce((t, p) => t + (f(p) || 0), 0);
    const fatAt = s((p) => p.vAt("fat")), fatPa = s((p) => p.vRef("fat"));
    const comPed = usados.filter((p) => p.vAt("ped") !== null && p.vRef("ped") !== null);
    const pedAt = comPed.reduce((t, p) => t + p.vAt("ped"), 0);
    const pedPa = comPed.reduce((t, p) => t + p.vRef("ped"), 0);
    const fatAtP = comPed.reduce((t, p) => t + p.vAt("fat"), 0);
    const fatPaP = comPed.reduce((t, p) => t + p.vRef("fat"), 0);
    return {
      de: usados[0].nome, ate: usados[usados.length - 1].nome,
      fatAt, fatPa, pedAt, pedPa,
      ticAt: pedAt ? fatAtP / pedAt : null, ticPa: pedPa ? fatPaP / pedPa : null,
      temPed: comPed.length > 0,
    };
  }, [pares]);

  // ---- gravar um mês à mão -----------------------------------------------
  async function gravar() {
    if (!editando) return;
    const fat = lerNumero(editando.fat);
    const ped = editando.ped === "" ? null : lerNumero(editando.ped);
    if (fat === null || fat < 0) { setErro("Digite o faturamento do mês."); return; }
    if (ped !== null && ped < 0) { setErro("Pedidos não pode ser negativo."); return; }
    setSalvando(true);
    const { error } = await supabase.from("vendas_mensais").upsert({
      mes: ymd(editando.ano, editando.mes, 1), faturamento: fat,
      pedidos: ped === null ? null : Math.round(ped), origem: "manual", atualizado_em: new Date().toISOString(),
    });
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    setEditando(null);
    carregar();
  }
  async function apagar(a, m) {
    if (!window.confirm(`Apagar o total lançado de ${MESES_LONGOS[m - 1]} de ${a}?`)) return;
    const { error } = await supabase.from("vendas_mensais").delete().eq("mes", ymd(a, m, 1));
    if (error) { setErro(error.message); return; }
    carregar();
  }

  // ---- gráfico ------------------------------------------------------------
  const W = 940, H = 300, base = 250, topo = 26, larg = W / 12;
  const bw = Math.min(26, larg * 0.32);
  const valores = pares.flatMap((p) => [p.vAt(medida), p.vPa(medida)]).filter((v) => v !== null && isFinite(v));
  const max = valores.length ? Math.max(...valores) * 1.15 : 1;
  const altura = (v) => (base - topo) * v / max;
  const faltamPassado = pares.filter((p) => !p.pa || p.pa.fat === null).length;

  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 800 }}>Mês a mês × ano passado</div>
          <div style={{ fontSize: 12.5, color: "#8A8778", marginTop: 2 }}>Cada mês de {ano} lado a lado com o mesmo mês de {ano - 1}</div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 12, fontSize: 12.5, color: "#6B6558" }}>
            <span><span style={{ ...quadrado, background: COR_PASSADO }} />{ano - 1}</span>
            <span><span style={{ ...quadrado, background: COR_ATUAL }} />{ano}</span>
          </div>
          <select value={ano} onChange={(e) => setAno(Number(e.target.value))} style={select}>
            {[anoF, anoF - 1].map((a) => <option key={a} value={a}>{a} × {a - 1}</option>)}
          </select>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        {MEDIDAS.map((m) => (
          <button key={m.chave} onClick={() => setMedida(m.chave)}
            style={{ ...chip, ...(medida === m.chave ? chipAtivo : {}) }}>{m.nome}</button>
        ))}
      </div>

      {falta246 && (
        <div style={aviso}><AlertTriangle size={16} /> Falta rodar a <b>&nbsp;migração 246&nbsp;</b> no Supabase para este gráfico aparecer.</div>
      )}
      {erro && <div style={aviso}><AlertTriangle size={16} /> {erro}</div>}

      {carregando ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#8A8778", padding: "20px 0" }}>
          <Loader2 size={16} /> Somando os meses…
        </div>
      ) : !falta246 && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Gráfico de colunas: ${MEDIDAS.find((m) => m.chave === medida).nome} de ${ano} e ${ano - 1}, mês a mês`}>
            <defs>
              <pattern id="riscoAnoAno" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={COR_ATUAL} opacity=".3" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={COR_ATUAL} strokeWidth="3" />
              </pattern>
              <pattern id="riscoAnoAnoP" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={COR_PASSADO} opacity=".4" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={COR_PASSADO} strokeWidth="3" />
              </pattern>
            </defs>
            {[0, 1, 2, 3, 4].map((g) => {
              const y = base - (base - topo) * g / 4;
              return <line key={g} x1="0" x2={W} y1={y} y2={y} stroke="#F1ECDF" />;
            })}
            {pares.map((p, i) => {
              const cx = larg * i + larg / 2;
              const va = p.vAt(medida), vp = p.vPa(medida);
              const hA = va !== null ? altura(va) : 0, hP = vp !== null ? altura(vp) : 0;
              const d = p.comparavel ? variacao(va, p.vRef(medida)) : null;
              const rotulo = p.aberto ? `até ${diaBr(fechado)}` : p.meioAt ? `desde ${diaBr(p.at.primeiro)}` : "";
              return (
                <g key={p.m}>
                  {vp !== null && (
                    <rect x={cx - bw - 2} y={base - hP} width={bw} height={hP} rx="3"
                      fill={p.meioPa ? "url(#riscoAnoAnoP)" : COR_PASSADO}>
                      <title>{`${p.nome}/${ano - 1}: ${formatar(medida, vp)}${p.pa?.fonte === "manual" ? " (lançado à mão)" : ""}`}</title>
                    </rect>
                  )}
                  {va !== null && (
                    <rect x={cx + 2} y={base - hA} width={bw} height={hA} rx="3"
                      fill={p.meioAt ? "url(#riscoAnoAno)" : COR_ATUAL} opacity={p.aberto ? 0.85 : 1}>
                      <title>{`${p.nome}/${ano}: ${formatar(medida, va)}${rotulo ? ` (${rotulo})` : ""}`}</title>
                    </rect>
                  )}
                  {vp !== null && (
                    <ValorNaColuna x={cx - bw - 2} largura={bw} base={base} altura={hP}
                      texto={rotuloColuna(medida, vp)} corDentro="#4A463C" corFora="#6B6558" />
                  )}
                  {va !== null && (
                    <ValorNaColuna x={cx + 2} largura={bw} base={base} altura={hA}
                      texto={rotuloColuna(medida, va)} corDentro="#FFFFFF" corFora={COR_ATUAL} />
                  )}
                  {d !== null && (
                    <text x={cx} y={base - Math.max(hA, hP) - 6} textAnchor="middle" fontSize="11.5" fontWeight="800"
                      fill={d >= 0 ? "#2F8F5B" : "#B23A26"}>{`${d >= 0 ? "+" : ""}${Math.round(d * 100)}%`}</text>
                  )}
                  <text x={cx} y={base + 18} textAnchor="middle" fontSize="12" fill="#6B6558" fontWeight="600">{p.nome}</text>
                  {rotulo && <text x={cx} y={base + 33} textAnchor="middle" fontSize="10" fill="#8A8778">{rotulo}</text>}
                </g>
              );
            })}
          </svg>

          {totais && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8, margin: "12px 0 4px" }}>
              <Cartao titulo={`Faturamento ${totais.de}–${totais.ate}`} valor={milReais(totais.fatAt)} d={variacao(totais.fatAt, totais.fatPa)} ano={ano - 1} />
              {totais.temPed && <Cartao titulo={`Pedidos ${totais.de}–${totais.ate}`} valor={Math.round(totais.pedAt).toLocaleString("pt-BR")} d={variacao(totais.pedAt, totais.pedPa)} ano={ano - 1} />}
              {totais.temPed && <Cartao titulo={`Ticket médio ${totais.de}–${totais.ate}`} valor={brl(totais.ticAt)} d={variacao(totais.ticAt, totais.ticPa)} ano={ano - 1} />}
            </div>
          )}
          {!totais && (
            <div style={{ ...aviso, background: "#F4F2EC", borderColor: "#E8E2D2", color: "#6B6558" }}>
              Ainda não dá para comparar: falta o total dos meses de {ano - 1}. Lance na tabela abaixo, no lápis de cada mês.
            </div>
          )}

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, marginTop: 10, minWidth: 520 }}>
              <thead>
                <tr>
                  <th style={{ ...th, textAlign: "left" }}>Mês</th>
                  <th style={th}>{ano - 1}</th>
                  <th style={th}>{ano}</th>
                  <th style={th}>Diferença</th>
                </tr>
              </thead>
              <tbody>
                {pares.map((p) => {
                  const d = p.comparavel ? variacao(p.vAt(medida), p.vRef(medida)) : null;
                  const editPa = editando && editando.ano === ano - 1 && editando.mes === p.m;
                  const editAt = editando && editando.ano === ano && editando.mes === p.m;
                  const celula = (o, anoCel, editAqui, podeLancar) => {
                    if (editAqui) {
                      return (
                        <span style={{ display: "inline-flex", gap: 4, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                          <input autoFocus value={editando.fat} placeholder="faturamento R$"
                            onChange={(e) => setEditando({ ...editando, fat: e.target.value })}
                            onKeyDown={(e) => { if (e.key === "Enter") gravar(); if (e.key === "Escape") setEditando(null); }}
                            style={{ ...input, width: 110 }} inputMode="decimal" />
                          <input value={editando.ped} placeholder="pedidos"
                            onChange={(e) => setEditando({ ...editando, ped: e.target.value })}
                            onKeyDown={(e) => { if (e.key === "Enter") gravar(); if (e.key === "Escape") setEditando(null); }}
                            style={{ ...input, width: 70 }} inputMode="numeric" />
                          <button onClick={gravar} disabled={salvando} style={btnIcone} title="Gravar"><Check size={14} /></button>
                          <button onClick={() => setEditando(null)} style={btnIcone} title="Cancelar"><X size={14} /></button>
                        </span>
                      );
                    }
                    const v = o && o.fat !== null ? (anoCel === ano ? p.vAt(medida) : p.vPa(medida)) : null;
                    return (
                      <span style={{ display: "inline-flex", gap: 2, alignItems: "center", justifyContent: "flex-end" }}>
                        {v === null ? <span style={{ color: "#B8B3A4" }}>—</span> : formatar(medida, v)}
                        {o?.fonte === "manual" && <span style={{ fontSize: 10.5, color: "#8A8778", marginLeft: 4 }}>à mão</span>}
                        {podeLancar && (
                          <button onClick={() => setEditando({ ano: anoCel, mes: p.m,
                              fat: o?.fonte === "manual" && o.fat !== null ? String(o.fat).replace(".", ",") : "",
                              ped: o?.fonte === "manual" && o.ped !== null ? String(o.ped) : "" })}
                            style={btnIcone} title={`Lançar o total de ${MESES_LONGOS[p.m - 1]}/${anoCel}`}><Pencil size={12} /></button>
                        )}
                        {o?.fonte === "manual" && (
                          <button onClick={() => apagar(anoCel, p.m)} style={btnIcone} title="Apagar o total lançado"><Trash2 size={12} /></button>
                        )}
                      </span>
                    );
                  };
                  // Lança à mão: mês sem dado diário (ou já lançado à mão), que já acabou.
                  const podeLancarPa = !p.pa || p.pa.fonte !== "diario" || p.meioPa;
                  const podeLancarAt = !p.futuro && !p.aberto && (!p.at || p.at.fonte !== "diario" || p.meioAt);
                  return (
                    <tr key={p.m}>
                      <td style={{ ...td, textAlign: "left" }}>
                        {p.nome}
                        {p.aberto && <span style={{ color: "#8A8778", fontSize: 11 }}> (até {diaBr(fechado)}{pedacoPassado?.proporcional ? ", ano passado proporcional" : ""})</span>}
                        {p.meioAt && <span style={{ color: "#8A8778", fontSize: 11 }}> (desde {diaBr(p.at.primeiro)})</span>}
                      </td>
                      <td style={td}>{celula(p.pa, ano - 1, editPa, podeLancarPa)}</td>
                      <td style={td}>{p.futuro ? <span style={{ color: "#B8B3A4" }}>—</span> : celula(p.at, ano, editAt, podeLancarAt)}</td>
                      <td style={td}>
                        {d === null ? <span style={{ color: "#B8B3A4" }}>—</span>
                          : <span style={{ fontWeight: 700, color: d >= 0 ? "#2F8F5B" : "#B23A26" }}>{`${d >= 0 ? "+" : ""}${Math.round(d * 100)}%`}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ fontSize: 12, color: "#8A8778", lineHeight: 1.6, marginTop: 8 }}>
            O mês corrente vai até o último dia fechado ({diaBr(fechado)}) e compara com o mesmo pedaço do mês em {ano - 1}
            {pedacoPassado?.proporcional ? " (proporcional pelos dias, porque o ano passado só tem o total do mês)" : ""}.
            Mês que o histórico pegou pela metade aparece riscado e fica fora dos totais.
            {faltamPassado > 0 && ` Faltam ${faltamPassado} ${faltamPassado === 1 ? "mês" : "meses"} de ${ano - 1}: o lápis na coluna de ${ano - 1} lança o total do mês (faturamento e, se tiver, pedidos).`}
          </div>
        </>
      )}
    </div>
  );
}

function Cartao({ titulo, valor, d, ano }) {
  return (
    <div style={{ border: "1px solid #E8E2D2", borderRadius: 10, padding: 10 }}>
      <div style={{ fontSize: 12, color: "#8A8778" }}>{titulo}</div>
      <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{valor}</div>
      {d !== null && (
        <div style={{ fontSize: 12, marginTop: 2, fontWeight: 700, color: d >= 0 ? "#2F8F5B" : "#B23A26" }}>
          {`${d >= 0 ? "+" : ""}${Math.round(d * 100)}% sobre ${ano}`}
        </div>
      )}
    </div>
  );
}

const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 16, marginBottom: 16 };
const quadrado = { display: "inline-block", width: 12, height: 12, borderRadius: 3, marginRight: 5, verticalAlign: -1 };
const chip = { display: "inline-flex", alignItems: "center", padding: "7px 12px", borderRadius: 999, border: "1px solid #E8E2D2",
               background: "#FFFFFF", color: "#8A8778", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const chipAtivo = { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const select = { padding: "6px 8px", border: "1px solid #E8E2D2", borderRadius: 8, fontFamily: "inherit", fontSize: 12.5,
                 background: "#FFFFFF", color: "#22231F" };
const input = { padding: "5px 7px", border: "1px solid #E8E2D2", borderRadius: 7, fontFamily: "inherit", fontSize: 12.5,
                background: "#FBF8F0", color: "#22231F", textAlign: "right" };
const th = { textAlign: "right", color: "#8A8778", fontSize: 11, fontWeight: 700, padding: "6px 8px", borderBottom: "1px solid #E8E2D2" };
const td = { textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #F1ECDF" };
const btnIcone = { border: "none", background: "transparent", color: "#8A8778", cursor: "pointer", padding: 2,
                   display: "inline-flex", alignItems: "center", marginLeft: 2 };
const aviso = { display: "flex", alignItems: "center", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
                color: "#7A6A1E", borderRadius: 10, padding: "11px 13px", fontSize: 12.5, margin: "8px 0" };

// ===== DREIndices.jsx =====
// Financeiro › DRE › Índices
//
// Quanto cada grupo de gasto come do faturamento, contra a meta do Mr. Kong.
// Os valores vêm da mesma função do Demonstrativo (dre_mensal), então a
// tela nunca discorda do DRE. As metas ficam em dre_config (migração 242),
// com chave "meta_<grupo>", e só o administrador muda.
//
// Base: receita bruta (o faturamento do CardápioWeb). É a base que o dono
// usa de cabeça ("mão de obra em 20% do faturamento").
//
// Dois cuidados que estão no cálculo:
//   - Taxa de serviço (2.5) é repasse do garçom: não entra em "Impostos e
//     taxas", senão o índice dobraria a gorjeta como custo.
//   - Conta a pagar sem classificação não entra em grupo nenhum. A tela
//     mostra quantas são e o valor, porque enquanto existirem o índice
//     daquele grupo aparece menor do que é.
import React, { useState, useEffect, useCallback } from "react";
import { Loader2, AlertTriangle, Check, Pencil } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// Grupos do índice: de quais contas do DRE cada um sai, a faixa de
// referência do setor (hamburgueria / fast food) e a meta padrão.
const GRUPOS = [
  { chave: "impostos",       nome: "Impostos e taxas",           desc: "Simples, cartão, comissão de iFood e Keeta, cancelamentos", contas: ["2.1", "2.2", "2.3", "2.4"], ref: [10, 14], padrao: 12 },
  { chave: "cmv",            nome: "Produtos (CMV)",             desc: "insumos consumidos, embalagens, perdas",                     contas: ["3"],                         ref: [28, 35], padrao: 32 },
  { chave: "pessoal",        nome: "Pessoas",                    desc: "salários, diárias, entregador · sem a gorjeta dos 10%",      contas: ["4"],                         ref: [20, 25], padrao: 20, semGorjeta: true },
  { chave: "ocupacao",       nome: "Ocupação",                   desc: "aluguel, IPTU, condomínio, seguro",                          contas: ["5"],                         ref: [6, 10],  padrao: 8 },
  { chave: "utilidades",     nome: "Energia, água e gás",        desc: "luz, água, gás, internet e telefone",                        contas: ["6"],                         ref: [4, 6],   padrao: 5 },
  { chave: "marketing",      nome: "Marketing",                  desc: "anúncios, material, brindes, agência",                       contas: ["7"],                         ref: [2, 5],   padrao: 3 },
  { chave: "manutencao",     nome: "Equipamentos e manutenção",  desc: "conserto de equipamento e prédio, utensílios",               contas: ["9"],                         ref: [1, 3],   padrao: 2 },
  { chave: "administrativo", nome: "Administrativo",             desc: "contador, sistemas, tarifas, alvarás, combustível",          contas: ["8"],                         ref: [2, 4],   padrao: 3 },
];
const ESCALA = 40;   // a barra vai de 0% a 40% do faturamento

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function mesPorExtenso(mes) { const [a, m] = mes.split("-").map(Number); return `${NOMES_MES[m - 1]} de ${a}`; }
function mesAtual() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function somaMes(mes, n) { const [a, m] = mes.split("-").map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function limitesDoMes(mes) { const [a, m] = mes.split("-").map(Number); const fim = new Date(a, m, 0).getDate(); return [`${mes}-01`, `${mes}-${String(fim).padStart(2, "0")}`]; }
function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
function pctTxt(v) { return v == null ? "—" : `${v.toFixed(1).replace(".", ",")}%`; }
const larg = (v) => `${Math.max(0, Math.min(100, (v / ESCALA) * 100))}%`;

// Gasto de cada grupo e a receita bruta, a partir das linhas do DRE.
//
// Pessoas sai SEM a gorjeta dos dois lados: a taxa de serviço (10%) entra na
// receita e volta pro funcionário como comissão na diária e no holerite. É
// dinheiro do cliente que passa pela casa, não custo de mão de obra. Por isso
// o índice de Pessoas = (pessoal − gorjeta) ÷ (faturamento − gorjeta), que é
// a conta que o dono faz de cabeça. A gorjeta vem de taxas_do_dia.
function indices(linhas, gorjeta = 0) {
  const porCodigo = Object.fromEntries((linhas || []).map((l) => [l.codigo, Number(l.valor) || 0]));
  const bruta = porCodigo["1"] || 0;
  const grupos = GRUPOS.map((g) => {
    let gasto = Math.abs(g.contas.reduce((t, c) => t + (porCodigo[c] || 0), 0));
    let base = bruta;
    if (g.semGorjeta && gasto > 0) { gasto = Math.max(0, gasto - gorjeta); base = bruta - gorjeta; }
    return { ...g, gasto, gorjeta: g.semGorjeta ? gorjeta : 0, pct: base > 0 ? (gasto / base) * 100 : null };
  });
  const ebitda = porCodigo.EBITDA;
  return { bruta, grupos, lucroPct: bruta > 0 && ebitda != null ? (ebitda / bruta) * 100 : null, ebitda };
}

export default function DREIndices({ admin, irPara }) {
  const [mes, setMes] = useState(() => somaMes(mesAtual(), -1));
  const [dados, setDados] = useState(null);
  const [metas, setMetas] = useState({});
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const opcoesMes = Array.from({ length: 12 }, (_, i) => somaMes(mesAtual(), -i));

  const carregar = useCallback(async () => {
    setCarregando(true); setErro("");
    const [ini, fim] = limitesDoMes(mes);
    const [iniAnt, fimAnt] = limitesDoMes(somaMes(mes, -1));
    const [atual, anterior, cfg, soltas, gorj, gorjAnt] = await Promise.all([
      supabase.rpc("dre_mensal", { p_mes: mes }),
      supabase.rpc("dre_mensal", { p_mes: somaMes(mes, -1) }),
      supabase.from("dre_config").select("chave, valor").like("chave", "meta_%"),
      supabase.from("contas_pagar").select("valor_total, competencia, data_vencimento, data_compra").is("plano_conta", null),
      supabase.from("taxas_do_dia").select("taxa_servico").gte("dia", ini).lte("dia", fim),
      supabase.from("taxas_do_dia").select("taxa_servico").gte("dia", iniAnt).lte("dia", fimAnt),
    ]);
    const soma = (r) => (r.data || []).reduce((t, x) => t + (Number(x.taxa_servico) || 0), 0);
    if (atual.error) { setErro(atual.error.message); setCarregando(false); return; }
    setMetas(Object.fromEntries((cfg.data || []).map((c) => [c.chave.replace(/^meta_/, ""), Number(c.valor)])));
    // Contas sem classificação que caem neste mês (pela competência; sem ela, pelo vencimento).
    const doMes = (soltas.data || []).filter((c) => {
      const d = String(c.competencia || c.data_vencimento || c.data_compra || "").slice(0, 10);
      return d >= ini && d <= fim;
    });
    setDados({
      atual: indices(atual.data, soma(gorj)),
      anterior: anterior.error ? null : indices(anterior.data, soma(gorjAnt)),
      soltas: { n: doMes.length, valor: doMes.reduce((t, c) => t + (Number(c.valor_total) || 0), 0) },
    });
    setCarregando(false);
  }, [mes]);
  useEffect(() => { carregar(); }, [carregar]);

  const metaDe = (g) => (metas[g.chave] != null && !Number.isNaN(metas[g.chave]) ? metas[g.chave] : g.padrao);

  const salvarMetas = async () => {
    const agora = new Date().toISOString();
    const linhas = GRUPOS.map((g) => ({
      chave: `meta_${g.chave}`,
      valor: Number(String(rascunho[g.chave] ?? metaDe(g)).replace(",", ".")) || 0,
      descricao: `Meta de ${g.nome.toLowerCase()} em % do faturamento (aba Índices)`,
      atualizado_em: agora,
    }));
    const { error } = await supabase.from("dre_config").upsert(linhas, { onConflict: "chave" });
    if (error) { setErro(error.message); return; }
    setEditando(false);
    carregar();
  };

  if (carregando && !dados) return <div style={{ fontSize: 13, color: "#8A8778", display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={15} /> Calculando os índices…</div>;

  const a = dados?.atual;
  const ant = dados?.anterior;
  const somaMetas = GRUPOS.reduce((t, g) => t + metaDe(g), 0);
  const pessoal = a?.grupos.find((g) => g.chave === "pessoal");
  const cmv = a?.grupos.find((g) => g.chave === "cmv");
  const acima = a ? a.grupos.filter((g) => g.pct != null && g.gasto > 0 && g.pct > metaDe(g)) : [];

  return (
    <div>
      {erro && <div style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>}

      {/* Mês e resumo */}
      <div style={{ ...card, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Índices de {mesPorExtenso(mes)}</div>
            <div style={pequeno}>Cada gasto em % do faturamento bruto, contra a meta. Os números vêm do Demonstrativo.</div>
          </div>
          <select value={mes} onChange={(e) => setMes(e.target.value)} style={inp}>
            {opcoesMes.map((m) => <option key={m} value={m}>{mesPorExtenso(m)}</option>)}
          </select>
        </div>
        {a && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(9.5em, 1fr))", gap: 8, marginTop: 12 }}>
            <Numero rotulo="faturamento bruto" valor={brl(a.bruta)} />
            <Numero rotulo={`pessoas · meta ${metaDe(pessoal)}%`} valor={pctTxt(pessoal.pct)} cor={pessoal.pct > metaDe(pessoal) ? COR.ruim : COR.bom} />
            <Numero rotulo={`produtos · meta ${metaDe(cmv)}%`} valor={pctTxt(cmv.pct)} cor={cmv.gasto === 0 ? COR.vazio : cmv.pct > metaDe(cmv) ? COR.ruim : COR.bom} />
            <Numero rotulo="resultado operacional" valor={pctTxt(a.lucroPct)} cor={a.lucroPct == null ? COR.vazio : a.lucroPct >= 100 - somaMetas ? COR.bom : COR.ruim} sub={a.ebitda != null ? brl(a.ebitda) : ""} />
          </div>
        )}
      </div>

      {/* Contas soltas: o índice mente enquanto elas existirem */}
      {dados?.soltas.n > 0 && (
        <div style={{ ...card, borderColor: "#E8A33D", background: "#FFF8E6", marginBottom: 12, fontSize: 13, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
          <span><b>{dados.soltas.n} conta(s) sem classificação neste mês, somando {brl(dados.soltas.valor)}.</b> Enquanto não entram num grupo, os índices aparecem menores do que são.</span>
          {irPara && <button onClick={() => irPara("classificar")} style={btnPrimario}>Classificar agora</button>}
        </div>
      )}

      {/* Barras */}
      {a && (
        <div style={{ ...card, overflowX: "auto" }}>
          <div style={{ minWidth: 560 }}>
          <div style={{ display: "grid", gridTemplateColumns: GRID, gap: 10, fontSize: 10.5, color: "#8A8778", marginBottom: 2 }}>
            <div />
            <div style={{ position: "relative", height: 14 }}>
              {[0, 10, 20, 30, 40].map((v) => <span key={v} style={{ position: "absolute", left: larg(v), transform: "translateX(-50%)" }}>{v}%</span>)}
            </div>
            <div style={{ textAlign: "right" }}>este mês</div>
            <div style={{ textAlign: "right" }}>mês anterior</div>
          </div>
          {a.grupos.map((g) => {
            const meta = metaDe(g);
            const vazio = g.gasto === 0;
            const ruim = !vazio && g.pct > meta;
            const cor = vazio ? COR.vazio : ruim ? COR.ruim : COR.bom;
            const prev = ant?.grupos.find((x) => x.chave === g.chave);
            return (
              <div key={g.chave} style={{ display: "grid", gridTemplateColumns: GRID, gap: 10, alignItems: "center", padding: "8px 0", borderTop: "1px solid #F0EBDD" }}>
                <div style={{ lineHeight: 1.25 }}>
                  <b style={{ fontSize: 13 }}>{g.nome}</b>
                  <div style={pequeno}>{g.desc}</div>
                </div>
                <div style={{ position: "relative", height: 22, background: "#F6F3EC", borderRadius: 5 }} title={`Referência ${g.ref[0]}% a ${g.ref[1]}% · meta ${meta}%`}>
                  <i style={{ position: "absolute", top: 0, bottom: 0, left: larg(g.ref[0]), width: larg(g.ref[1] - g.ref[0]), background: "#E3EFE6" }} />
                  <i style={{ position: "absolute", top: 5, height: 12, left: 0, width: vazio ? "0.6%" : larg(g.pct), background: cor, borderRadius: 3 }} />
                  <i style={{ position: "absolute", top: -3, bottom: -3, width: 2, left: larg(meta), background: "#22231F" }} />
                </div>
                <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                  <b style={{ color: cor }}>{vazio ? "—" : pctTxt(g.pct)}</b>
                  <div style={pequeno}>{vazio ? "sem lançamento" : brl(g.gasto)}</div>
                  {!vazio && g.gorjeta > 0 && <div style={pequeno}>fora {brl(g.gorjeta)} de gorjeta</div>}
                </div>
                <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: "#5F5E5A", fontSize: 12.5 }}>
                  {prev && prev.gasto > 0 ? pctTxt(prev.pct) : "—"}
                  <div style={pequeno}>{ruim ? `+${(g.pct - meta).toFixed(1).replace(".", ",")} pts da meta` : vazio ? "" : "dentro da meta"}</div>
                </div>
              </div>
            );
          })}
          <div style={{ ...pequeno, marginTop: 10, display: "flex", gap: 14, flexWrap: "wrap" }}>
            <span><i style={{ ...leg, background: "#E3EFE6" }} />faixa do setor</span>
            <span><i style={{ ...leg, background: "#22231F", width: 3 }} />meta do Mr. Kong</span>
            <span><i style={{ ...leg, background: COR.bom }} />dentro da meta</span>
            <span><i style={{ ...leg, background: COR.ruim }} />acima da meta</span>
            <span><i style={{ ...leg, background: COR.vazio }} />sem lançamento</span>
          </div>
          {acima.length > 0 && (
            <div style={{ fontSize: 12.5, marginTop: 10 }}>
              <b>Acima da meta:</b> {acima.map((g) => `${g.nome.toLowerCase()} (${brl(g.gasto - (a.bruta * metaDe(g)) / 100)} a mais no mês)`).join(" · ")}.
            </div>
          )}
          <div style={{ ...pequeno, marginTop: 6 }}>Pessoas é calculado sem a gorjeta dos 10% na folha e no faturamento: é dinheiro do cliente que passa pela casa e volta pra equipe. Compra de insumo não é gasto do mês: o custo dos produtos entra pelo consumo, pela ficha técnica.</div>
          </div>
        </div>
      )}

      {/* Metas */}
      <div style={{ ...card, marginTop: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <b style={{ fontSize: 14 }}>Metas</b>
          {admin && !editando && <button onClick={() => { setRascunho(Object.fromEntries(GRUPOS.map((g) => [g.chave, metaDe(g)]))); setEditando(true); }} style={btn}><Pencil size={13} /> Mudar metas</button>}
          {admin && editando && (
            <span style={{ display: "flex", gap: 6 }}>
              <button onClick={() => setEditando(false)} style={btn}>Cancelar</button>
              <button onClick={salvarMetas} style={btnPrimario}><Check size={13} /> Salvar metas</button>
            </span>
          )}
        </div>
        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 520, fontSize: 12.5 }}>
            <thead>
              <tr style={{ color: "#8A8778", textAlign: "left" }}><th style={th}>Grupo</th><th style={th}>Referência do setor</th><th style={th}>Meta Mr. Kong</th></tr>
            </thead>
            <tbody>
              {GRUPOS.map((g) => (
                <tr key={g.chave} style={{ borderTop: "1px solid #F0EBDD" }}>
                  <td style={td}><b>{g.nome}</b></td>
                  <td style={{ ...td, fontVariantNumeric: "tabular-nums" }}>{g.ref[0]}% a {g.ref[1]}%</td>
                  <td style={{ ...td, fontVariantNumeric: "tabular-nums" }}>
                    {editando
                      ? <><input value={rascunho[g.chave] ?? ""} onChange={(e) => setRascunho((r) => ({ ...r, [g.chave]: e.target.value }))} style={{ ...inp, width: 64 }} inputMode="decimal" /> %</>
                      : `${metaDe(g)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ ...pequeno, marginTop: 8 }}>
          Somando as metas: {somaMetas.toFixed(0)}% do faturamento. Sobram uns {Math.max(0, 100 - somaMetas).toFixed(0)}% de resultado operacional. As referências são de mercado para hamburgueria e fast food, não regra.
        </div>
      </div>
    </div>
  );
}

function Numero({ rotulo, valor, cor, sub }) {
  return (
    <div style={{ border: "1px solid #E8E2D2", borderRadius: 10, padding: "8px 10px" }}>
      <div style={{ fontSize: 20, fontWeight: 800, color: cor || "#22231F", fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>{valor}</div>
      <div style={pequeno}>{rotulo}{sub ? ` · ${sub}` : ""}</div>
    </div>
  );
}

const GRID = "minmax(140px, 190px) minmax(0, 1fr) 96px 96px";
const COR = { bom: "#1F6B42", ruim: "#A32D2D", vazio: "#C9C2B6" };
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 12 };
const pequeno = { fontSize: 11, color: "#8A8778" };
const inp = { padding: "6px 8px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 12.5, background: "#FFFFFF", color: "#22231F" };
const btn = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "7px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 5, alignItems: "center" };
const btnPrimario = { ...btn, background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const avisoErro = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 12 };
const leg = { display: "inline-block", width: 18, height: 10, borderRadius: 3, marginRight: 5, verticalAlign: "middle" };
const th = { padding: "5px 6px", fontWeight: 700, fontSize: 10.5, textTransform: "uppercase" };
const td = { padding: "6px 6px" };

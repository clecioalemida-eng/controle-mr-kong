// ===== HistoricoPedidos.jsx =====
// ---------------------------------------------------------------------------
// Histórico de pedidos — Supply Chain (30/11/2026)
//
// Regra do Clécio: a nota fica em "Notas" só enquanto espera conferência.
// Confirmou (pelo painel ou pelo robô do Telegram), ela sai de lá e mora
// aqui, junto com o que aconteceu com o pagamento dela.
//
// Cada linha é uma compra confirmada, com:
//   - forma de pagamento e vencimento (ou dia em que foi paga)
//   - situação: Pago · A pagar · Parcial · Atrasado
//   - 📱 quando veio do Telegram, 📎 quando tem comprovante
// Clicar abre os itens, as parcelas e os links da nota e do comprovante.
//
// Só lê. Pagar e desfazer continuam em Contas a pagar e em Notas → Histórico.
// ---------------------------------------------------------------------------
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, ChevronDown, ChevronRight, FileText, Paperclip, Search } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const FORMAS = {
  pix: "Pix", debito: "Débito", credito: "Crédito", boleto: "A prazo", dinheiro: "Dinheiro",
};
const SITUACOES = [
  { valor: "", label: "Todas" },
  { valor: "pago", label: "Pago" },
  { valor: "apagar", label: "A pagar" },
  { valor: "parcial", label: "Parcial" },
  { valor: "atrasado", label: "Atrasado" },
];
const COR_SITUACAO = {
  pago: { background: "#E3F1E8", color: "#0F6E56" },
  apagar: { background: "#FBF3D9", color: "#7A6A1E" },
  parcial: { background: "#FBF3D9", color: "#7A6A1E" },
  atrasado: { background: "#FBE9E9", color: "#A32D2D" },
  semconta: { background: "#F1EFE8", color: "#5F5E5A" },
};
const ROTULO_SITUACAO = { pago: "Pago", apagar: "A pagar", parcial: "Parcial", atrasado: "Atrasado", semconta: "Sem conta" };

function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function ymdLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dataCurta(iso) {
  if (!iso) return "—";
  const [a, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}${a !== String(new Date().getFullYear()) ? "/" + a.slice(2) : ""}`;
}
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
function rotuloMes(ym) { const [a, m] = ym.split("-").map(Number); return `${MESES[m - 1]} / ${a}`; }
function ultimosMeses(n = 12) {
  const lista = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < n; i++) {
    lista.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() - 1);
  }
  return lista;
}
function proximoMes(ym) {
  const [a, m] = ym.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

// Junta as contas de uma compra numa situação e num texto de pagamento.
function resumirPagamento(contas, hoje) {
  if (!contas.length) return { situacao: "semconta", texto: "—", pago: 0, total: 0 };
  const total = round2(contas.reduce((a, c) => a + Number(c.valor_total || 0), 0));
  const pago = round2(contas.reduce((a, c) => a + (c.status === "pago" ? Number(c.valor_total || 0) : Number(c.valor_pago || 0)), 0));
  const abertas = contas.filter((c) => c.status !== "pago");
  let situacao;
  if (!abertas.length) situacao = "pago";
  else if (abertas.some((c) => c.data_vencimento && c.data_vencimento < hoje)) situacao = "atrasado";
  else if (pago > 0) situacao = "parcial";
  else situacao = "apagar";

  const forma = FORMAS[contas[0].forma_pagamento] || contas[0].forma_pagamento || "—";
  const parcelas = Math.max(...contas.map((c) => Number(c.parcelas_total) || 1));
  let texto;
  if (situacao === "pago") {
    const ultima = contas.map((c) => c.data_vencimento).filter(Boolean).sort().pop();
    texto = `${forma}${parcelas > 1 ? ` ${parcelas}x` : ""} · ${dataCurta(ultima)}`;
  } else {
    const proxima = abertas.map((c) => c.data_vencimento).filter(Boolean).sort()[0];
    const pagas = parcelas > 1 ? new Set(contas.filter((c) => c.status === "pago").map((c) => c.parcela)).size : 0;
    texto = `${forma}${parcelas > 1 ? ` ${parcelas}x${pagas ? ` · ${pagas}/${parcelas} paga` : ""}` : ""} · vence ${dataCurta(proxima)}`;
  }
  return { situacao, texto, pago, total };
}

export default function HistoricoPedidos() {
  const meses = useMemo(() => ultimosMeses(12), []);
  const [mes, setMes] = useState(meses[0]);
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState("");
  const [pedidos, setPedidos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    const ini = `${mes}-01`;
    const fim = `${proximoMes(mes)}-01`;
    const { data: docs, error } = await supabase.from("documentos_compra")
      .select("id, fornecedor, data_documento, valor_total, arquivo_path, origem, telegram_autor, confirmado_em, criado_em")
      .eq("status", "confirmado")
      .gte("data_documento", ini).lt("data_documento", fim)
      .order("data_documento", { ascending: false })
      .limit(500);
    if (error) { setErro(error.message); setCarregando(false); return; }
    const ids = (docs || []).map((d) => d.id);
    let contas = [];
    if (ids.length) {
      const { data: cs, error: e2 } = await supabase.from("contas_pagar")
        .select("id, documento_compra_id, valor_total, valor_pago, status, forma_pagamento, data_vencimento, parcela, parcelas_total, comprovante_path, centro_custo")
        .in("documento_compra_id", ids);
      if (e2) setErro(e2.message);
      contas = cs || [];
    }
    const hoje = ymdLocal(new Date());
    setPedidos((docs || []).map((d) => {
      const minhas = contas.filter((c) => c.documento_compra_id === d.id)
        .sort((a, b) => (a.parcela || 1) - (b.parcela || 1) || String(a.data_vencimento).localeCompare(String(b.data_vencimento)));
      return { ...d, contas: minhas, ...resumirPagamento(minhas, hoje),
               temComprovante: minhas.some((c) => c.comprovante_path) };
    }));
    setCarregando(false);
  }, [mes]);
  useEffect(() => { carregar(); }, [carregar]);

  const visiveis = pedidos.filter((p) =>
    (!busca || (p.fornecedor || "").toLowerCase().includes(busca.toLowerCase())) &&
    (!situacao || p.situacao === situacao));
  const totais = visiveis.reduce((a, p) => ({
    comprado: a.comprado + Number(p.valor_total || 0),
    pago: a.pago + p.pago,
    aPagar: a.aPagar + Math.max(0, p.total - p.pago),
  }), { comprado: 0, pago: 0, aPagar: 0 });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <select value={mes} onChange={(e) => setMes(e.target.value)} style={inputStyle}>
          {meses.map((m) => <option key={m} value={m}>{rotuloMes(m)}</option>)}
        </select>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)} style={inputStyle}>
          {SITUACOES.map((s) => <option key={s.valor} value={s.valor}>Situação: {s.label}</option>)}
        </select>
        <div style={{ ...inputStyle, display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 180 }}>
          <Search size={14} color="#8A8778" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar fornecedor"
            style={{ border: "none", outline: "none", background: "none", fontSize: 13, flex: 1 }} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginBottom: 14 }}>
        <Metrica rotulo="Comprado" valor={totais.comprado} />
        <Metrica rotulo="Pago" valor={totais.pago} cor="#0F6E56" />
        <Metrica rotulo="A pagar" valor={totais.aPagar} cor={totais.aPagar > 0 ? "#7A6A1E" : undefined} />
      </div>

      {erro && <div style={{ ...cardStyle, color: "#A32D2D", fontSize: 13, marginBottom: 10 }}>{erro}</div>}

      {carregando ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#8A8778" }}>
          <Loader2 size={14} className="spin" /> Carregando…
        </div>
      ) : visiveis.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: "center", fontSize: 13, color: "#8A8778" }}>
          Nenhum pedido confirmado em {rotuloMes(mes)}{situacao || busca ? " com esse filtro" : ""}.
          Notas que ainda esperam conferência ficam na aba Notas.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {visiveis.map((p) => (
            <Pedido key={p.id} p={p} aberto={aberto === p.id} onAbrir={() => setAberto(aberto === p.id ? null : p.id)} />
          ))}
        </div>
      )}
      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10 }}>
        📱 lançado pelo Telegram · 📎 tem comprovante · o mês é o da data da nota
      </div>
    </div>
  );
}

function Metrica({ rotulo, valor, cor }) {
  return (
    <div style={{ background: "#F6F1E7", borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontSize: 11, color: "#8A8778", fontWeight: 700 }}>{rotulo}</div>
      <div style={{ fontSize: 17, fontWeight: 800, color: cor || "#22231F", fontVariantNumeric: "tabular-nums" }}>{brl(valor)}</div>
    </div>
  );
}

function Pedido({ p, aberto, onAbrir }) {
  const [itens, setItens] = useState(null);
  useEffect(() => {
    if (!aberto || itens) return;
    (async () => {
      const { data } = await supabase.from("itens_documento_compra")
        .select("id, nome_lido, quantidade, unidade, preco_unitario, insumo_id, despesa_centro, insumos(nome)")
        .eq("documento_id", p.id).order("criado_em");
      setItens(data || []);
    })();
  }, [aberto, itens, p.id]);

  const abrirArquivo = async (caminho) => {
    if (!caminho) return;
    const { data } = await supabase.storage.from("notas-fiscais").createSignedUrl(caminho, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
  };

  return (
    <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
      <button onClick={onAbrir} style={{ display: "grid", gridTemplateColumns: "18px 58px minmax(0,1fr) auto", gap: 10, alignItems: "center",
        width: "100%", padding: "11px 14px", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
        {aberto ? <ChevronDown size={15} color="#8A8778" /> : <ChevronRight size={15} color="#8A8778" />}
        <span style={{ fontSize: 12.5, color: "#8A8778", fontVariantNumeric: "tabular-nums" }}>{dataCurta(p.data_documento)}</span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {p.fornecedor || "Fornecedor não identificado"}{p.origem === "telegram" ? " 📱" : ""}{p.temComprovante ? " 📎" : ""}
          </span>
          <span style={{ display: "block", fontSize: 11.5, color: "#8A8778", marginTop: 2 }}>{p.texto}</span>
        </span>
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{brl(p.valor_total)}</span>
          <span style={{ ...pill, ...COR_SITUACAO[p.situacao] }}>{ROTULO_SITUACAO[p.situacao]}</span>
        </span>
      </button>

      {aberto && (
        <div style={{ borderTop: "1px solid #F0EBDD", padding: "10px 14px 12px", background: "#FCFAF5" }}>
          <div style={sectionLabel}>Itens</div>
          {!itens ? (
            <div style={{ fontSize: 12, color: "#8A8778" }}>Carregando…</div>
          ) : itens.map((it) => (
            <div key={it.id} style={linhaDetalhe}>
              <span style={{ minWidth: 0 }}>
                {it.nome_lido}
                <span style={{ color: "#8A8778" }}>
                  {it.insumos?.nome ? ` → ${it.insumos.nome}` : it.despesa_centro ? ` → não é insumo (${it.despesa_centro})` : ""}
                </span>
              </span>
              <span style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                {Number(it.quantidade).toLocaleString("pt-BR")} {it.unidade} × {brl(it.preco_unitario)} = <b>{brl(it.quantidade * it.preco_unitario)}</b>
              </span>
            </div>
          ))}

          <div style={{ ...sectionLabel, marginTop: 12 }}>Pagamento</div>
          {p.contas.length === 0 ? (
            <div style={{ fontSize: 12, color: "#8A8778" }}>Nenhuma conta a pagar ligada a esta nota.</div>
          ) : p.contas.map((c) => (
            <div key={c.id} style={linhaDetalhe}>
              <span>
                {c.parcelas_total ? `Parcela ${c.parcela}/${c.parcelas_total} · ` : ""}
                {FORMAS[c.forma_pagamento] || c.forma_pagamento}
                {c.centro_custo && c.centro_custo !== "insumos" ? ` · ${c.centro_custo}` : ""}
                {" · "}{c.status === "pago" ? `pago em ${dataCurta(c.data_vencimento)}` : `vence ${dataCurta(c.data_vencimento)}`}
                {c.status === "parcial" ? ` · pago ${brl(c.valor_pago)}` : ""}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {c.comprovante_path && (
                  <button onClick={() => abrirArquivo(c.comprovante_path)} style={linkBtn}>
                    <Paperclip size={12} style={{ verticalAlign: -2 }} /> comprovante
                  </button>
                )}
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{brl(c.valor_total)}</b>
              </span>
            </div>
          ))}

          <div style={{ display: "flex", gap: 14, marginTop: 10, fontSize: 12, color: "#8A8778", flexWrap: "wrap" }}>
            {p.arquivo_path && (
              <button onClick={() => abrirArquivo(p.arquivo_path)} style={linkBtn}>
                <FileText size={12} style={{ verticalAlign: -2 }} /> ver nota original
              </button>
            )}
            {p.telegram_autor && <span>lançado no Telegram por {p.telegram_autor}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const inputStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 8, padding: "8px 10px", fontSize: 13, color: "#22231F" };
const sectionLabel = { fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", marginBottom: 6 };
const pill = { fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 999 };
const linkBtn = { background: "none", border: "none", color: "#8A6A0F", fontSize: 12, fontWeight: 600, cursor: "pointer", padding: 0 };
const linhaDetalhe = { display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "5px 0", borderTop: "1px solid #F0EBDD", flexWrap: "wrap" };

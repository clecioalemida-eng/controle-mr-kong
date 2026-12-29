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
// Editar e excluir (18/12/2026, migração 248): o administrador corrige o
// pedido aqui mesmo — itens, fornecedor, data e pagamento. O banco refaz
// estoque, itens e conta a pagar numa transação só (editar_pedido_compra);
// a data da entrada no estoque fica a do original.
// Excluir (excluir_pedido_compra) é para pedido lançado duas vezes: o
// cartão avisa quando há outro do mesmo fornecedor, mesma data e valor.
// Pago / não pago (18/12/2026, migração 251): um clique no pedido aberto
// muda todas as contas dele (marcar_pedido_pago), e a edição aceita
// "a pagar" ou "já paguei" em qualquer forma de pagamento.
// Mês da despesa (29/12/2026, migração 300): a edição mostra o mês em que o
// pedido entra no DRE, e ele acompanha a data da compra quando ela muda. O
// editor também é usado em Contas a pagar (NotaDaConta.jsx).
// ---------------------------------------------------------------------------
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, ChevronDown, ChevronRight, FileText, Paperclip, Search, Pencil, Trash2, Plus } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { buscarCentrosDespesa } from "../lib/centrosCusto";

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

// "7,50" e "1.125,00" viram número
function num(v) {
  let s = String(v ?? "").trim().replace(/[^\d,.-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
function fmtNum(n, casas = 2) { return (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: casas }); }
const normForn = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const FORMAS_EDITAR = [
  { valor: "pix", label: "Pix" }, { valor: "debito", label: "Débito" }, { valor: "credito", label: "Cartão de crédito" },
  { valor: "boleto", label: "A prazo / boleto" }, { valor: "dinheiro", label: "Dinheiro" },
];

export function useIsAdmin() {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data?.user) return;
      const { data: perfil } = await supabase.from("perfis").select("is_admin").eq("id", data.user.id).maybeSingle();
      setIsAdmin(!!perfil?.is_admin);
    })();
  }, []);
  return isAdmin;
}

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
  const isAdmin = useIsAdmin();
  // listas da edição: carregam só quando o administrador abre a tela
  const [listas, setListas] = useState(null);
  useEffect(() => {
    if (!isAdmin || listas) return;
    (async () => {
      const [{ data: ins }, { data: forns }, centros] = await Promise.all([
        supabase.from("insumos").select("id, nome, unidade").order("nome"),
        supabase.from("fornecedores").select("id, nome").order("nome"),
        buscarCentrosDespesa(),
      ]);
      setListas({ insumos: ins || [], fornecedores: forns || [], centros: centros || [] });
    })();
  }, [isAdmin, listas]);

  // emSilencio: depois de uma mudança, atualiza sem tirar a lista da tela,
  // para a página não voltar para o topo.
  const carregar = useCallback(async (emSilencio = false) => {
    if (!emSilencio) setCarregando(true);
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
        .select("id, documento_compra_id, valor_total, valor_pago, status, forma_pagamento, data_vencimento, parcela, parcelas_total, comprovante_path, centro_custo, competencia")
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

  // Pedido repetido: mesmo fornecedor, mesma data, mesmo valor
  const repetidoDe = useMemo(() => {
    const mapa = {};
    pedidos.forEach((p) => {
      const outro = pedidos.find((q) => q.id !== p.id && q.data_documento === p.data_documento
        && normForn(q.fornecedor) === normForn(p.fornecedor)
        && Math.abs(Number(q.valor_total || 0) - Number(p.valor_total || 0)) < 0.01);
      if (outro) mapa[p.id] = outro;
    });
    return mapa;
  }, [pedidos]);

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
            <Pedido key={p.id} p={p} aberto={aberto === p.id} onAbrir={() => setAberto(aberto === p.id ? null : p.id)}
              isAdmin={isAdmin} listas={listas} repetido={repetidoDe[p.id]}
              aoMudar={() => carregar(true)} />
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

function Pedido({ p, aberto, onAbrir, isAdmin, listas, repetido, aoMudar }) {
  const [itens, setItens] = useState(null);
  const [editando, setEditando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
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

  const excluir = async () => {
    const linhasItens = (itens || []).filter((it) => it.insumo_id).map((it) =>
      `• ${fmtNum(it.quantidade, 3)} ${it.unidade} de ${it.insumos?.nome || it.nome_lido}`).join("\n");
    const linhasContas = p.contas.map((c) =>
      `• ${brl(c.valor_total)} · ${FORMAS[c.forma_pagamento] || c.forma_pagamento} · ${c.status === "pago" ? "pago" : "vence"} ${dataCurta(c.data_vencimento)}`).join("\n");
    if (!window.confirm(
      `Excluir o pedido de ${p.fornecedor || "fornecedor não identificado"} de ${dataCurta(p.data_documento)} (${brl(p.valor_total)})?\n\n` +
      `Sai do estoque:\n${linhasItens || "• nada"}\n\n` +
      `Sai do Contas a pagar:\n${linhasContas || "• nada"}\n\n` +
      "Não dá para desfazer."
    )) return;
    setExcluindo(true);
    const { data, error } = await supabase.rpc("excluir_pedido_compra", { p_documento: p.id });
    setExcluindo(false);
    if (error) { window.alert(error.message); return; }
    if (data) window.alert(data);
    aoMudar();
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

      {aberto && editando && itens && listas && (
        <EditarPedido p={p} itens={itens} listas={listas}
          aoCancelar={() => setEditando(false)}
          aoSalvar={() => { setEditando(false); setItens(null); aoMudar(); }} />
      )}

      {aberto && !editando && (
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

          {isAdmin && p.contas.length > 0 && (
            <PagoOuNao p={p} aoMudar={aoMudar} />
          )}

          {repetido && (
            <div style={avisoRepetido}>
              ⚠️ <b>Parece repetido:</b> existe outro pedido de {repetido.fornecedor} em {dataCurta(repetido.data_documento)} com o
              mesmo valor: <b>{brl(repetido.valor_total)} · {repetido.texto}</b>. Se for o mesmo pedido, exclua um dos dois.
            </div>
          )}

          {isAdmin && (
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button onClick={() => setEditando(true)} disabled={!itens || !listas} style={btnPreto}>
                {!itens || !listas ? <Loader2 size={14} className="spin" /> : <Pencil size={14} />} Editar
              </button>
              <button onClick={excluir} disabled={excluindo || !itens} style={btnVermelho}>
                {excluindo ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />} Excluir pedido
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edição do pedido, no próprio cartão. Nada muda até salvar.
// ---------------------------------------------------------------------------
export function EditarPedido({ p, itens, listas, aoCancelar, aoSalvar }) {
  const insumoPorId = (id) => listas.insumos.find((i) => i.id === id);
  const primeira = p.contas[0];
  const [forn, setForn] = useState(p.fornecedor || "");
  const [data, setData] = useState(String(p.data_documento || "").slice(0, 10));
  const [forma, setForma] = useState(primeira?.forma_pagamento || "pix");
  const [vencimento, setVencimento] = useState(String(primeira?.data_vencimento || p.data_documento || "").slice(0, 10));
  const [pago, setPago] = useState(p.contas.length > 0 && p.contas.every((c) => c.status === "pago"));
  // Mês da despesa: acompanha a data da compra, até alguém escolher outro
  const dataOriginal = String(p.data_documento || "").slice(0, 7);
  const mesOriginal = String(primeira?.competencia || p.data_documento || ymdLocal(new Date())).slice(0, 7);
  const [mesDespesa, setMesDespesa] = useState(mesOriginal);
  const [mesSolto, setMesSolto] = useState(mesOriginal !== dataOriginal);
  const mesesDespesa = [...new Set([mesDespesa, mesOriginal, proximoMes(ultimosMeses(1)[0]), ...ultimosMeses(14)])].sort().reverse();
  const mudaData = (valor) => {
    setData(valor);
    if (!mesSolto && /^20\d\d-\d\d/.test(valor)) setMesDespesa(valor.slice(0, 7));
  };
  const [linhas, setLinhas] = useState(() => itens.map((it) => ({
    id: it.id, nome_lido: it.nome_lido,
    produto: it.insumo_id ? `i:${it.insumo_id}` : it.despesa_centro ? `c:${it.despesa_centro}` : "",
    quantidade: fmtNum(it.quantidade, 3), unidade: it.unidade || "un", preco: fmtNum(it.preco_unitario, 4),
  })));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const muda = (k, campo, valor) => setLinhas((ls) => ls.map((l, i) => (i === k ? { ...l, [campo]: valor } : l)));
  const escolheProduto = (k, valor) => setLinhas((ls) => ls.map((l, i) => {
    if (i !== k) return l;
    const ins = valor.startsWith("i:") ? insumoPorId(valor.slice(2)) : null;
    return { ...l, produto: valor, unidade: ins ? ins.unidade : l.unidade, nome_lido: l.nome_lido || ins?.nome || "" };
  }));
  const total = linhas.reduce((a, l) => a + num(l.quantidade) * num(l.preco), 0);

  const salvar = async () => {
    setErro("");
    if (!forn.trim()) { setErro("Falta o fornecedor."); return; }
    if (!data) { setErro("Falta a data da compra."); return; }
    if (!linhas.length) { setErro('O pedido ficou sem itens. Para tirar tudo, use "Excluir pedido".'); return; }
    for (const [k, l] of linhas.entries()) {
      if (!l.produto) { setErro(`Item ${k + 1}: escolha o produto do estoque ou um centro de custo.`); return; }
      if (!(num(l.quantidade) > 0)) { setErro(`Item ${k + 1}: a quantidade tem que ser maior que zero.`); return; }
    }
    if (!vencimento) { setErro(pago ? "Falta o dia do pagamento." : "Falta o vencimento."); return; }
    const achado = listas.fornecedores.find((f) => normForn(f.nome) === normForn(forn));
    setSalvando(true);
    const { data: msg, error } = await supabase.rpc("editar_pedido_compra", {
      p_documento: p.id,
      p_dados: {
        fornecedor: forn.trim(), fornecedor_id: achado?.id || null, data, forma, vencimento,
        pago, competencia: `${mesDespesa}-01`,
        itens: linhas.map((l) => {
          const ins = l.produto.startsWith("i:") ? insumoPorId(l.produto.slice(2)) : null;
          return {
            id: l.id, nome_lido: (l.nome_lido || ins?.nome || "item").trim(),
            quantidade: num(l.quantidade), unidade: ins ? ins.unidade : l.unidade, preco_unitario: num(l.preco),
            insumo_id: ins ? ins.id : null,
            despesa_centro: l.produto.startsWith("c:") ? l.produto.slice(2) : null,
          };
        }),
      },
    });
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    if (msg) window.alert(msg);
    aoSalvar();
  };

  return (
    <div style={{ borderTop: "1px solid #F0EBDD", padding: "10px 14px 14px", background: "#FCFAF5" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
        <div>
          <div style={miniLabel}>Fornecedor</div>
          <input value={forn} onChange={(e) => setForn(e.target.value)} list={`forn-${p.id}`} style={campo} />
          <datalist id={`forn-${p.id}`}>{listas.fornecedores.map((f) => <option key={f.id} value={f.nome} />)}</datalist>
        </div>
        <div>
          <div style={miniLabel}>Data da compra</div>
          <input type="date" value={data} onChange={(e) => mudaData(e.target.value)} style={campo} />
        </div>
      </div>
      <div style={{ marginTop: 8 }}>
        <div style={miniLabel}>Mês da despesa (DRE)</div>
        <select value={mesDespesa} onChange={(e) => { setMesDespesa(e.target.value); setMesSolto(true); }} style={campo}>
          {mesesDespesa.map((m) => <option key={m} value={m}>{rotuloMes(m)}</option>)}
        </select>
      </div>

      <div style={{ ...sectionLabel, marginTop: 14 }}>Itens</div>
      {linhas.map((l, k) => {
        const ins = l.produto.startsWith("i:") ? insumoPorId(l.produto.slice(2)) : null;
        return (
          <div key={l.id || `novo-${k}`} style={{ borderTop: "1px solid #F0EBDD", padding: "8px 0" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <select value={l.produto} onChange={(e) => escolheProduto(k, e.target.value)} style={{ ...campo, flex: 1, minWidth: 0 }}>
                <option value="">escolha o produto…</option>
                <optgroup label="Produto do estoque">
                  {listas.insumos.map((i) => <option key={i.id} value={`i:${i.id}`}>{i.nome} · {i.unidade}</option>)}
                </optgroup>
                <optgroup label="Não é insumo (vai para o centro de custo)">
                  {listas.centros.map((c) => <option key={c.valor} value={`c:${c.valor}`}>{c.rotulo}</option>)}
                </optgroup>
              </select>
              <button onClick={() => setLinhas((ls) => ls.filter((_, i) => i !== k))} style={btnLixo} aria-label="Tirar item" title="Tirar item">
                <Trash2 size={15} />
              </button>
            </div>
            {l.id ? (
              <div style={{ fontSize: 11, color: "#8A8778", marginTop: 3 }}>na nota: {l.nome_lido}</div>
            ) : (
              <input value={l.nome_lido} onChange={(e) => muda(k, "nome_lido", e.target.value)} placeholder="Como está escrito na nota (opcional)"
                style={{ ...campo, marginTop: 5, fontSize: 12 }} />
            )}
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 54px minmax(0,1fr) minmax(0,1fr)", gap: 6, marginTop: 6, alignItems: "end" }}>
              <div><div style={miniLabel}>Quantidade</div>
                <input inputMode="decimal" value={l.quantidade} onChange={(e) => muda(k, "quantidade", e.target.value)} style={campo} /></div>
              <div><div style={miniLabel}>Unid.</div>
                <div style={{ ...campo, background: "#F6F1E7", textAlign: "center" }}>{ins ? ins.unidade : l.unidade}</div></div>
              <div><div style={miniLabel}>Preço unit.</div>
                <input inputMode="decimal" value={l.preco} onChange={(e) => muda(k, "preco", e.target.value)} style={campo} /></div>
              <div><div style={miniLabel}>Total</div>
                <div style={{ ...campo, background: "#F6F1E7", textAlign: "right", fontWeight: 700 }}>{brl(num(l.quantidade) * num(l.preco))}</div></div>
            </div>
          </div>
        );
      })}
      <button onClick={() => setLinhas((ls) => [...ls, { id: null, nome_lido: "", produto: "", quantidade: "1", unidade: "un", preco: "0" }])}
        style={{ ...linkBtn, fontSize: 13, marginTop: 6 }}>
        <Plus size={13} style={{ verticalAlign: -2 }} /> Adicionar item
      </button>
      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, fontSize: 14.5, marginTop: 10 }}>
        <span>Total</span><span>{brl(total)}</span>
      </div>

      <div style={{ ...sectionLabel, marginTop: 14 }}>Pagamento</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {FORMAS_EDITAR.map((f) => (
          <button key={f.valor} onClick={() => { setForma(f.valor); if (f.valor !== forma) setPago(f.valor !== "boleto"); }} style={forma === f.valor ? chipOn : chip}>{f.label}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8, marginTop: 8 }}>
        <div>
          <div style={miniLabel}>Situação</div>
          <select value={pago ? "pago" : "apagar"} onChange={(e) => setPago(e.target.value === "pago")} style={campo}>
            <option value="apagar">A pagar</option>
            <option value="pago">Já paguei</option>
          </select>
        </div>
        <div>
          <div style={miniLabel}>{pago ? "Pago em" : "Vence em"}</div>
          <input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} style={campo} />
        </div>
      </div>

      <div style={{ fontSize: 12, color: "#8A8778", marginTop: 12, lineHeight: 1.5 }}>
        Ao salvar, o painel refaz a entrada no estoque e a conta a pagar deste pedido com os números novos.
        A data da entrada no estoque continua a do pedido original.
      </div>
      {erro && <div style={{ background: "#FBE9E9", color: "#A32D2D", borderRadius: 8, padding: "8px 10px", fontSize: 13, marginTop: 10 }}>{erro}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button onClick={salvar} disabled={salvando} style={btnPreto}>
          {salvando ? <Loader2 size={14} className="spin" /> : null} Salvar alterações · {brl(total)}
        </button>
        <button onClick={aoCancelar} disabled={salvando} style={btnClaro}>Cancelar</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pago / não pago com um clique: muda todas as contas do pedido.
// ---------------------------------------------------------------------------
function PagoOuNao({ p, aoMudar }) {
  const todoPago = p.contas.every((c) => c.status === "pago");
  const hoje = ymdLocal(new Date());
  const ultimaData = p.contas.map((c) => c.data_vencimento).filter(Boolean).sort().pop();
  const [data, setData] = useState(todoPago ? (ultimaData || hoje) : hoje);
  const [salvando, setSalvando] = useState(false);

  const marcar = async (pago) => {
    if (!data) { window.alert(pago ? "Informe o dia em que pagou." : "Informe o vencimento."); return; }
    setSalvando(true);
    const { data: msg, error } = await supabase.rpc("marcar_pedido_pago", { p_documento: p.id, p_pago: pago, p_data: data });
    setSalvando(false);
    if (error) { window.alert(error.message); return; }
    if (msg) window.alert(msg);
    aoMudar();
  };

  const campoData = (
    <input type="date" value={data} onChange={(e) => setData(e.target.value)}
      style={{ ...campo, width: "auto", padding: "6px 8px", fontSize: 13 }} />
  );
  if (todoPago) return (
    <div style={{ ...caixaPagamento, background: "#E3F1E8", borderColor: "#A9D3C0" }}>
      <span style={{ color: "#0F6E56", fontWeight: 700 }}>✓ Pago em {dataCurta(ultimaData)}.</span>
      <button onClick={() => marcar(false)} disabled={salvando} style={btnClaro}>
        {salvando ? <Loader2 size={14} className="spin" /> : null} Ainda não paguei
      </button>
      <span style={{ color: "#8A8778", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
        volta para "a pagar", vence em {campoData}
      </span>
    </div>
  );
  return (
    <div style={{ ...caixaPagamento, background: "#FFF8E6", borderColor: "#F0D58C" }}>
      <b>Já pagou?</b>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Pago em {campoData}</span>
      <button onClick={() => marcar(true)} disabled={salvando} style={{ ...btnBase, background: "#0F6E56", color: "#FFFFFF", border: "1px solid #0F6E56" }}>
        {salvando ? <Loader2 size={14} className="spin" /> : null} ✓ Marcar como pago
      </button>
    </div>
  );
}

const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const inputStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 8, padding: "8px 10px", fontSize: 13, color: "#22231F" };
const sectionLabel = { fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", marginBottom: 6 };
const pill = { fontSize: 11, fontWeight: 700, padding: "2px 9px", borderRadius: 999 };
const linkBtn = { background: "none", border: "none", color: "#8A6A0F", fontSize: 12, fontWeight: 600, cursor: "pointer", padding: 0 };
const linhaDetalhe = { display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "5px 0", borderTop: "1px solid #F0EBDD", flexWrap: "wrap" };
const miniLabel = { fontSize: 11, color: "#8A8778", marginBottom: 3 };
const campo = { width: "100%", boxSizing: "border-box", background: "#FFFFFF", border: "1px solid #DCD4BF", borderRadius: 7, padding: "8px 9px", fontSize: 14, color: "#22231F", fontFamily: "inherit" };
const btnBase = { display: "inline-flex", alignItems: "center", gap: 6, borderRadius: 9, padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const btnPreto = { ...btnBase, background: "#22231F", color: "#F3EFE3", border: "1px solid #22231F" };
const btnClaro = { ...btnBase, background: "#FFFFFF", color: "#22231F", border: "1px solid #DCD4BF" };
const btnVermelho = { ...btnBase, background: "#FFFFFF", color: "#A32D2D", border: "1px solid #E8B4B4" };
const btnLixo = { background: "none", border: "none", color: "#A32D2D", cursor: "pointer", padding: 4, flexShrink: 0 };
const chip = { fontSize: 12.5, padding: "6px 11px", borderRadius: 999, border: "1px solid #DCD4BF", background: "#F6F1E7", color: "#22231F", cursor: "pointer", fontFamily: "inherit" };
const chipOn = { ...chip, background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const avisoRepetido = { background: "#FFF8E6", border: "1px solid #F0D58C", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, color: "#6B5A12", marginTop: 12, lineHeight: 1.5 };
const caixaPagamento = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid", borderRadius: 10, padding: "10px 12px", fontSize: 13, marginTop: 12 };

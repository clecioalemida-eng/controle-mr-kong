// ===== NotaDaConta.jsx =====
// ---------------------------------------------------------------------------
// A nota por trás de uma conta a pagar (29/12/2026)
//
// Usado nos cartões de Contas a pagar que vieram de uma nota:
//   - FotoDaNota: mostra a foto (ou o PDF, ou o texto do e-mail) no próprio
//     cartão. Com mais de um arquivo — páginas extras, pedido e boleto —
//     aparece um botão para cada um.
//   - EditarNotaDaConta: a foto ao lado do mesmo editor do Histórico de
//     pedidos. Salvar refaz itens, estoque e todas as contas da nota juntos.
// ---------------------------------------------------------------------------
import React, { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { buscarCentrosDespesa } from "../lib/centrosCusto";
import { EditarPedido } from "./HistoricoPedidos";

const NOME_TIPO = { boleto: "Boleto", pedido: "Pedido", danfe: "Nota em PDF", pdf: "PDF" };

function tipoDoArquivo(caminho) {
  const ext = String(caminho || "").split(".").pop().toLowerCase();
  if (["jpg", "jpeg", "png", "webp", "gif", "heic"].includes(ext)) return "imagem";
  if (ext === "pdf") return "pdf";
  if (ext === "txt") return "texto";
  return "outro";
}

// Junta a nota, as páginas extras, os anexos do e-mail e o boleto, sem repetir.
function listarArquivos(doc, boletoPath) {
  const anexos = (Array.isArray(doc?.anexos) ? doc.anexos : []).filter((a) => a?.path);
  const lista = [];
  const junta = (path, nome) => {
    if (path && !lista.some((a) => a.path === path)) lista.push({ path, nome, tipo: tipoDoArquivo(path) });
  };
  const principal = anexos.find((a) => a.path === doc?.arquivo_path);
  junta(doc?.arquivo_path, NOME_TIPO[principal?.tipo] || (tipoDoArquivo(doc?.arquivo_path) === "imagem" ? "Foto" : "Nota"));
  (doc?.paginas_extras || []).forEach((path, i) => junta(path, `Página ${i + 2}`));
  anexos.forEach((a) => junta(a.path, NOME_TIPO[a.tipo] || a.nome || "Anexo"));
  junta(boletoPath, "Boleto");
  return lista;
}

export function FotoDaNota({ documentoId, boletoPath }) {
  const [arquivos, setArquivos] = useState(null);
  const [escolhido, setEscolhido] = useState(0);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    setArquivos(null); setEscolhido(0); setErro("");
    (async () => {
      const { data: doc, error } = await supabase.from("documentos_compra")
        .select("arquivo_path, paginas_extras, anexos").eq("id", documentoId).maybeSingle();
      if (!vivo) return;
      if (error) { setErro(error.message); return; }
      const lista = listarArquivos(doc, boletoPath);
      if (!lista.length) { setArquivos([]); return; }
      const { data: links, error: e2 } = await supabase.storage.from("notas-fiscais")
        .createSignedUrls(lista.map((a) => a.path), 3600);
      if (!vivo) return;
      if (e2) { setErro(e2.message); return; }
      setArquivos(lista.map((a, i) => ({ ...a, url: links?.[i]?.signedUrl || null })));
    })();
    return () => { vivo = false; };
  }, [documentoId, boletoPath]);

  if (erro) return <div style={caixaErro}>Não consegui abrir a nota: {erro}</div>;
  if (!arquivos) return <div style={caixaVazia}><Loader2 size={14} className="spin" /> Abrindo a nota…</div>;
  if (!arquivos.length) return <div style={caixaVazia}>Esta nota foi lançada sem foto.</div>;

  const atual = arquivos[escolhido] || arquivos[0];
  return (
    <div style={{ marginTop: 8 }}>
      {arquivos.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {arquivos.map((a, i) => (
            <button key={a.path} onClick={() => setEscolhido(i)} aria-pressed={a === atual} style={a === atual ? chipOn : chip}>{a.nome}</button>
          ))}
        </div>
      )}
      {atual.url ? (
        <>
          <Arquivo key={atual.path} arquivo={atual} />
          <a href={atual.url} target="_blank" rel="noopener noreferrer" style={link}>Abrir em outra aba</a>
        </>
      ) : (
        <div style={caixaErro}>O arquivo desta nota não está mais guardado.</div>
      )}
    </div>
  );
}

function Arquivo({ arquivo }) {
  const [texto, setTexto] = useState(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (arquivo.tipo !== "texto") return undefined;
    let vivo = true;
    (async () => {
      const { data, error } = await supabase.storage.from("notas-fiscais").download(arquivo.path);
      const conteudo = error || !data ? null : await data.text();
      if (!vivo) return;
      if (conteudo == null) setFalhou(true); else setTexto(conteudo);
    })();
    return () => { vivo = false; };
  }, [arquivo.path, arquivo.tipo]);

  if (falhou) return <div style={caixaVazia}>Não deu para mostrar aqui. Use o link abaixo.</div>;
  if (arquivo.tipo === "imagem") return (
    <a href={arquivo.url} target="_blank" rel="noopener noreferrer" title="Toque para ampliar" style={{ display: "block" }}>
      <img src={arquivo.url} alt="Foto da nota" onError={() => setFalhou(true)}
        style={{ display: "block", width: "100%", maxHeight: 560, objectFit: "contain", background: "#F6F1E7", border: "1px solid #E8E2D2", borderRadius: 10 }} />
    </a>
  );
  if (arquivo.tipo === "pdf") return (
    <iframe src={arquivo.url} title={arquivo.nome}
      style={{ display: "block", width: "100%", height: 460, border: "1px solid #E8E2D2", borderRadius: 10, background: "#F6F1E7" }} />
  );
  if (arquivo.tipo === "texto") return texto == null
    ? <div style={caixaVazia}><Loader2 size={14} className="spin" /> Abrindo…</div>
    : <pre style={{ margin: 0, maxHeight: 460, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, fontFamily: "inherit",
        background: "#FCFAF5", border: "1px solid #E8E2D2", borderRadius: 10, padding: 12 }}>{texto}</pre>;
  return <div style={caixaVazia}>Este tipo de arquivo só abre em outra aba.</div>;
}

export function EditarNotaDaConta({ documentoId, aoCancelar, aoSalvar }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    setDados(null); setErro("");
    (async () => {
      const [doc, contas, itens, insumos, fornecedores, centros] = await Promise.all([
        supabase.from("documentos_compra").select("id, fornecedor, data_documento, valor_total, status").eq("id", documentoId).maybeSingle(),
        supabase.from("contas_pagar")
          .select("id, valor_total, valor_pago, status, forma_pagamento, data_vencimento, parcela, parcelas_total, centro_custo, competencia, boleto_path")
          .eq("documento_compra_id", documentoId).order("valor_total", { ascending: false }),
        supabase.from("itens_documento_compra")
          .select("id, nome_lido, quantidade, unidade, preco_unitario, insumo_id, despesa_centro, insumos(nome)")
          .eq("documento_id", documentoId).order("criado_em"),
        supabase.from("insumos").select("id, nome, unidade").order("nome"),
        supabase.from("fornecedores").select("id, nome").order("nome"),
        buscarCentrosDespesa(),
      ]);
      const falha = [doc, contas, itens, insumos, fornecedores].find((r) => r.error);
      if (!vivo) return;
      if (falha) { setErro(falha.error.message); return; }
      if (!doc.data) { setErro("A nota desta conta não foi encontrada."); return; }
      if (doc.data.status !== "confirmado") { setErro("Esta nota não está confirmada, então não dá para editar por aqui."); return; }
      // O banco recusa a edição quando já há pagamento lançado; avisa antes
      // de a pessoa preencher tudo.
      const { count, error: e2 } = await supabase.from("pagamentos_conta")
        .select("id", { count: "exact", head: true }).in("conta_pagar_id", (contas.data || []).map((c) => c.id));
      if (!vivo) return;
      if (e2) { setErro(e2.message); return; }
      if (count > 0) { setErro("Esta nota já tem pagamento lançado no histórico, então o pedido não pode mais ser editado."); return; }
      setDados({
        p: { ...doc.data, contas: contas.data || [] }, itens: itens.data || [],
        listas: { insumos: insumos.data || [], fornecedores: fornecedores.data || [], centros: centros || [] },
      });
    })();
    return () => { vivo = false; };
  }, [documentoId]);

  if (erro) return (
    <div style={caixaErro}>
      {erro} <button onClick={aoCancelar} style={{ ...link, background: "none", border: "none", padding: 0, cursor: "pointer" }}>Fechar</button>
    </div>
  );
  if (!dados) return <div style={caixaVazia}><Loader2 size={14} className="spin" /> Abrindo o pedido…</div>;

  const { p, itens, listas } = dados;
  return (
    <div style={{ marginTop: 10, border: "1px solid #E8E2D2", borderRadius: 10, background: "#FCFAF5", overflow: "hidden" }}>
      {p.contas.length > 1 && (
        <div style={{ background: "#FFF8E6", borderBottom: "1px solid #F0D58C", color: "#5E4A05", fontSize: 12.5, padding: "9px 12px" }}>
          Esta nota tem {p.contas.length} contas. Ao salvar, todas são refeitas juntas, com o mesmo vencimento.
        </div>
      )}
      {/* lado a lado no computador; no celular a foto fica em cima */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 190px", minWidth: 0, padding: "4px 14px 12px", boxSizing: "border-box" }}>
          <FotoDaNota documentoId={documentoId} boletoPath={p.contas.find((c) => c.boleto_path)?.boleto_path} />
        </div>
        <div style={{ flex: "2 1 325px", minWidth: 0 }}>
          <EditarPedido p={p} itens={itens} listas={listas} aoCancelar={aoCancelar} aoSalvar={aoSalvar} />
        </div>
      </div>
    </div>
  );
}

const caixaVazia = { display: "flex", alignItems: "center", gap: 6, background: "#F6F1E7", borderRadius: 10, padding: "14px 12px", fontSize: 12.5, color: "#5F5E5A", marginTop: 8 };
const caixaErro = { background: "#FBE9E9", color: "#A32D2D", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, marginTop: 8 };
const chip = { fontSize: 12, padding: "5px 10px", borderRadius: 999, border: "1px solid #DCD4BF", background: "#FFFFFF", color: "#22231F", cursor: "pointer", fontFamily: "inherit" };
const chipOn = { ...chip, background: "#22231F", color: "#F3EFE3", border: "1px solid #22231F" };
const link = { display: "inline-block", marginTop: 6, fontSize: 12, fontWeight: 600, color: "#8A6A0F" };

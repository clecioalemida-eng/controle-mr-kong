// ===== TriagemNotas.jsx =====
// Supply Chain → Notas: a triagem das notas esperando conferência.
//
// Abrir nota por nota para descobrir que a maioria já está certa era o que
// mais pesava. A triagem lê todas de uma vez e separa:
//
//   Prontas      todo item já tem produto (pelo que você já ensinou: o
//                vínculo, o apelido, o "não é insumo"), unidade e preço
//                normais, data plausível. Confirma com um clique, ou todas.
//   Falta pouco  1 ou 2 itens sem produto ou com preço de caixa, com o
//                palpite pronto. Um clique aceita o palpite.
//   Olhe antes   o que não dá para adivinhar: data estranha, nota que
//                parece repetida, fornecedor não identificado, valor fora
//                do normal.
//
// Nada é confirmado sem o seu clique. Confirmar daqui faz exatamente o
// mesmo que confirmar dentro da conferência (lib/confirmarNota.js), e se
// desfaz pelo Histórico, como sempre.
//
// Fardo e caixa: quando o produto não tem embalagem cadastrada, a triagem
// lê o tamanho no próprio nome ("Fanta 12x350ml" = fardo de 12, "CX
// 12,5KG" = 12,5 kg). Se o preço por unidade fica até 20% do de sempre,
// converte sozinha (a nota vira Pronta e mostra o que leu); se fica mais
// longe, oferece o botão. Sem nada no nome, estima pelo preço e só sugere.
// Ao confirmar, a embalagem fica guardada no produto (insumo_embalagens).
//
// A regra de embalagem antiga (produto_regras com fator) não é aplicada
// daqui: a conferência aplica ao abrir. Nota com regra de fator vai para
// "Falta pouco" com o botão "conferir".

import React, { useEffect, useMemo, useState, useCallback } from "react";
import { Loader2, CheckCircle2, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { parecidos } from "../lib/insumoParecido";
import { buscarEmbalagens, embalagemProvavel, converter, embalagemPeloNome, embalagemPeloPreco, guardarEmbalagem } from "../lib/embalagens";
import { buscarCentrosDespesa } from "../lib/centrosCusto";
import { confirmarNota, dataSuspeita, mesSugerido, somarDias } from "../lib/confirmarNota";

const ESCURO = "#22231F", CINZA = "#8A8778";
const FORMAS_PADRAO = [
  { valor: "pix", rotulo: "Pix" },
  { valor: "debito", rotulo: "Débito" },
  { valor: "credito", rotulo: "Cartão de crédito" },
  { valor: "boleto", rotulo: "Boleto" },
];

const PERTO = 0.20;   // até 20% do custo de sempre: converte sozinha
const LONGE = 0.60;   // até 60%: oferece o botão; mais que isso, não palpita
function pct(x) { return `${Math.round(Math.abs(x) * 100)}%`; }
function qtd(n) { return (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 }); }

function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function dataBR(d) { if (!d) return "sem data"; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${dd}/${m}/${y}`; }
function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
function chaveForn(d) { return d.fornecedor_id || norm(d.fornecedor); }
function semFornecedor(d) { return !d.fornecedor_id && (!String(d.fornecedor || "").trim() || /n[aã]o identificado/i.test(d.fornecedor)); }
function dias(a, b) { return Math.abs((new Date(`${String(a).slice(0, 10)}T12:00:00`) - new Date(`${String(b).slice(0, 10)}T12:00:00`)) / 86400000); }

// Data lida errada: tenta o mesmo dia com o mês/ano da entrada (a leitura
// costuma trocar 11 por 01, ou 2026 por 2024). Fica a mais recente que
// não passa da entrada e não é mais velha que 120 dias.
function dataProvavel(d) {
  const lida = String(d.data_documento || "");
  const entrada = String(d.criado_em || new Date().toISOString()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}/.test(lida)) return null;
  const dia = Number(lida.slice(8, 10)), mesLido = Number(lida.slice(5, 7));
  const [ae, me] = entrada.split("-").map(Number);
  const candidatos = [];
  const montar = (a, m) => {
    const x = new Date(a, m - 1, dia);
    if (x.getDate() !== dia) return;
    candidatos.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`);
  };
  montar(ae, mesLido);             // ano errado
  montar(ae, me);                  // mês errado
  montar(me === 1 ? ae - 1 : ae, me === 1 ? 12 : me - 1); // mês anterior à entrada
  const limite = somarDias(entrada, -120);
  const bons = candidatos.filter((c) => c <= entrada && c >= limite && c !== lida).sort().reverse();
  return bons[0] || null;
}

// A última leitura fica guardada: ao voltar de uma conferência a triagem
// aparece na hora (e a tela volta para onde você estava), e se atualiza
// por baixo em seguida.
let leituraGuardada = null;

export default function TriagemNotas({ documentos, onAbrir, onMudou, onExcluir }) {
  const pendentes = useMemo(() => (documentos || []).filter((d) => d.status === "aguardando_confirmacao"), [documentos]);
  const [base, setBase] = useState(leituraGuardada);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(true);
  const [ocupado, setOcupado] = useState(null);     // id da nota sendo gravada, ou "lote"
  const [formas, setFormas] = useState({});         // doc.id -> forma escolhida na linha
  const [resultado, setResultado] = useState("");
  const [listaFormas, setListaFormas] = useState(FORMAS_PADRAO);
  const [centros, setCentros] = useState([]);
  const [revisando, setRevisando] = useState(false); // "Resolver os óbvios" aberto
  const [marcados, setMarcados] = useState({});      // chave do ajuste -> false se desmarcado
  const ids = pendentes.map((d) => d.id).join(",");

  const carregar = useCallback(async () => {
    if (!pendentes.length) { setBase({ itens: [] }); return; }
    setErro("");
    const desde = somarDias(new Date().toISOString().slice(0, 10), -120);
    const [it, ins, reg, nao, sin, cps, docs, maior, fp] = await Promise.all([
      supabase.from("itens_documento_compra").select("*").in("documento_id", pendentes.map((d) => d.id)),
      supabase.from("insumos").select("id, nome, unidade, custo_medio_atual"),
      supabase.from("produto_regras").select("*"),
      supabase.from("nomes_nao_insumo").select("nome_variante, despesa_centro"),
      supabase.from("insumo_sinonimos").select("nome_variante, insumo_id"),
      supabase.from("contas_pagar").select("fornecedor_id, fornecedor_nome, forma_pagamento, data_compra, data_vencimento")
        .eq("categoria", "compra").not("forma_pagamento", "is", null).order("data_compra", { ascending: false }).limit(1500),
      supabase.from("documentos_compra").select("id, fornecedor, fornecedor_id, valor_total, data_documento, status, criado_em")
        .gte("criado_em", desde).limit(800),
      supabase.from("documentos_compra").select("valor_total").not("valor_total", "is", null).order("valor_total", { ascending: false }).limit(1),
      supabase.from("listas_opcoes").select("valor, rotulo, ordem").eq("lista", "forma_pagamento").eq("ativo", true).order("ordem"),
    ]);
    if (it.error) { setErro(it.error.message); return; }
    const embs = (await buscarEmbalagens(true)) || {};
    const nova = {
      itens: it.data || [], insumos: ins.data || [], regras: reg.data || [], nao: nao.data || [],
      sinonimos: sin.data || [], contas: cps.data || [], docs: docs.data || [], maiorNota: Number(maior.data?.[0]?.valor_total) || 0, embs,
    };
    leituraGuardada = nova;
    setBase(nova);
    if (!fp.error && fp.data?.length) setListaFormas(fp.data);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { buscarCentrosDespesa().then(setCentros); }, []);
  const rotuloDestino = (c) => centros.find((x) => x.valor === c)?.rotulo || c;

  // ---- a triagem: o que cada nota precisa ----------------------------
  const triagem = useMemo(() => {
    if (!base || !base.insumos) return null;
    const insPorId = new Map(base.insumos.map((i) => [i.id, i]));
    const insPorNome = new Map(base.insumos.map((i) => [norm(i.nome), i]));
    const sinPorNome = new Map(base.sinonimos.map((s) => [norm(s.nome_variante), s.insumo_id]));
    const naoPorNome = new Map(base.nao.map((n) => [norm(n.nome_variante), n.despesa_centro]));
    const regraPorNome = new Map(base.regras.map((r) => [norm(r.nome_lido), r]));
    // jeito de pagar de cada fornecedor: a última conta de compra dele
    const pagto = new Map();
    for (const c of base.contas) {
      const k = c.fornecedor_id || norm(c.fornecedor_nome);
      if (!k || pagto.has(k)) continue;
      let prazo = null;
      if (c.forma_pagamento === "boleto" && c.data_compra && c.data_vencimento) {
        const d = Math.round((new Date(`${c.data_vencimento}T12:00:00`) - new Date(`${c.data_compra}T12:00:00`)) / 86400000);
        if (d > 0 && d <= 180) prazo = d;
      }
      pagto.set(k, { forma: c.forma_pagamento, prazo });
    }

    return pendentes.map((d) => {
      const itens = base.itens.filter((x) => x.documento_id === d.id);
      const problemas = [];   // "olhe antes"
      const pendencias = [];  // "falta pouco": [{ texto, acao? }]
      const gravar = [];      // vínculos certos que a triagem achou: [{ id, campos }]
      const guardar = [];     // embalagens lidas no nome, para guardar ao confirmar
      const lidas = [];       // o que foi convertido sozinho, para mostrar
      const efetivos = itens.map((x) => {
        const v = { ...x };
        const nome = norm(x.nome_lido);
        if (!v.insumo_id && !v.despesa_centro) {
          const regra = regraPorNome.get(nome);
          if (regra && (Number(regra.fator_quantidade || 1) !== 1 || Number(regra.fator_preco || 1) !== 1)) {
            v._regraFator = true;
          } else if (regra?.insumo_id) {
            v.insumo_id = regra.insumo_id; gravar.push({ id: x.id, campos: { insumo_id: regra.insumo_id } });
          } else if (naoPorNome.has(nome)) {
            v.despesa_centro = naoPorNome.get(nome); gravar.push({ id: x.id, campos: { despesa_centro: v.despesa_centro } });
          } else {
            const pelo = sinPorNome.get(nome) || insPorNome.get(nome)?.id;
            if (pelo) { v.insumo_id = pelo; gravar.push({ id: x.id, campos: { insumo_id: pelo } }); }
          }
        }
        return v;
      });

      if (!itens.length) problemas.push({ texto: "nenhum item lido da nota" });
      const suspeita = dataSuspeita(d);
      if (suspeita) {
        const prov = dataProvavel(d);
        problemas.push({
          texto: suspeita === "futuro" ? `data no futuro (${dataBR(d.data_documento)})`
            : suspeita === "sem data" ? "a nota veio sem data"
            : `data ${dataBR(d.data_documento)}, muito antes de ter chegado`,
          corrigirData: prov,
        });
      }
      if (semFornecedor(d)) problemas.push({ texto: "fornecedor não identificado", abrir: true });
      const valor = Number(d.valor_total) || 0;
      const repetida = base.docs.find((o) => o.id !== d.id && valor > 0
        && Math.abs((Number(o.valor_total) || 0) - valor) < 0.02
        && chaveForn(o) && chaveForn(o) === chaveForn(d)
        && (!o.data_documento || !d.data_documento || dias(o.data_documento, d.data_documento) <= 7));
      if (repetida) problemas.push({ texto: `parece repetida: ${repetida.status === "confirmado" ? "já confirmada" : "outra na fila"} com o mesmo valor, de ${dataBR(repetida.data_documento)}`, repetida });

      for (const v of efetivos) {
        const total = (v.quantidade || 0) * (v.preco_unitario || 0);
        if (total > 0 && ((d.valor_total > 0 && total > d.valor_total * 1.5) || (base.maiorNota > 0 && total > base.maiorNota * 10))) {
          problemas.push({ texto: `"${v.nome_lido}" vale ${brl(total)}, fora do normal`, abrir: true });
          continue;
        }
        if (v._regraFator) { pendencias.push({ texto: `"${v.nome_lido}" tem regra de embalagem: abra para aplicar`, abrir: true }); continue; }
        if (!v.insumo_id && !v.despesa_centro) {
          const p = parecidos(v.nome_lido, base.insumos, { sinonimos: base.sinonimos, limite: 1, minimo: 0.5 })[0];
          pendencias.push(p
            ? { texto: `"${v.nome_lido}" sem produto · palpite: ${p.nome}`, item: v, insumo: p }
            : { texto: `"${v.nome_lido}" sem produto`, abrir: true });
          continue;
        }
        if (!v.insumo_id) continue; // não é insumo: só vai para a despesa
        const ins = insPorId.get(v.insumo_id);
        if (!ins) { pendencias.push({ texto: `"${v.nome_lido}" ligado a um produto que não existe mais`, abrir: true }); continue; }
        const lista = base.embs[ins.id] || [];
        const custo = Number(ins.custo_medio_atual) || 0;
        const emb = lista.length ? embalagemProvavel(lista, v.nome_lido, v.preco_unitario, custo) : null;
        if (emb) {
          const c = converter(v.quantidade, v.preco_unitario, emb.embalagem);
          pendencias.push({ texto: `"${v.nome_lido}" veio em ${emb.embalagem.nome}: vira ${c.quantidade} ${ins.unidade} a ${brl(c.preco)}`, item: v, converter: { ...c, unidade: ins.unidade } });
          continue;
        }
        const unidadeDiferente = ins.unidade !== v.unidade;
        if (unidadeDiferente || (custo > 0 && v.preco_unitario > custo * 2.5)) {
          // sem embalagem cadastrada: o nome diz?
          const pn = embalagemPeloNome(v.nome_lido, ins.unidade);
          if (pn) {
            const c = converter(v.quantidade, v.preco_unitario, pn);
            const dif = custo > 0 ? (c.preco - custo) / custo : null;
            const conv = { ...c, unidade: ins.unidade };
            const emb = { insumo_id: ins.id, nome: pn.nome, quantidade: pn.quantidade };
            const vira = `vira ${qtd(c.quantidade)} ${ins.unidade} a ${brl(c.preco)}`;
            if (dif !== null && Math.abs(dif) <= PERTO) {
              Object.assign(v, { quantidade: c.quantidade, preco_unitario: c.preco, unidade: ins.unidade });
              gravar.push({ id: v.id, campos: { quantidade: c.quantidade, preco_unitario: c.preco, unidade: ins.unidade, insumo_id: ins.id } });
              guardar.push(emb);
              lidas.push(`${v.nome_lido}: ${pn.texto}, ${vira}`);
              continue;
            }
            if (dif === null || Math.abs(dif) <= LONGE) {
              const comp = dif === null ? "sem custo de sempre para comparar" : `${pct(dif)} ${dif < 0 ? "abaixo" : "acima"} do de sempre (${brl(custo)})`;
              pendencias.push({ texto: `"${v.nome_lido}" ${pn.texto}: ${vira}, ${comp}`, item: v, converter: conv, guardar: emb, obvio: true, rotulo: "Usar" });
              continue;
            }
          }
          // nada no nome: o preço dá a pista (só sugere)
          const pp = embalagemPeloPreco(v.preco_unitario, custo, ins.unidade, unidadeDiferente);
          if (pp) {
            const c = converter(v.quantidade, v.preco_unitario, pp);
            pendencias.push({
              texto: `"${v.nome_lido}" a ${brl(v.preco_unitario)}/${v.unidade}: parece ${pp.texto} pelo preço, vira ${qtd(c.quantidade)} ${ins.unidade} a ${brl(c.preco)}`,
              item: v, converter: { ...c, unidade: ins.unidade }, guardar: { insumo_id: ins.id, nome: pp.nome, quantidade: pp.quantidade },
              rotulo: pp.quantidade === 1 ? `1 ${v.unidade} = 1 ${ins.unidade}` : `${qtd(pp.quantidade)} ${ins.unidade}`, outro: true,
            });
            continue;
          }
        }
        if (unidadeDiferente) { pendencias.push({ texto: `"${v.nome_lido}" está em ${v.unidade}, e ${ins.nome} é contado em ${ins.unidade}`, abrir: true }); continue; }
        if (custo > 0 && v.preco_unitario > custo * 3) {
          pendencias.push({ texto: `"${v.nome_lido}" a ${brl(v.preco_unitario)}/${ins.unidade}, ${Math.round(v.preco_unitario / custo)}× o de sempre (${brl(custo)})`, abrir: true });
        }
      }
      if (efetivos.length && efetivos.every((v) => v.despesa_centro === "nao_produto")) {
        problemas.push({ texto: "todos os itens estão como \"não é produto\"", abrir: true });
      }

      const jeito = pagto.get(chaveForn(d)) || null;
      const grupo = problemas.length ? "olhe" : pendencias.length ? "falta" : "pronta";
      pendencias.forEach((p, i) => { p.chave = `${d.id}:${i}`; });
      return { d, itens: efetivos, gravar, guardar, lidas, problemas, pendencias, jeito, grupo };
    });
  }, [base, pendentes]);

  if (!pendentes.length) return null;

  // A forma que veio no XML da nota (e-mail, migração 258) vale mais que o
  // costume do fornecedor: ela está escrita na própria nota.
  const formaDe = (t) => formas[t.d.id] ?? (t.d.forma_pagamento_sugerida || t.jeito?.forma || "");
  const prontas = (triagem || []).filter((t) => t.grupo === "pronta");
  const falta = (triagem || []).filter((t) => t.grupo === "falta");
  const olhe = (triagem || []).filter((t) => t.grupo === "olhe");
  const prontasComForma = prontas.filter((t) => formaDe(t));
  const total = pendentes.reduce((s, d) => s + (Number(d.valor_total) || 0), 0);

  // ---- ações ---------------------------------------------------------
  const confirmar = async (t) => {
    const forma = formaDe(t);
    if (!forma) throw new Error("escolha a forma de pagamento");
    for (const g of t.gravar) {
      const { error } = await supabase.from("itens_documento_compra").update(g.campos).eq("id", g.id);
      if (error) throw error;
    }
    const prazo = t.jeito?.forma === "boleto" && t.jeito.prazo ? t.jeito.prazo : 28;
    const dataNota = t.d.data_documento || new Date().toISOString().slice(0, 10);
    const r = await confirmarNota({
      documento: t.d,
      itens: t.itens,
      insumos: base.insumos,
      formaPagamento: forma,
      vencimentoBoleto: forma === "boleto"
        ? (t.d.parcelas?.[0]?.vencimento || somarDias(dataNota, prazo)) : "",
      competencia: mesSugerido(t.d),
      fornecedor: { id: t.d.fornecedor_id || null, nome: t.d.fornecedor || "" },
      rotuloDestino,
    });
    if (r.erro) throw new Error(r.erro);
    // a embalagem lida no nome fica no produto: a próxima nota já entra pronta
    for (const e of t.guardar || []) {
      base.embs[e.insumo_id] = base.embs[e.insumo_id] || [];
      await guardarEmbalagem(e.insumo_id, e.nome, e.quantidade, base.embs[e.insumo_id]);
    }
  };
  const confirmarUma = async (t) => {
    setOcupado(t.d.id); setErro(""); setResultado("");
    try { await confirmar(t); setResultado(`Nota de ${t.d.fornecedor || "fornecedor"} confirmada: ${brl(t.d.valor_total)}.`); }
    catch (e) { setErro(`${t.d.fornecedor || "Nota"}: ${e.message || e}`); }
    setOcupado(null);
    onMudou && onMudou();
  };
  const confirmarTodas = async () => {
    setOcupado("lote"); setErro(""); setResultado("");
    let ok = 0, soma = 0;
    const falhas = [];
    for (const t of prontasComForma) {
      try { await confirmar(t); ok += 1; soma += Number(t.d.valor_total) || 0; }
      catch (e) { falhas.push(`${t.d.fornecedor || "nota"} (${e.message || e})`); }
    }
    setResultado(`${ok} nota${ok === 1 ? "" : "s"} confirmada${ok === 1 ? "" : "s"}, ${brl(soma)} no estoque e em Contas a Pagar.`);
    if (falhas.length) setErro(`Não entraram: ${falhas.join("; ")}`);
    setOcupado(null);
    onMudou && onMudou();
  };
  const fazer = async (id, fn) => {
    setOcupado(id); setErro(""); setResultado("");
    try { await fn(); } catch (e) { setErro(e.message || String(e)); }
    setOcupado(null);
    await carregar();
    onMudou && onMudou();
  };
  const usarPalpite = (t, p) => fazer(t.d.id, async () => {
    const { error } = await supabase.from("itens_documento_compra").update({ insumo_id: p.insumo.id }).eq("id", p.item.id);
    if (error) throw error;
  });
  const aplicarConversao = async (p) => {
    const { error } = await supabase.from("itens_documento_compra")
      .update({ quantidade: p.converter.quantidade, preco_unitario: p.converter.preco, unidade: p.converter.unidade, ...(p.item.insumo_id ? { insumo_id: p.item.insumo_id } : {}) })
      .eq("id", p.item.id);
    if (error) throw error;
    if (p.guardar) {
      const e = p.guardar;
      base.embs[e.insumo_id] = base.embs[e.insumo_id] || [];
      await guardarEmbalagem(e.insumo_id, e.nome, e.quantidade, base.embs[e.insumo_id]);
    }
  };
  const usarConversao = (t, p) => fazer(t.d.id, () => aplicarConversao(p));
  const aplicarAjuste = async (p) => {
    if (p.insumo) {
      const { error } = await supabase.from("itens_documento_compra").update({ insumo_id: p.insumo.id }).eq("id", p.item.id);
      if (error) throw error;
    } else if (p.converter) await aplicarConversao(p);
  };
  // "Resolver os óbvios": palpites de produto e fardos lidos no nome, das notas em "Falta pouco"
  const obvios = (triagem || []).filter((t) => t.grupo === "falta")
    .flatMap((t) => t.pendencias.filter((p) => p.insumo || p.obvio).map((p) => ({ t, p })));
  const escolhidos = obvios.filter(({ p }) => marcados[p.chave] !== false);
  const aplicarObvios = async () => {
    setOcupado("lote"); setErro(""); setResultado("");
    let ok = 0;
    const falhas = [];
    for (const { t, p } of escolhidos) {
      try { await aplicarAjuste(p); ok += 1; }
      catch (e) { falhas.push(`${t.d.fornecedor || "nota"}: ${p.item?.nome_lido || ""} (${e.message || e})`); }
    }
    setResultado(`${ok} ajuste${ok === 1 ? "" : "s"} gravado${ok === 1 ? "" : "s"}. As notas que ficaram completas subiram para Prontas.`);
    if (falhas.length) setErro(`Não deu: ${falhas.join("; ")}`);
    setOcupado(null); setRevisando(false); setMarcados({});
    await carregar();
    onMudou && onMudou();
  };
  const corrigirData = (t, nova) => fazer(t.d.id, async () => {
    const { error } = await supabase.from("documentos_compra").update({ data_documento: nova }).eq("id", t.d.id);
    if (error) throw error;
  });

  // ---- tela ----------------------------------------------------------
  const travado = !!ocupado;
  const Linha = ({ t, children, detalhe, corDetalhe }) => (
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "9px 0", borderTop: "1px solid #EFE9DA" }}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 13 }}>
          <b style={{ fontWeight: 700 }}>{t.d.fornecedor || "Fornecedor não identificado"}</b>
          <span style={{ color: CINZA }}> · {brl(t.d.valor_total)} · {dataBR(t.d.data_documento)}</span>
        </div>
        <div style={{ fontSize: 11.5, color: corDetalhe || CINZA, marginTop: 2, lineHeight: 1.5 }}>{detalhe}</div>
      </div>
      {ocupado === t.d.id ? <span style={{ fontSize: 12, color: CINZA }}>Gravando…</span> : children}
    </div>
  );

  return (
    <div style={{ background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, marginBottom: 16 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <div style={{ flex: 1, fontSize: 15, fontWeight: 800, color: ESCURO }}>
          {pendentes.length} nota{pendentes.length === 1 ? "" : "s"} esperando · {brl(total)}
        </div>
        <button onClick={() => setAberto(!aberto)} style={btnLink}>{aberto ? <>esconder <ChevronUp size={13} /></> : <>abrir a triagem <ChevronDown size={13} /></>}</button>
      </div>
      <div style={{ fontSize: 12, color: CINZA, marginTop: 2 }}>
        O painel já leu cada uma. Prontas têm todos os itens com produto, data e preço normais: confirmam com um clique.
      </div>
      {!triagem && !erro && <div style={{ fontSize: 12.5, color: CINZA, marginTop: 10, display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={14} /> Lendo as notas…</div>}
      {triagem && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
          <Contador cor="#2F8F5B" fundo="#E4F2E9" titulo="Prontas" valor={prontas.length} sub="1 clique cada" />
          <Contador cor="#8A6A0F" fundo="#FBF3D9" titulo="Falta pouco" valor={falta.length} sub="1 ou 2 itens" />
          <Contador cor="#A32D2D" fundo="#FCEBEB" titulo="Olhe antes" valor={olhe.length} sub="data, repetida…" />
        </div>
      )}
      {resultado && <div style={{ ...aviso, background: "#E4F2E9", borderColor: "#BFE3CD", color: "#27500A" }}><CheckCircle2 size={15} style={{ flexShrink: 0 }} /> {resultado}</div>}
      {erro && <div style={{ ...aviso }}><AlertTriangle size={15} style={{ flexShrink: 0 }} /> {erro}</div>}

      {aberto && triagem && (
        <>
          {prontas.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={tituloBloco}>Prontas para confirmar</div>
              {prontas.map((t) => {
                const forma = formaDe(t);
                const n = t.itens.length;
                const resumo = t.itens.slice(0, 3).map((v) => `${v.nome_lido}`).join(", ") + (n > 3 ? ` e mais ${n - 3}` : "");
                const pg = !t.jeito ? "forma de pagamento: escolha (fornecedor sem compra anterior)"
                  : t.jeito.forma === "boleto" ? `boleto, vence em ${t.jeito.prazo || 28} dias como da última vez`
                  : `pago em ${(listaFormas.find((f) => f.valor === t.jeito.forma) || {}).rotulo || t.jeito.forma}, como da última vez`;
                return (
                  <Linha key={t.d.id} t={t} detalhe={<>
                    {`${n} ite${n === 1 ? "m" : "ns"}: ${resumo} · ${pg}`}
                    {t.lidas.length > 0 && <div style={{ color: "#2F8F5B" }}>Lido no nome: {t.lidas.join(" · ")}</div>}
                  </>}>
                    <select value={forma} disabled={travado} onChange={(e) => setFormas({ ...formas, [t.d.id]: e.target.value })}
                      style={{ padding: "6px 8px", borderRadius: 8, border: `1px solid ${forma ? "#E8E2D2" : "#E8A0A0"}`, fontSize: 12.5, fontFamily: "inherit", background: "#FFFFFF" }}>
                      <option value="">escolha…</option>
                      {listaFormas.map((f) => <option key={f.valor} value={f.valor}>{f.valor === "boleto" ? "Boleto" : f.rotulo}</option>)}
                    </select>
                    <button disabled={travado || !forma} onClick={() => confirmarUma(t)} style={estilo(btnEscuro, travado || !forma)}>Confirmar</button>
                    <button disabled={travado} onClick={() => onAbrir(t.d)} style={estilo(btnClaro, travado)}>ver</button>
                  </Linha>
                );
              })}
              {prontasComForma.length > 1 && (
                <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, paddingTop: 9, borderTop: "1px solid #EFE9DA" }}>
                  {ocupado === "lote" && <span style={{ fontSize: 12, color: CINZA }}>Confirmando…</span>}
                  <button disabled={travado} onClick={confirmarTodas} style={estilo(btnEscuro, travado)}>
                    Confirmar as {prontasComForma.length} prontas · {brl(prontasComForma.reduce((s, t) => s + (Number(t.d.valor_total) || 0), 0))}
                  </button>
                </div>
              )}
            </div>
          )}

          {falta.length > 0 && (
            <div style={{ marginTop: 14 }}>
              {obvios.length > 1 && (
                <div style={{ border: "1px solid #D9D2BE", borderRadius: 10, padding: "10px 12px", marginBottom: 10 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: ESCURO }}>Resolver os óbvios de uma vez</div>
                      <div style={{ fontSize: 11.5, color: CINZA }}>
                        {(() => {
                          const nNotas = new Set(obvios.map((o) => o.t.d.id)).size;
                          const nF = obvios.filter((o) => o.p.obvio).length, nP = obvios.filter((o) => o.p.insumo).length;
                          const partes = [nF && `${nF} fardo${nF === 1 ? "" : "s"} lido${nF === 1 ? "" : "s"} no nome`, nP && `${nP} palpite${nP === 1 ? "" : "s"} de produto`].filter(Boolean);
                          return `${obvios.length} ajustes em ${nNotas} nota${nNotas === 1 ? "" : "s"}: ${partes.join(", ")}. Você vê a lista antes de gravar.`;
                        })()}
                      </div>
                    </div>
                    {!revisando
                      ? <button disabled={travado} onClick={() => setRevisando(true)} style={estilo(btnEscuro, travado)}>Revisar e aplicar</button>
                      : <button disabled={travado} onClick={() => { setRevisando(false); setMarcados({}); }} style={estilo(btnClaro, travado)}>fechar</button>}
                  </div>
                  {revisando && (
                    <div style={{ marginTop: 8 }}>
                      {obvios.map(({ t, p }) => (
                        <label key={p.chave} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, padding: "5px 0", borderTop: "1px solid #EFE9DA", cursor: "pointer" }}>
                          <input type="checkbox" checked={marcados[p.chave] !== false} disabled={travado}
                            onChange={(e) => setMarcados({ ...marcados, [p.chave]: e.target.checked })} style={{ marginTop: 2 }} />
                          <span><b style={{ fontWeight: 700 }}>{t.d.fornecedor || "Nota"}</b> · {p.texto}</span>
                        </label>
                      ))}
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, alignItems: "center", paddingTop: 8, borderTop: "1px solid #EFE9DA" }}>
                        {ocupado === "lote" && <span style={{ fontSize: 12, color: CINZA }}>Gravando…</span>}
                        <button disabled={travado || !escolhidos.length} onClick={aplicarObvios} style={estilo(btnEscuro, travado || !escolhidos.length)}>
                          Aplicar {escolhidos.length} ajuste{escolhidos.length === 1 ? "" : "s"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <div style={tituloBloco}>Falta pouco</div>
              {falta.map((t) => (
                <Linha key={t.d.id} t={t} corDetalhe="#8A6A0F" detalhe={
                  <div style={{ display: "grid", gap: 4, marginTop: 2 }}>
                    {t.lidas.length > 0 && <div style={{ color: "#2F8F5B" }}>Lido no nome: {t.lidas.join(" · ")}</div>}
                    {t.pendencias.map((p) => (
                      <div key={p.chave} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <span style={{ flex: 1, minWidth: 200 }}>{p.texto}</span>
                        {p.insumo && <button disabled={travado} onClick={() => usarPalpite(t, p)} style={estilo(btnMini, travado)}>Usar: {p.insumo.nome}</button>}
                        {p.converter && <button disabled={travado} onClick={() => usarConversao(t, p)} style={estilo(btnMini, travado)}>{p.rotulo || "Converter a caixa"}</button>}
                        {p.outro && <button disabled={travado} onClick={() => onAbrir(t.d)} style={estilo(btnMiniClaro, travado)}>outro</button>}
                      </div>
                    ))}
                  </div>
                }>
                  <button disabled={travado} onClick={() => onAbrir(t.d)} style={estilo(btnClaro, travado)}>conferir</button>
                </Linha>
              ))}
            </div>
          )}

          {olhe.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={tituloBloco}>Olhe antes</div>
              {olhe.map((t) => {
                const data = t.problemas.find((p) => p.corrigirData);
                const rep = t.problemas.find((p) => p.repetida);
                return (
                  <Linha key={t.d.id} t={t} corDetalhe="#A32D2D" detalhe={[...t.problemas, ...t.pendencias].map((p) => p.texto).join(" · ")}>
                    {data && <button disabled={travado} onClick={() => corrigirData(t, data.corrigirData)} style={estilo(btnEscuro, travado)}>Usar {dataBR(data.corrigirData)}</button>}
                    {rep && rep.repetida.status !== "confirmado" && (
                      <button disabled={travado} onClick={() => { const o = pendentes.find((x) => x.id === rep.repetida.id); if (o) onAbrir(o); }} style={estilo(btnClaro, travado)}>ver a outra</button>
                    )}
                    {rep && <button disabled={travado} onClick={() => onExcluir(t.d)} style={estilo({ ...btnClaro, color: "#A32D2D" }, travado)}>apagar esta</button>}
                    <button disabled={travado} onClick={() => onAbrir(t.d)} style={estilo(btnClaro, travado)}>conferir</button>
                  </Linha>
                );
              })}
            </div>
          )}
          {prontas.length + falta.length + olhe.length > 0 && (
            <div style={{ fontSize: 11.5, color: CINZA, marginTop: 10 }}>
              Confirmou errado? Desfaz pelo Histórico, como qualquer nota: a entrada no estoque e a conta a pagar voltam juntas.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Contador({ cor, fundo, titulo, valor, sub }) {
  return (
    <div style={{ background: fundo, borderRadius: 10, padding: "9px 11px" }}>
      <div style={{ fontSize: 12, color: cor }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: cor, fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      <div style={{ fontSize: 11, color: cor }}>{sub}</div>
    </div>
  );
}

const tituloBloco = { fontSize: 13, fontWeight: 800, color: ESCURO, marginBottom: 2 };
const aviso = { display: "flex", gap: 8, alignItems: "flex-start", background: "#FCEBEB", border: "1px solid #F7C1C1", color: "#A32D2D", borderRadius: 10, padding: "8px 10px", fontSize: 12.5, marginTop: 10 };
const btnBase = { borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
const btnEscuro = { ...btnBase, background: ESCURO, color: "#F3EFE3", border: "1px solid #22231F" };
const btnClaro = { ...btnBase, background: "#FFFFFF", color: ESCURO, border: "1px solid #E8E2D2" };
const btnMini = { ...btnEscuro, padding: "3px 9px", fontSize: 11.5 };
const btnMiniClaro = { ...btnClaro, padding: "3px 9px", fontSize: 11.5 };
const btnLink = { border: "none", background: "none", color: "#8A6A0F", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: 3 };
function estilo(base, travado) { return travado ? { ...base, opacity: 0.4, cursor: "not-allowed" } : base; }

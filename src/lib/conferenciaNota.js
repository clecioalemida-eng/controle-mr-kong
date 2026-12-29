// ===== conferenciaNota.js =====
// A ponte entre o painel e a página de conferência (29/12/2026).
//
// A conferência da nota no painel é a MESMA página que o robô do Telegram
// abre (public/pedido.html). No Telegram ela fala com a Edge Function; no
// painel ela roda por dentro, num iframe, e fala com este arquivo, que usa
// o login de quem está no painel. Assim as duas telas nunca ficam
// diferentes: mudou a página, mudou nos dois lugares.
//
// Nada é gravado enquanto a pessoa edita. Só no "Confirmar e lançar".

import { supabase } from "./supabaseClient";
import { buscarCentrosDespesa, criarCentroDespesa } from "./centrosCusto";
import { esquecerEmbalagens } from "./embalagens";
import { confirmarNota, dataSuspeita, mesSugerido, somarDias } from "./confirmarNota";

const FORMAS_PADRAO = [
  { valor: "pix", rotulo: "Pix" },
  { valor: "debito", rotulo: "Débito" },
  { valor: "credito", rotulo: "Cartão de crédito" },
  { valor: "boleto", rotulo: "Boleto" },
];
// os mesmos tipos do robô e do cadastro de insumos
const TIPOS = [
  { valor: "ingrediente", rotulo: "Ingrediente" },
  { valor: "revenda", rotulo: "Revenda" },
  { valor: "embalagem", rotulo: "Embalagem" },
  { valor: "uso", rotulo: "Uso e limpeza" },
];
const UNIDADES = ["un", "g", "kg", "ml", "l"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const VAZIAS = new Set(["ltda", "me", "epp", "eireli", "sa", "s", "a", "cia", "de", "da", "do", "das", "dos", "e"]);
const chaveForn = (n) => norm(n).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w && !VAZIAS.has(w)).join(" ");
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const certo = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

function mesesEscolhiveis(extra) {
  const [a, m] = hojeSP().split("-").map(Number);
  const lista = [];
  for (let i = -2; i <= 12; i++) {
    const d = new Date(a, m - 1 - i, 1);
    lista.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  if (extra && !lista.includes(extra)) lista.push(extra);
  return lista.sort().reverse().map((v) => {
    const [ano, mes] = v.split("-");
    return { valor: v, rotulo: `${MESES[Number(mes) - 1]} de ${ano}` };
  });
}

// Boleto: o mesmo intervalo do último boleto deste fornecedor; sem
// histórico, 28 dias. É palpite, e a tela diz que é.
async function vencimentoSugerido(documento) {
  const base = documento.data_documento || hojeSP();
  let dias = 28, de = "";
  if (documento.fornecedor_id) {
    const { data } = await supabase.from("contas_pagar")
      .select("data_compra, data_vencimento, fornecedor_nome")
      .eq("fornecedor_id", documento.fornecedor_id).eq("forma_pagamento", "boleto")
      .not("data_compra", "is", null).not("data_vencimento", "is", null)
      .order("data_compra", { ascending: false }).limit(1);
    const u = data?.[0];
    if (u) {
      const d = Math.round((new Date(`${u.data_vencimento}T12:00:00`) - new Date(`${u.data_compra}T12:00:00`)) / 86400000);
      if (d > 0 && d <= 180) { dias = d; de = u.fornecedor_nome || ""; }
    }
  }
  return { data: somarDias(base, dias), aviso: `Sugerido: ${dias} dias depois da nota${de ? `, como no último boleto de ${de}` : ""}. Mude se o boleto disser outra data.` };
}

// Regras antigas de embalagem (tela "Regras de produto"). Só entram se a
// conta melhora: o preço chega mais perto do da última compra e a soma não
// se afasta do total da nota. Aplicada aqui na memória, nunca duas vezes.
function aplicarRegras(itens, regras, precoRef, totalNota) {
  let soma = itens.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0);
  return itens.map((it) => {
    const r = regras.find((x) => norm(x.nome_lido) === norm(it.nome_lido));
    if (!r || it.despesa_centro) return it;
    const insumo = it.insumo_id || r.insumo_id;
    const ref = precoRef[insumo];
    const q = Math.round(it.quantidade * (Number(r.fator_quantidade) || 1) * 1000) / 1000;
    const p = Math.round(it.preco_unitario * (Number(r.fator_preco) || 1) * 1e6) / 1e6;
    if (!insumo || !(ref > 0) || !(p > 0) || !(it.preco_unitario > 0)) return it;
    if (Math.abs(Math.log(p / ref)) >= Math.abs(Math.log(it.preco_unitario / ref))) return it;
    const nova = soma - it.quantidade * it.preco_unitario + q * p;
    if (totalNota > 0 && Math.abs(nova - totalNota) > Math.abs(soma - totalNota) + 0.05) return it;
    soma = nova;
    return { ...it, insumo_id: insumo, quantidade: q, preco_unitario: p, unidade: r.unidade || it.unidade };
  });
}

async function carregarNota(id) {
  const [doc, itens, insumos, sinForn, movs, docsConf, embs, formas, centros, regras, naoInsumo] = await Promise.all([
    supabase.from("documentos_compra").select("*").eq("id", id).maybeSingle().then(certo),
    supabase.from("itens_documento_compra").select("id, nome_lido, quantidade, unidade, preco_unitario, insumo_id, despesa_centro")
      .eq("documento_id", id).order("criado_em").then(certo),
    supabase.from("insumos").select("id, nome, unidade, custo_medio_atual").order("nome").then(certo),
    supabase.from("fornecedores").select("id, nome").order("nome").then(certo),
    supabase.from("movimentacoes_estoque").select("insumo_id, preco_unitario, fornecedor").eq("tipo", "compra")
      .gt("preco_unitario", 0).order("criado_em", { ascending: false }).limit(3000).then(certo),
    supabase.from("documentos_compra").select("fornecedor_id, fornecedor, data_documento").eq("status", "confirmado")
      .order("data_documento", { ascending: false, nullsFirst: false }).limit(1000).then(certo),
    supabase.from("insumo_embalagens").select("insumo_id, nome, quantidade").then((r) => r.data || []),
    supabase.from("listas_opcoes").select("valor, rotulo, ordem").eq("lista", "forma_pagamento").eq("ativo", true).order("ordem").then((r) => r.data || []),
    buscarCentrosDespesa(),
    supabase.from("produto_regras").select("*").then((r) => r.data || []),
    supabase.from("nomes_nao_insumo").select("nome_variante, despesa_centro").then((r) => r.data || []),
  ]);
  if (!doc) throw new Error("Nota não encontrada. Pode ter sido excluída.");

  const embalagens = {};
  embs.forEach((e) => { (embalagens[e.insumo_id] = embalagens[e.insumo_id] || []).push({ nome: e.nome, quantidade: Number(e.quantidade) }); });
  const ultimo = {}, vendidoPor = {};
  movs.forEach((m) => {
    if (!(m.insumo_id in ultimo)) ultimo[m.insumo_id] = Number(m.preco_unitario);
    if (m.fornecedor) (vendidoPor[m.insumo_id] = vendidoPor[m.insumo_id] || new Set()).add(chaveForn(m.fornecedor));
  });
  insumos.forEach((i) => { if (!(i.id in ultimo)) ultimo[i.id] = Number(i.custo_medio_atual) || null; });
  const ultimaCompra = {};
  docsConf.forEach((d) => { [d.fornecedor_id, chaveForn(d.fornecedor)].forEach((k) => { if (k && d.data_documento && !ultimaCompra[k]) ultimaCompra[k] = d.data_documento; }); });

  // nome lido na nota → fornecedor cadastrado
  const nomeForn = sinForn.find((f) => f.id === doc.fornecedor_id)?.nome || doc.fornecedor || "";
  let sugerido = null;
  if (nomeForn && !sinForn.some((f) => norm(f.nome) === norm(nomeForn))) {
    const k = chaveForn(nomeForn);
    const f = k && sinForn.find((x) => chaveForn(x.nome) === k);
    if (f) sugerido = { nome: f.nome, lido: nomeForn };
  }

  // "não é insumo" já ensinado vale para item ainda sem decisão
  const marcados = new Map(naoInsumo.map((n) => [norm(n.nome_variante), n.despesa_centro]));
  const lidos = itens.map((it) => ({
    ...it, quantidade: Number(it.quantidade) || 0, preco_unitario: Number(it.preco_unitario) || 0,
    despesa_centro: it.despesa_centro || (!it.insumo_id && marcados.get(norm(it.nome_lido))) || null,
  }));
  const totalNota = Number(doc.valor_total) || 0;

  // ---- pagamento: o que a própria nota diz vem antes de qualquer palpite
  const listaFormas = (formas.length ? formas : FORMAS_PADRAO).map((f) => ({ valor: f.valor, rotulo: f.valor === "boleto" ? "A prazo / boleto" : f.rotulo }));
  const parcelas = Array.isArray(doc.parcelas) ? doc.parcelas.filter((p) => p && p.vencimento) : [];
  const anexos = Array.isArray(doc.anexos) ? doc.anexos.filter((a) => a && a.path) : [];
  const temBoleto = anexos.some((a) => a.tipo === "boleto");
  const pag = { forma: "pix", pago_em: doc.data_documento || hojeSP(), vencimentos: [], aviso: "", ler_boleto: false };
  if (listaFormas.some((f) => f.valor === doc.forma_pagamento_sugerida)) pag.forma = doc.forma_pagamento_sugerida;
  if (parcelas.length) {
    pag.vencimentos = parcelas.map((p) => String(p.vencimento).slice(0, 10));
    pag.aviso = "Vencimentos escritos na própria nota.";
  } else {
    if (temBoleto) { pag.forma = "boleto"; pag.ler_boleto = true; }
    const v = await vencimentoSugerido(doc);
    pag.vencimentos = [v.data]; pag.aviso = v.aviso;
  }

  const suspeita = dataSuspeita(doc), competencia = mesSugerido(doc);
  return {
    doc: { id: doc.id, fornecedor: nomeForn, data_documento: doc.data_documento, status: doc.status, valor_total: totalNota },
    itens: aplicarRegras(lidos, regras, ultimo, totalNota),
    insumos: insumos.map((i) => ({ id: i.id, nome: i.nome, unidade: i.unidade, preco_ref: ultimo[i.id] || null,
      forns: [...(vendidoPor[i.id] || [])], embalagens: embalagens[i.id] || [] })),
    fornecedores: sinForn.map((f) => ({ id: f.id, nome: f.nome, chave: chaveForn(f.nome), ultima: ultimaCompra[f.id] || ultimaCompra[chaveForn(f.nome)] || null })),
    fornecedor_sugerido: sugerido,
    formas: listaFormas,
    centros,
    tipos: TIPOS,
    hoje: hojeSP(),
    pag,
    painel: {
      competencia, meses: mesesEscolhiveis(competencia),
      aviso_data: suspeita === "futuro" ? `A leitura deu ${dataBR(doc.data_documento)}, que ainda não chegou. Confira a data.`
        : suspeita === "muito antiga" ? `A leitura deu ${dataBR(doc.data_documento)}, muito antiga. Confira a data.`
        : suspeita === "sem data" ? "A leitura não achou a data na nota. Confira." : "",
      tem_original: !!doc.arquivo_path,
      anexos: anexos.map((a) => ({ caminho: a.path, rotulo: { danfe: "DANFE", boleto: "boleto", xml: "XML", pdf: "PDF" }[a.tipo] || "arquivo" })),
    },
  };
}

async function previaUnidade(insumoId) {
  const [ins, fichas, receitas] = await Promise.all([
    supabase.from("insumos").select("estoque_atual").eq("id", insumoId).single().then(certo),
    supabase.from("prato_insumos").select("*", { count: "exact", head: true }).eq("insumo_id", insumoId),
    supabase.from("insumo_composicao").select("*", { count: "exact", head: true }).eq("insumo_filho_id", insumoId),
  ]);
  return { saldo: Number(ins.estoque_atual) || 0, fichas: fichas.count || 0, receitas: receitas.count || 0 };
}

async function acharOuCriarInsumo(nome, unidade, preco, tipo) {
  const lista = certo(await supabase.from("insumos").select("id, nome, unidade"));
  const igual = lista.find((i) => norm(i.nome) === norm(nome));
  if (igual) return igual;
  return certo(await supabase.from("insumos")
    .insert({ nome, unidade: UNIDADES.includes(unidade) ? unidade : "un", custo_medio_atual: preco || null, tipo })
    .select("id, nome, unidade").single());
}

// "Lembrar nas próximas notas": guarda a embalagem no cadastro. Nome já
// usado com outro tamanho ganha o número ("pct" → "pct 12").
async function lembrarEmbalagem(insumoId, { nome, quantidade }) {
  const q = Number(quantidade);
  if (!(q > 0)) return;
  const { data } = await supabase.from("insumo_embalagens").select("nome, quantidade").eq("insumo_id", insumoId);
  if ((data || []).some((e) => Math.abs(Number(e.quantidade) - q) < 0.0005)) return;
  const usado = (n) => (data || []).some((e) => norm(e.nome) === norm(n));
  const final = usado(nome) ? `${nome} ${q.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}` : nome;
  await supabase.from("insumo_embalagens").insert({ insumo_id: insumoId, nome: final, quantidade: q });
  esquecerEmbalagens();
}

// idsNovos: posição na tela → id já gravado. Se o confirmar falhar no meio
// e a pessoa tentar de novo, o item adicionado à mão não entra duas vezes.
async function confirmarPedido(id, c, idsNovos) {
  const doc = certo(await supabase.from("documentos_compra").select("*").eq("id", id).maybeSingle());
  if (!doc) throw new Error("Nota não encontrada.");
  if (doc.status !== "aguardando_confirmacao") throw new Error("Esta nota já foi confirmada.");
  const nomeForn = String(c.fornecedor || "").trim();
  if (!nomeForn) throw new Error("Falta o fornecedor.");
  if (!(c.itens || []).some((i) => !i.remover && i.despesa_centro !== "nao_produto")) {
    throw new Error("Todos os itens estão como \"não é produto\". Escolha para onde vai pelo menos um deles.");
  }

  const forns = certo(await supabase.from("fornecedores").select("id, nome"));
  const fornecedor = forns.find((f) => norm(f.nome) === norm(nomeForn))
    || certo(await supabase.from("fornecedores").insert({ nome: nomeForn }).select("id, nome").single());

  // unidade trocada no cadastro: converte saldo, fichas e receitas no banco
  for (const t of c.trocas || []) {
    const atual = certo(await supabase.from("insumos").select("unidade").eq("id", t.insumo_id).single());
    if (atual.unidade === t.para) continue; // já trocou numa tentativa anterior
    certo(await supabase.rpc("trocar_unidade_insumo", { p_insumo: t.insumo_id, p_nova_unidade: t.para, p_fator: t.fator }));
  }

  const finais = [];
  for (const [k, it] of (c.itens || []).entries()) {
    const itemId = it.id || idsNovos.get(k) || null;
    if (it.remover) {
      if (itemId) certo(await supabase.from("itens_documento_compra").delete().eq("id", itemId).eq("documento_id", id));
      continue;
    }
    let insumoId = it.despesa_centro ? null : it.insumo_id || null;
    let unidade = it.unidade || "un";
    if (!insumoId && !it.despesa_centro) {
      if (!it.novo_nome || !it.novo_tipo) throw new Error(`Item ${k + 1}: escolha o produto.`);
      const ins = await acharOuCriarInsumo(String(it.novo_nome).trim(), unidade, Number(it.preco_unitario), it.novo_tipo);
      if (ins.unidade !== unidade) throw new Error(`Item ${k + 1}: "${ins.nome}" já existe e é contado em ${ins.unidade}. Escolha ele em "Produto do estoque".`);
      insumoId = ins.id; unidade = ins.unidade;
    }
    const linha = {
      nome_lido: String(it.nome_lido || it.novo_nome || "item").trim(),
      quantidade: Number(it.quantidade) || 0, unidade, preco_unitario: Number(it.preco_unitario) || 0,
      insumo_id: insumoId, despesa_centro: it.despesa_centro || null, alerta_preco: false,
    };
    if (itemId) certo(await supabase.from("itens_documento_compra").update(linha).eq("id", itemId).eq("documento_id", id));
    else idsNovos.set(k, certo(await supabase.from("itens_documento_compra").insert({ ...linha, documento_id: id }).select("id").single()).id);
    finais.push(linha);

    // o que a pessoa decidiu ensina a próxima leitura
    if (it.despesa_centro) {
      const { error } = await supabase.from("nomes_nao_insumo").insert({ nome_variante: linha.nome_lido, despesa_centro: it.despesa_centro });
      if (error) await supabase.from("nomes_nao_insumo").update({ despesa_centro: it.despesa_centro }).eq("nome_variante", linha.nome_lido);
    } else {
      await supabase.from("nomes_nao_insumo").delete().eq("nome_variante", linha.nome_lido);
      // nome que apontava para o produto errado passa a apontar para o certo
      await supabase.from("insumo_sinonimos").update({ insumo_id: insumoId }).eq("nome_variante", linha.nome_lido).neq("insumo_id", insumoId);
      if (it.lembrar) await lembrarEmbalagem(insumoId, it.lembrar);
    }
  }

  const data = c.data || null;
  certo(await supabase.from("documentos_compra")
    .update({ fornecedor: fornecedor.nome, fornecedor_id: fornecedor.id, data_documento: data }).eq("id", id));

  // vencimentos: se a nota traz o valor de cada parcela, ele vale; senão, partes iguais
  const vencs = c.forma === "boleto" ? (c.vencimentos || []).filter(Boolean).sort() : [];
  if (c.forma === "boleto" && !vencs.length) throw new Error("A prazo: informe pelo menos um vencimento.");
  const doXml = Array.isArray(doc.parcelas) ? doc.parcelas.filter((p) => p && p.vencimento && Number(p.valor) > 0)
    .sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento))) : [];
  const parcelas = vencs.length > 1
    ? vencs.map((v, i) => ({ vencimento: v, valor: doXml.length === vencs.length ? Number(doXml[i].valor) : 1 }))
    : null;

  const [insumos, centros] = await Promise.all([
    supabase.from("insumos").select("id, nome").then(certo), buscarCentrosDespesa(),
  ]);
  const r = await confirmarNota({
    documento: { ...doc, fornecedor: fornecedor.nome, data_documento: data, parcelas },
    itens: finais, insumos, formaPagamento: c.forma, vencimentoBoleto: vencs[0] || "", pagoEm: c.pago_em || null,
    competencia: c.competencia, fornecedor,
    rotuloDestino: (v) => centros.find((x) => x.valor === v)?.rotulo || v,
  });
  if (r.erro) throw new Error(r.erro);
  return { resultado: {
    fornecedor: fornecedor.nome,
    valor_total: finais.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0),
    entradas_estoque: finais.filter((i) => i.insumo_id).length,
    contas: Array.from({ length: r.contas || 0 }),
  } };
}

// O que a página recebe. onVoltar fecha a conferência.
export function criarPonte(documento, onVoltar) {
  const idsNovos = new Map();
  return {
    chamar: (c) => {
      if (c.acao === "carregar") return carregarNota(documento.id);
      if (c.acao === "previa_unidade") return previaUnidade(c.insumo_id);
      if (c.acao === "confirmar") return confirmarPedido(documento.id, c, idsNovos);
      return Promise.reject(new Error("Ação desconhecida."));
    },
    criarCentro: (nome) => criarCentroDespesa(nome),
    lerBoleto: async () => {
      const { data, error } = await supabase.functions.invoke("ler-boleto", { body: { documento_id: documento.id } });
      if (error || !data?.vencimento) throw new Error(error?.message || "sem data");
      return data.vencimento;
    },
    // endereço temporário da nota escaneada (ou de um anexo do e-mail)
    urlArquivo: async (caminho) => {
      const { data, error } = await supabase.storage.from("notas-fiscais").createSignedUrl(caminho || documento.arquivo_path, 3600);
      if (error || !data?.signedUrl) throw new Error(error?.message || "arquivo não encontrado");
      return data.signedUrl;
    },
    voltar: onVoltar,
  };
}

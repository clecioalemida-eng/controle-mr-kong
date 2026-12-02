// ===== embalagens.js =====
// "Como você compra" (migração 224): cada insumo pode ter embalagens de
// compra — "1 cx = 144 un", "1 fardo = 12 un". O estoque, a ficha e a
// contagem continuam na unidade do insumo; a embalagem só existe na hora
// de lançar a compra, para converter: 1 cx a R$ 79,50 → 144 un a R$ 0,55.
//
// Usado em Insumos (cadastrar), na conferência de Notas e em Compras.

import { supabase } from "./supabaseClient";

// sugestões do campo "nome da embalagem" (dá para digitar outra)
export const NOMES_EMBALAGEM = ["cx", "fardo", "pct", "saco", "galão", "balde", "pote", "bandeja", "dúzia"];

// como cada embalagem costuma aparecer escrita na nota
const NA_NOTA = {
  cx: /\b(CX|CXA|CAIXA)\b/,
  fardo: /\b(FD|FDO|FARDO)\b/,
  pct: /\b(PCT|PCTE|PAC|PACOTE)\b/,
  saco: /\b(SC|SCO|SACO)\b/,
  "galão": /\b(GL|GAL|GALAO|GALÃO)\b/,
  balde: /\b(BD|BALDE)\b/,
  pote: /\b(PT|POTE)\b/,
  bandeja: /\b(BDJ|BJ|BANDEJA)\b/,
  "dúzia": /\b(DZ|DUZIA|DÚZIA)\b/,
};

function semAcento(t) {
  return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// o nome lido na nota diz que veio nessa embalagem?
export function notaFalaDaEmbalagem(nomeLido, nomeEmbalagem) {
  const s = String(nomeLido || "").toUpperCase();
  const chave = Object.keys(NA_NOTA).find((k) => semAcento(k) === semAcento(nomeEmbalagem));
  if (chave) return NA_NOTA[chave].test(s) || NA_NOTA[chave].test(semAcento(s).toUpperCase());
  const n = semAcento(nomeEmbalagem).toUpperCase();
  return n.length >= 2 && new RegExp(`\\b${n.replace(/[^A-Z0-9]/g, "")}\\b`).test(semAcento(s).toUpperCase());
}

// { insumo_id: [{ id, nome, quantidade }] } — null se a migração 224 não rodou
let cache = null;
export async function buscarEmbalagens(forcar = false) {
  if (cache && !forcar) return cache;
  const { data, error } = await supabase.from("insumo_embalagens").select("id, insumo_id, nome, quantidade").order("quantidade");
  if (error) return null;
  const mapa = {};
  (data || []).forEach((e) => { (mapa[e.insumo_id] = mapa[e.insumo_id] || []).push({ ...e, quantidade: Number(e.quantidade) }); });
  cache = mapa;
  return mapa;
}
export function esquecerEmbalagens() { cache = null; }

// 1 cx a R$ 79,50 → { quantidade: 144, preco: 0.5521 }
export function converter(quantidade, preco, embalagem) {
  const n = Number(embalagem?.quantidade) || 1;
  return {
    quantidade: Math.round((Number(quantidade) || 0) * n * 1000) / 1000,
    preco: Math.round(((Number(preco) || 0) / n) * 10000) / 10000,
  };
}

// a embalagem que provavelmente veio: a que o nome da nota cita; senão,
// se o preço por unidade está muito acima do custo, a menor que faz o
// preço voltar para perto do custo.
export function embalagemProvavel(embalagens, nomeLido, preco, custo) {
  if (!embalagens || !embalagens.length) return null;
  const c = Number(custo) || 0, p = Number(preco) || 0;
  // preço já parece ser o da unidade: já foi convertido (ou veio solto)
  if (c > 0 && p > 0 && p <= c * 2.5) return null;
  const citada = embalagens.find((e) => notaFalaDaEmbalagem(nomeLido, e.nome));
  if (citada) return { embalagem: citada, motivo: "nome" };
  if (c > 0 && p > c * 3) {
    const melhor = [...embalagens].sort((a, b) => Math.abs(p / a.quantidade - c) - Math.abs(p / b.quantidade - c))[0];
    if (melhor && p / melhor.quantidade < c * 2.5) return { embalagem: melhor, motivo: "preco" };
  }
  return null;
}

export function textoEmbalagem(e, unidade) {
  const q = Number(e.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  return `1 ${e.nome} = ${q} ${unidade}`;
}

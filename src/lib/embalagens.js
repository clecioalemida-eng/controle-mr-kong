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

// ---- embalagem lida no próprio nome da nota --------------------------
// Para quando o insumo ainda não tem embalagem cadastrada: o nome já diz.
//   "Fanta 12x350ml" (insumo em un)      → fardo de 12
//   "BATATA CX 12,5KG" (insumo em kg)    → cx de 12,5 kg
//   "COMPOSTO 1 KG" (insumo em kg)       → 1 kg por unidade
//   "COPO C/50", "GUARDANAPO 50UN"       → 50 un
// Devolve { nome, quantidade, texto } ou null se o nome não diz nada útil.

const FAMILIA = { kg: ["kg", 1], g: ["kg", 0.001], l: ["l", 1], ml: ["l", 0.001] };
function unidadeDoTexto(u) {
  const s = String(u || "").toUpperCase();
  if (/^KGS?$/.test(s)) return "kg";
  if (/^(G|GR|GRS)$/.test(s)) return "g";
  if (/^(L|LT|LTS)$/.test(s)) return "l";
  if (s === "ML") return "ml";
  return null;
}
// quanto de "de" cabe em 1 "para" (kg→g = 1000); null se não são da mesma família
function fatorUnidade(de, para) {
  const a = FAMILIA[de], b = FAMILIA[para];
  if (!a || !b || a[0] !== b[0]) return null;
  return a[1] / b[1];
}
function numero(t) { return Number(String(t).replace(",", ".")); }
function fmt(n) { return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }); }

export function embalagemPeloNome(nomeLido, unidadeInsumo) {
  const s = semAcento(nomeLido).toUpperCase();
  const u = String(unidadeInsumo || "").toLowerCase();
  const contavel = !FAMILIA[u];
  const tipo = /\b(CX|CXA|CAIXA)\b/.test(s) ? "cx" : /\b(PCT|PCTE|PAC|PACOTE)\b/.test(s) ? "pct" : null;

  let n = null, tam = null, uTam = null;
  // "12x350ml", "24 X 330ML", "6x1L"
  const mx = s.match(/(\d+)\s*X\s*(\d+(?:[.,]\d+)?)\s*(KGS?|GRS?|G|LTS?|L|ML)?(?![A-Z])/);
  if (mx) {
    n = Number(mx[1]);
    if (mx[3]) { tam = numero(mx[2]); uTam = unidadeDoTexto(mx[3]); }
    else if (/^\d+$/.test(mx[2])) n = n * Number(mx[2]);   // "20X50" de copo: 20 pacotes de 50 = 1000
  }
  if (!n) {
    const mc = s.match(/\bC\s*\/\s*(\d+)(?![\d.,])/)                                  // C/12
      || s.match(/\b(\d+)\s*(?:UN|UND|UNID|UNIDS|UNIDADES)\b/)                      // 12UN
      || s.match(/\b(?:CX|CXA|FD|FDO|FARDO|PCT|PACOTE)\s*(?:C\s*\/\s*)?(\d+)(?![\d.,]|\s*(?:KG|G\b|GR|L\b|LT|ML))/); // FD 6
    if (mc) n = Number(mc[1]);
  }
  if (tam == null) {
    const mt = s.match(/(\d+(?:[.,]\d+)?)\s*(KGS?|GRS?|G|LTS?|L|ML)(?![A-Z])/);
    if (mt) { tam = numero(mt[1]); uTam = unidadeDoTexto(mt[2]); }
  }

  if (contavel) {
    if (!n || n < 2 || n > 1000) return null;
    const nome = tipo || "fardo";
    return { nome, quantidade: n, texto: `${nome} de ${n}` };
  }
  // insumo em kg/g/l/ml: precisa do tamanho escrito
  const f = tam && uTam ? fatorUnidade(uTam, u) : null;
  if (!f) return null;
  const q = Math.round((n && n > 1 ? n : 1) * tam * f * 1000) / 1000;
  if (!(q > 0)) return null;
  const nome = tipo || (n && n > 1 ? "fardo" : "pct");
  return { nome, quantidade: q, texto: n && n > 1 ? `${nome} de ${n} × ${fmt(tam)} ${uTam}` : `${nome} de ${fmt(q)} ${u}` };
}

// Sem nada no nome: o preço dá a pista. R$ 24,90 por "un" de açúcar que
// custa R$ 4,98/kg → parece pacote de 5 kg. Só tamanhos comuns, e só
// quando a conta fecha perto (15%). Nunca é aplicado sem clique.
const TAMANHOS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 24, 25, 30, 48, 50, 100];
export function embalagemPeloPreco(preco, custo, unidadeInsumo, unidadeDiferente) {
  const p = Number(preco) || 0, c = Number(custo) || 0;
  if (!(p > 0 && c > 0)) return null;
  const f = p / c;
  const u = String(unidadeInsumo || "").toLowerCase();
  if (unidadeDiferente && f >= 0.85 && f <= 1.15) return { nome: "pct", quantidade: 1, texto: `1 por ${u}` };
  const melhor = TAMANHOS.map((t) => ({ t, d: Math.abs(f / t - 1) })).sort((a, b) => a.d - b.d)[0];
  if (!melhor || melhor.d > 0.15) return null;
  const nome = FAMILIA[u] ? "pct" : "fardo";
  return { nome, quantidade: melhor.t, texto: `${nome} de ${fmt(melhor.t)} ${u}` };
}

// grava "1 fardo = 12 un" no insumo, se ainda não tem uma do mesmo tamanho.
// Nome repetido com outro tamanho vira "fardo 24". Erro aqui não trava nada.
export async function guardarEmbalagem(insumoId, nome, quantidade, existentes) {
  const q = Number(quantidade) || 0;
  if (!insumoId || !(q > 0) || q === 1) return;
  const lista = existentes || [];
  if (lista.some((e) => Math.abs(Number(e.quantidade) - q) < 0.0005)) return;
  const usado = lista.some((e) => semAcento(e.nome) === semAcento(nome));
  const final = usado ? `${nome} ${fmt(q)}` : nome;
  const { error } = await supabase.from("insumo_embalagens").insert({ insumo_id: insumoId, nome: final, quantidade: q });
  if (!error) { lista.push({ insumo_id: insumoId, nome: final, quantidade: q }); cache = null; }
}

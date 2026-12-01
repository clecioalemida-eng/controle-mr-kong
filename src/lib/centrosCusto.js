// ===== centrosCusto.js =====
// Os destinos de "não é estoque": os centros de custo do Contas a pagar,
// que se editam em DRE → Listas → Centros de custo (tabela listas_opcoes),
// menos "Insumos" (esse é o estoque), mais "Não é produto" (desconto, Pix,
// linha de pagamento: só acerta o total da nota).
//
// Usado pela fila "Arrumar o cadastro" e pelo "Não é insumo" da
// conferência de notas, para os dois mostrarem a mesma lista (migração 200).

import { supabase } from "./supabaseClient";

// mesmo padrão do ContasPagar.jsx, usado se a lista do banco estiver vazia
const PADRAO = [
  { valor: "pessoas", rotulo: "Pessoas" },
  { valor: "utensilios", rotulo: "Utensílios" },
  { valor: "manutencao", rotulo: "Consertos e manutenção" },
  { valor: "imobilizado", rotulo: "Imobilizado" },
  { valor: "ocupacao", rotulo: "Ocupação" },
  { valor: "utilidades", rotulo: "Utilidades" },
  { valor: "impostos", rotulo: "Impostos e taxas" },
  { valor: "marketing", rotulo: "Marketing e vendas" },
  { valor: "administrativo", rotulo: "Administrativo" },
];
const NAO_PRODUTO = { valor: "nao_produto", rotulo: "Não é produto" };

// exemplo curto ao lado de cada centro conhecido
export const AJUDA_CENTRO = {
  pessoas: "entregador, freela, refeição da equipe",
  utensilios: "pegador, panela, limpeza",
  manutencao: "peça, técnico, conserto",
  imobilizado: "fritadeira, freezer, chapa",
  ocupacao: "aluguel, condomínio",
  utilidades: "energia, água, gás, internet",
  impostos: "guias, taxas",
  marketing: "anúncio, panfleto, brinde",
  administrativo: "bloco de recibo, papelaria, sistema",
  nao_produto: "desconto, Pix, taxa da nota",
};

let cache = null;
export async function buscarCentrosDespesa() {
  if (cache) return cache;
  const { data, error } = await supabase
    .from("listas_opcoes").select("valor, rotulo, ordem")
    .eq("lista", "centro_custo").eq("ativo", true).order("ordem");
  const base = !error && data && data.length ? data : PADRAO;
  cache = [...base.filter((c) => c.valor !== "insumos" && c.valor !== "nao_produto"), NAO_PRODUTO];
  return cache;
}
export const CENTROS_DESPESA_PADRAO = [...PADRAO, NAO_PRODUTO];

// mesma regra do DRE → Listas para montar a chave a partir do nome
export function chaveCentro(texto) {
  return String(texto || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

// "+ Criar novo centro": grava na lista de centros de custo do DRE → Listas
// (listas_opcoes) e devolve { centro, lista }. Se já existir um centro com
// esse nome, mesmo com outra grafia ou desativado, usa o que existe (e
// reativa) em vez de duplicar.
export async function criarCentroDespesa(nome) {
  const rotulo = String(nome || "").trim().replace(/\s+/g, " ");
  const valor = chaveCentro(rotulo);
  if (rotulo.length < 3 || !valor) throw new Error("Dê um nome ao centro de custo.");
  if (valor === "insumos") throw new Error("Insumos é o estoque. Escolha outro nome.");
  if (valor === "nao_produto") return { centro: NAO_PRODUTO, lista: await buscarCentrosDespesa() };

  const { data: existentes, error: e1 } = await supabase
    .from("listas_opcoes").select("id, valor, rotulo, ordem, ativo").eq("lista", "centro_custo");
  if (e1) throw new Error(e1.message);
  const igual = (existentes || []).find((c) => c.valor === valor || chaveCentro(c.rotulo) === valor);

  let centro;
  if (igual) {
    if (!igual.ativo) {
      const { error } = await supabase.from("listas_opcoes").update({ ativo: true }).eq("id", igual.id);
      if (error) throw new Error(semPermissao(error));
    }
    centro = { valor: igual.valor, rotulo: igual.rotulo };
  } else {
    const ordem = Math.max(0, ...(existentes || []).map((c) => Number(c.ordem) || 0)) + 1;
    const { error } = await supabase.from("listas_opcoes")
      .insert({ lista: "centro_custo", valor, rotulo, ordem, ativo: true });
    if (error) throw new Error(semPermissao(error));
    centro = { valor, rotulo };
  }
  cache = null;
  return { centro, lista: await buscarCentrosDespesa() };
}

function semPermissao(error) {
  const m = error?.message || "";
  if (/row-level security|permission denied|42501/i.test(m)) {
    return "Seu acesso não deixa criar centro de custo. Peça a quem cuida do Financeiro (DRE → Listas).";
  }
  if (/duplicate key|23505/i.test(m)) return "Já existe um centro com esse nome. Feche e abra o menu de novo.";
  return m;
}

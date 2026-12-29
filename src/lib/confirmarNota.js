// ===== confirmarNota.js =====
// Confirmar uma nota: o que acontece quando a conferência termina.
//
// Morava dentro da tela de Conferência (NotasFiscais.jsx). Saiu para cá em
// 05/12/2026, quando a triagem das notas pendentes ganhou o botão
// "Confirmar" direto da lista: as duas telas chamam ESTA função, para não
// existirem duas versões do confirmar, cada uma esquecendo uma coisa.
//
// O que ela faz, na ordem:
//   1. uma entrada no estoque (movimentacoes_estoque, tipo "compra") por
//      item ligado a um insumo — o custo é atualizado pelo gatilho do banco
//      (migração 152), não aqui;
//   2. o nome lido vira apelido do insumo, se for diferente do nome dele;
//   3. a nota fica "confirmado", com o valor somado dos itens;
//   4. uma linha em Contas a Pagar por centro de custo (estoque, limpeza…):
//      boleto entra pendente, com vencimento; o resto entra pago.
//      Nota que chegou por e-mail com o XML (migração 258) traz as
//      parcelas do boleto: aí cada centro vira uma linha POR PARCELA, cada
//      uma com o seu vencimento, repartida na proporção do valor da parcela.
//
// As travas (item sem produto, unidade diferente, valor implausível) ficam
// em quem chama: cada tela mostra o motivo do jeito dela.

import { supabase } from "./supabaseClient";

function round2(n) { return Math.round((n || 0) * 100) / 100; }
function hojeISO() { return new Date().toISOString().slice(0, 10); }

// Como a nota se reparte no financeiro: um grupo para o estoque, um por
// centro de custo do que não é insumo. "Não é produto" (desconto, Pix) não
// é grupo — o valor dele vai junto com o maior grupo.
export function reparticaoDe(itens) {
  const grupos = {};
  let semGrupo = 0;
  for (const it of itens || []) {
    const v = (it.quantidade || 0) * (it.preco_unitario || 0);
    const chave = it.despesa_centro || (it.insumo_id ? "insumos" : null);
    if (!chave) continue;
    if (chave === "nao_produto") { semGrupo += v; continue; }
    grupos[chave] = (grupos[chave] || 0) + v;
  }
  const lista = Object.entries(grupos).map(([centro, valor]) => ({ centro, valor }))
    .sort((a, b) => (a.centro === "insumos" ? -1 : b.centro === "insumos" ? 1 : b.valor - a.valor));
  return { lista, semGrupo };
}

// Data lida x entrada: futuro não existe, e mais de 120 dias antes da
// entrada merece conferência. (A mesma regra da tela de Notas.)
export function dataSuspeita(documento) {
  if (!documento) return null;
  const nota = documento.data_documento;
  if (!nota) return "sem data";
  const hoje = hojeISO();
  if (String(nota) > hoje) return "futuro";
  const entrada = String(documento.criado_em || hoje).slice(0, 10);
  const limite = new Date(entrada + "T12:00:00Z");
  limite.setUTCDate(limite.getUTCDate() - 120);
  if (String(nota) < limite.toISOString().slice(0, 10)) return "muito antiga";
  return null;
}

function mesDe(d) {
  if (!d) return "";
  const s = String(d).slice(0, 7);
  return /^\d{4}-\d{2}$/.test(s) ? s : "";
}
// O mês da despesa: o da nota; se a data é suspeita, o da entrada.
export function mesSugerido(documento) {
  if (!documento) return "";
  const base = dataSuspeita(documento) ? documento.criado_em : documento.data_documento;
  return mesDe(base) || mesDe(documento.criado_em);
}

export function somarDias(iso, dias) {
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const x = new Date(a, m - 1, d);
  x.setDate(x.getDate() + dias);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

// documento: a linha de documentos_compra
// itens: as linhas de itens_documento_compra JÁ gravadas como devem entrar
// insumos: [{ id, nome }] — para saber se o nome lido vira apelido
// fornecedor: { id, nome }
// pagoEm: dia em que pagou (só quando não é boleto; vazio = dia da nota)
// competencia: "2026-11" (mês da despesa)
// rotuloDestino: (centro) => rótulo, para a descrição da conta
// Devolve { ok: true } ou { erro: "mensagem" }.
export async function confirmarNota({ documento, itens, insumos, formaPagamento, vencimentoBoleto, pagoEm, competencia, fornecedor, rotuloDestino = (c) => c }) {
  const { data: userData } = await supabase.auth.getUser();
  const reparticao = reparticaoDe(itens);
  // Não é insumo: não entra no estoque nem ensina apelido. O valor vai
  // para Contas a Pagar, no centro de custo escolhido, logo abaixo.
  const doEstoque = itens.filter((it) => it.insumo_id);
  // Tudo num insert só: ou entram todos os itens, ou nenhum. Um a um, um
  // erro no meio deixava meia nota no estoque e a segunda tentativa
  // repetia o que já tinha entrado.
  if (doEstoque.length > 0) {
    const { error: errMov } = await supabase.from("movimentacoes_estoque").insert(doEstoque.map((item) => ({
      insumo_id: item.insumo_id,
      tipo: "compra",
      quantidade: item.quantidade,
      preco_unitario: item.preco_unitario,
      fornecedor: documento.fornecedor || null,
      forma_pagamento: formaPagamento,
      documento_compra_id: documento.id,
      criado_por: userData?.user?.id,
    })));
    if (errMov) return { erro: errMov.message };
  }
  for (const item of doEstoque) {
    // aprende o apelido, se o nome lido for diferente do nome do insumo
    const insumoVinculado = (insumos || []).find((i) => i.id === item.insumo_id);
    if (insumoVinculado && insumoVinculado.nome.trim().toLowerCase() !== String(item.nome_lido || "").trim().toLowerCase()) {
      await supabase.from("insumo_sinonimos").insert({ nome_variante: item.nome_lido, insumo_id: item.insumo_id }).select();
    }
  }
  // O valor do cabeçalho passa a ser a soma dos itens conferidos.
  const valorConferido = round2(itens.reduce((s, it) => s + it.quantidade * it.preco_unitario, 0));
  const { error: errDoc } = await supabase.from("documentos_compra").update({
    status: "confirmado",
    confirmado_em: new Date().toISOString(),
    valor_total: valorConferido,
  }).eq("id", documento.id);
  if (errDoc) return { erro: `Os itens entraram no estoque, mas a nota não ficou como confirmada: ${errDoc.message}. Não confirme de novo; avise quem cuida do painel.` };
  // Toda nota confirmada vira registro em Contas a Pagar — paga ou a pagar.
  const ehBoleto = formaPagamento === "boleto";
  const dataDaNota = documento.data_documento || hojeISO();
  const vencimento = ehBoleto ? (vencimentoBoleto || dataDaNota) : (pagoEm || dataDaNota);
  const nomeForn = fornecedor?.nome || "fornecedor não identificado";
  const maiorIdx = reparticao.lista.reduce((m, g, i, arr) => (g.valor > arr[m].valor ? i : m), 0);
  // Parcelas do XML (só para boleto, e só se houver mais de uma — com uma
  // só vale o vencimento escolhido na tela).
  const parcelas = ehBoleto && Array.isArray(documento.parcelas)
    ? documento.parcelas.filter((p) => p && p.vencimento && Number(p.valor) > 0)
    : [];
  const somaParcelas = parcelas.reduce((s, p) => s + Number(p.valor), 0);
  const fatias = parcelas.length > 1 && somaParcelas > 0
    ? parcelas.map((p, n) => ({ vencimento: p.vencimento, parte: Number(p.valor) / somaParcelas, rotulo: ` · parcela ${n + 1}/${parcelas.length}` }))
    : [{ vencimento, parte: 1, rotulo: "" }];
  const linhas = reparticao.lista.flatMap((g, i) => {
    const valorGrupo = round2(g.valor + (i === maiorIdx ? reparticao.semGrupo : 0));
    let restante = valorGrupo;
    return fatias.map((f, n) => {
      // a última parcela leva o arredondamento, para o total bater no centavo
      const valor = n === fatias.length - 1 ? round2(restante) : round2(valorGrupo * f.parte);
      restante = round2(restante - valor);
      return {
        documento_compra_id: documento.id,
        fornecedor_id: fornecedor?.id || null,
        fornecedor_nome: fornecedor?.nome || null,
        descricao: (g.centro === "insumos"
          ? `Nota fiscal — ${nomeForn}`
          : `Nota fiscal — ${nomeForn} · ${rotuloDestino(g.centro)}`) + f.rotulo,
        valor_total: valor,
        valor_pago: ehBoleto ? 0 : valor,
        status: ehBoleto ? "pendente" : "pago",
        forma_pagamento: formaPagamento,
        categoria: "compra",
        centro_custo: g.centro,
        data_compra: documento.data_documento || hojeISO(),
        data_vencimento: f.vencimento,
        // Sempre dia 1: 20/08 e 31/08 são o mesmo agosto.
        competencia: competencia ? `${competencia}-01` : null,
        criado_por: userData?.user?.id,
      };
    });
  });
  if (linhas.length > 0) {
    const { error } = await supabase.from("contas_pagar").insert(linhas);
    if (error) return { erro: `A nota entrou no estoque, mas a conta a pagar não foi criada: ${error.message}` };
  }
  return { ok: true, contas: linhas.length };
}

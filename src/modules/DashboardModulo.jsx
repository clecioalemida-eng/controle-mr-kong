// ===== DashboardModulo.jsx =====
// Mora dentro do Comercial, em três abas: "Previsão e custos", "Produtos"
// e "Operação" (prop `secao`). O endereço antigo #dashboard abre o
// Comercial já em "Previsão e custos" (ver App.jsx).
// O Dashboard.jsx do repositório não é usado.
import React, { useState, useRef } from "react";
import { AlertTriangle, Loader2, RefreshCw, TrendingUp, TrendingDown, Trophy, Layers } from "lucide-react";
import { supabase, extrairErroFuncao } from "../lib/supabaseClient";
import PainelOperacao from "./PainelOperacao";
import { SeletorLinha, useLinhasProduto } from "./SeletorLinha";

function brl(v) { return (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function round2(n) { return Math.round((n || 0) * 100) / 100; }
function ehFimDeSemana(data) { const dia = data.getDay(); return dia === 0 || dia === 5 || dia === 6; }
function diasNoMes(ano, mesIndex0) { return new Date(ano, mesIndex0 + 1, 0).getDate(); }

// Data no fuso local (America/Sao_Paulo), NUNCA via toISOString().
// toISOString() converte pra UTC e, como estamos em UTC-3, depois das 21h
// ele já devolve o dia seguinte — o que fazia o Dashboard contar um dia a
// mais no "realizado do mês".
function ymd(d) {
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}
function somarDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); }

const JANELA_DIAS = 90;       // histórico usado nas médias e no comparativo
// Pra comparar os 3 meses anteriores nos MESMOS dias e ainda mostrar o mês
// fechado de cada um, precisa chegar ao dia 1 de tres meses atras — o que
// passa de 90 dias em qualquer data. Esta janela maior vale SO pra leitura
// do historico: o aviso de "dias faltando no cache" continua olhando os 90,
// senao a tela passaria a cobrar sincronizacao de dia antigo que nao
// interessa a ninguem.
const JANELA_HISTORICO = 135;
const TAMANHO_FATIA = 4;      // dias por chamada da Edge Function
const SEGUNDOS_POR_DIA = 25;  // estimativa: histórico + detalhe de cada pedido
const PAUSA_ENTRE_FATIAS = 20000;   // 20s — a função já espera 12s entre dias
const PAUSA_APOS_LIMITE = 75000;    // se o CardápioWeb reclamar, espera mais

// Padrão, usado enquanto os rótulos não chegam do banco (ou se a
// migração 080 ainda não rodou). A lista de verdade fica em
// `listas_opcoes` e é editada em DRE → Listas.
const CENTRO_CUSTO_PADRAO = {
  pessoas: "Pessoas", insumos: "Insumos", utensilios: "Utensílios", manutencao: "Consertos e manutenção",
  imobilizado: "Imobilizado", ocupacao: "Ocupação", utilidades: "Utilidades", impostos: "Impostos e taxas",
  marketing: "Marketing e vendas", administrativo: "Administrativo",
};

// Piso pro ranking de crescimento e queda: produto que custa menos que
// isso fica de fora. Bala, bombom e refrigerante sobem e descem muito em
// percentual sem mover o caixa — sem esse piso, uma bala que vendeu 10
// no mês passado e 30 nesse vira "+200%" e empurra pra fora da lista o
// combo que cresceu de verdade. O preço é o MÉDIO praticado nos dois
// períodos, não o de tabela: pega também o item que ainda não está no
// cadastro de pratos.
const PISO_PRECO = 9;
// Mesma lista de Fichas técnicas. Fica repetida de propósito: são dois
// módulos independentes, e um importar o outro só por causa de um array
// amarraria as duas telas por nada.
// A lista de linhas vem de SeletorLinha.jsx (as de sempre + as que já
// estão nos pratos + as criadas pelo "+ Nova linha…").
// Palavras que não ajudam a reconhecer um produto renomeado — aparecem em
// meio cardápio e casariam qualquer coisa com qualquer coisa.
// Como o banco chama a fatia dos produtos que ainda nao tem linha. E o
// rotulo que aparece no quadro — e agora tambem o gancho: e nessa linha
// que o botao de preencher mora, porque e ali que a pessoa procura.
const ROTULO_SEM_LINHA = "Sem linha definida";
// "sem linha" pode chegar como vazio (se algum dia a consulta mudar) ou
// como o rótulo. As duas formas significam a mesma coisa.
function semLinhaDefinida(linha) {
  const t = String(linha || "").trim().toLowerCase();
  return t === "" || t === ROTULO_SEM_LINHA.toLowerCase();
}
// Palavras que não ajudam a reconhecer um produto renomeado — aparecem em
// meio cardápio e casariam qualquer coisa com qualquer coisa.
const PALAVRAS_VAZIAS = new Set(["com", "sem", "de", "da", "do", "e", "ml", "gr", "kg", "un", "und"]);
function palavrasDoNome(nome) {
  return String(nome || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !PALAVRAS_VAZIAS.has(t));
}
// Quanto dois nomes se parecem, de 0 a 1. Serve pra desconfiar de
// renomeação: "Fritas pequena" some e "Batata frita pequena" aparece no
// mesmo período — provavelmente é o mesmo produto com nome novo, e não
// uma queda de 100% seguida de um lançamento.
// Ordens da lista completa. Produto sem base de comparação (não vendeu no
// período anterior) não tem percentual — nas duas ordens por variação ele
// vai pro fim, em vez de fingir 0% e se misturar com quem ficou parado.
const ORDENS_LISTA = [
  { chave: "maior_venda",       rotulo: "Maior venda" },
  { chave: "menor_venda",       rotulo: "Menor venda" },
  { chave: "maior_crescimento", rotulo: "Maior crescimento" },
  { chave: "maior_queda",       rotulo: "Maior queda" },
];
function ordenarLista(lista, ordem) {
  const copia = [...lista];
  const pctDe = (p) => variacao(p.valor_atual, p.valor_ant);
  if (ordem === "menor_venda") return copia.sort((a, b) => a.valor_atual - b.valor_atual);
  if (ordem === "maior_crescimento" || ordem === "maior_queda") {
    const semBase = copia.filter((p) => pctDe(p) == null).sort((a, b) => b.valor_atual - a.valor_atual);
    const comBase = copia.filter((p) => pctDe(p) != null);
    comBase.sort((a, b) => ordem === "maior_queda" ? pctDe(a) - pctDe(b) : pctDe(b) - pctDe(a));
    return [...comBase, ...semBase];
  }
  return copia.sort((a, b) => b.valor_atual - a.valor_atual);
}
function parecenca(a, b) {
  const pa = palavrasDoNome(a);
  const pb = palavrasDoNome(b);
  if (pa.length === 0 || pb.length === 0) return 0;
  const setB = new Set(pb);
  const comuns = pa.filter((t) => setB.has(t)).length;
  return comuns / Math.min(pa.length, pb.length);
}
const QUANTOS_NO_RANKING = 5;

// Janela de comparação. "mes" casa com o bloco semana a semana que já
// existe na tela: do dia 1 até hoje, contra os mesmos dias do mês
// passado. As outras duas terminam ONTEM, porque o dia de hoje ainda
// não fechou no CardápioWeb.
function janelas(modo) {
  const hoje = new Date();
  if (modo === "mes") {
    const iniAnt = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    const ultimoDiaAnt = diasNoMes(iniAnt.getFullYear(), iniAnt.getMonth());
    return {
      ini: new Date(hoje.getFullYear(), hoje.getMonth(), 1),
      fim: hoje,
      iniAnt,
      fimAnt: new Date(iniAnt.getFullYear(), iniAnt.getMonth(), Math.min(hoje.getDate(), ultimoDiaAnt)),
      titulo: "Mês atual até hoje",
      comparado: "mesmos dias do mês passado",
    };
  }
  const n = modo === "7" ? 7 : 30;
  return {
    ini: somarDias(hoje, -n),
    fim: somarDias(hoje, -1),
    iniAnt: somarDias(hoje, -2 * n),
    fimAnt: somarDias(hoje, -n - 1),
    titulo: `Últimos ${n} dias`,
    comparado: `os ${n} dias anteriores`,
  };
}

function variacao(atual, anterior) {
  if (!anterior || anterior <= 0) return null;
  return ((atual - anterior) / anterior) * 100;
}

// Dashboard: junta previsão de faturamento (resto do mês, mês seguinte,
// comparativo semana a semana vs mês anterior) com os custos do Plano
// de Contas (o que já foi lançado nesse mês + a média histórica dos
// meses anteriores pro que falta), pra chegar num lucro previsto.
//
// O faturamento vem da tabela `vendas_diarias` (cache), populada pela
// Edge Function `sincronizar-vendas-diarias` — que roda sozinha todo dia
// às 4h via pg_cron. NÃO chama mais o CardápioWeb ao vivo: 90 dias de
// histórico estouravam o limite de 5 consultas/minuto.
export default function Dashboard({ secao = "custos" }) {
  const [LINHAS_PRODUTO, lembrarLinha] = useLinhasProduto();
  const [carregando, setCarregando] = useState(true);
  const [recalculando, setRecalculando] = useState(false);
  const [erro, setErro] = useState("");
  const [faturamento, setFaturamento] = useState(null);
  const [custos, setCustos] = useState(null);
  const [cache, setCache] = useState(null); // { total, ultimoDia, atualizadoEm, faltando }
  const [sincronizando, setSincronizando] = useState(false);
  const [progresso, setProgresso] = useState(null); // { fatia, totalFatias, diasFeitos, totalDias, de, ate }
  const cancelarRef = useRef(false);
  const [periodo, setPeriodo] = useState("mes");   // mes | 30 | 7
  const [produtos, setProdutos] = useState(null);  // linhas de desempenho_produtos
  // Cadastro de pratos, só pra conseguir gravar a linha daqui. O
  // desempenho_produtos devolve o NOME do prato, não o id — então o
  // casamento é por nome, que é de onde o nome veio.
  const [pratosCadastro, setPratosCadastro] = useState([]);

  // A lista da "Sem linha definida" já abre aberta: é o quadro do topo da
  // aba Produtos, e quem chega nela quase sempre veio para preencher.
  const [abrirSemLinha, setAbrirSemLinha] = useState(true);
  const [salvandoLinha, setSalvandoLinha] = useState(null);
  const [erroLinha, setErroLinha] = useState("");
  const [linhas, setLinhas] = useState(null);      // linhas de desempenho_linhas
  const [cobertura, setCobertura] = useState(null);
  const [erroProdutos, setErroProdutos] = useState("");
  const [verTodos, setVerTodos] = useState(false);
  const [ordemLista, setOrdemLista] = useState("maior_venda");
  const [centroLabel, setCentroLabel] = useState(CENTRO_CUSTO_PADRAO);
  const [cmv, setCmv] = useState(null); // { cmv, receita_com_ficha, receita_sem_ficha }

  // Os nomes dos centros de custo agora são editáveis (DRE → Listas).
  // Se um centro novo aparecer aqui sem rótulo, cai no próprio código —
  // feio, mas nunca some da tela.
  React.useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("listas_opcoes").select("valor, rotulo")
        .eq("lista", "centro_custo").eq("ativo", true);
      if (data && data.length > 0) {
        setCentroLabel({ ...CENTRO_CUSTO_PADRAO, ...Object.fromEntries(data.map((c) => [c.valor, c.rotulo])) });
      }
    })();
  }, []);

  // ------------------------------------------------------------------
  // Custos (Plano de Contas) — igual ao que já existia
  // ------------------------------------------------------------------
  const buscarCustos = React.useCallback(async () => {
    const { data } = await supabase.from("contas_pagar").select("valor_total, data_vencimento, centro_custo, categoria");
    const hoje = new Date();
    const anoMesAtual = ymd(hoje).slice(0, 7);
    // já lançado esse mês (por vencimento) — o que já sabemos que vem
    const jaLancadoMes = (data || []).filter((c) => c.data_vencimento?.startsWith(anoMesAtual));
    const totalJaLancado = jaLancadoMes.reduce((s, c) => s + (c.valor_total || 0), 0);
    const porCentroCusto = {};
    jaLancadoMes.forEach((c) => {
      const chave = c.centro_custo || "sem_centro";
      porCentroCusto[chave] = (porCentroCusto[chave] || 0) + (c.valor_total || 0);
    });
    // média histórica dos meses anteriores, por centro de custo — só
    // pra estimar o que ainda não foi lançado esse mês (ex.: conta de
    // luz que só chega dia 20)
    const porMesPorCentro = {};
    (data || []).forEach((c) => {
      if (!c.data_vencimento || c.data_vencimento.startsWith(anoMesAtual)) return;
      const mes = c.data_vencimento.slice(0, 7);
      const chave = c.centro_custo || "sem_centro";
      if (!porMesPorCentro[mes]) porMesPorCentro[mes] = {};
      porMesPorCentro[mes][chave] = (porMesPorCentro[mes][chave] || 0) + (c.valor_total || 0);
    });
    const mesesHistorico = Object.keys(porMesPorCentro);
    const mediaMensalPorCentro = {};
    mesesHistorico.forEach((mes) => {
      Object.entries(porMesPorCentro[mes]).forEach(([centro, valor]) => {
        if (!mediaMensalPorCentro[centro]) mediaMensalPorCentro[centro] = [];
        mediaMensalPorCentro[centro].push(valor);
      });
    });
    const mediaPorCentro = {};
    Object.entries(mediaMensalPorCentro).forEach(([centro, valores]) => {
      mediaPorCentro[centro] = round2(valores.reduce((s, v) => s + v, 0) / valores.length);
    });
    // previsto do mês = o que já foi lançado + a média histórica dos
    // centros que ainda não tiveram nada lançado esse mês (evita somar
    // duas vezes um centro que já lançou)
    let totalPrevisto = totalJaLancado;
    Object.entries(mediaPorCentro).forEach(([centro, media]) => {
      if (!(centro in porCentroCusto)) totalPrevisto += media;
    });
    setCustos({ totalJaLancado, totalPrevisto, porCentroCusto, mediaPorCentro });
  }, []);

  // Custo dos ingredientes do mês até hoje, pela ficha técnica de cada
  // prato vendido. É a mesma função que o DRE usa — não inventei conta
  // nova, pra os dois números nunca discordarem.
  const buscarCmv = React.useCallback(async () => {
    const hoje = new Date();
    const ini = `${ymd(hoje).slice(0, 7)}-01`;
    const { data, error } = await supabase.rpc("dre_cmv_periodo", { p_inicio: ini, p_fim: ymd(hoje) });
    if (error || !data?.[0]) { setCmv(null); return; }
    setCmv(data[0]);
  }, []);

  // ------------------------------------------------------------------
  // Desempenho por linha e por produto
  //
  // Vem do detalhe dos pedidos (`pedidos_cache`), não do total diário —
  // é a única fonte que sabe QUAL item foi vendido. Três funções do
  // banco, chamadas de uma vez só pra não pesar no celular.
  // ------------------------------------------------------------------
  const buscarProdutos = React.useCallback(async (modo) => {
    const j = janelas(modo);
    const args = { p_inicio: ymd(j.ini), p_fim: ymd(j.fim), p_inicio_ant: ymd(j.iniAnt), p_fim_ant: ymd(j.fimAnt) };
    const [rProd, rLinhas, rCob] = await Promise.all([
      supabase.rpc("desempenho_produtos", args),
      supabase.rpc("desempenho_linhas", args),
      supabase.rpc("cobertura_produtos", { p_inicio: args.p_inicio, p_fim: args.p_fim }),
    ]);
    const falha = rProd.error || rLinhas.error || rCob.error;
    if (falha) {
      setErroProdutos(
        /does not exist|não existe|schema cache/i.test(falha.message || "")
          ? "O desempenho por produto ainda não foi instalado no banco — falta rodar a migração 079."
          : falha.message
      );
      setProdutos(null); setLinhas(null); setCobertura(null);
      return;
    }
    setErroProdutos("");
    {
      const { data: pr } = await supabase.from("pratos").select("id, nome, linha_produto, ativo");
      setPratosCadastro(pr || []);
    }
    setProdutos((rProd.data || []).map((l) => ({
      ...l,
      qtd_atual: Number(l.qtd_atual) || 0,
      valor_atual: Number(l.valor_atual) || 0,
      qtd_ant: Number(l.qtd_ant) || 0,
      valor_ant: Number(l.valor_ant) || 0,
      preco_medio: Number(l.preco_medio) || 0,
      // Migracao 105: diz se o CardapioWeb mandou esse item COM codigo ou
      // sem. E o que separa "prato que falta cadastrar" de "prato que o
      // Importar so acha pelo nome".
      sem_codigo: !!l.sem_codigo,
      // Migracao 106: true quando o casamento veio de um apelido que
      // VOCE ensinou, e nao do palpite automatico.
      ensinado: !!l.ensinado,
    })));
    setLinhas((rLinhas.data || []).map((l) => ({
      ...l,
      valor_atual: Number(l.valor_atual) || 0,
      valor_ant: Number(l.valor_ant) || 0,
      qtd_atual: Number(l.qtd_atual) || 0,
    })));
    setCobertura((rCob.data && rCob.data[0]) || null);
  }, []);

  // ------------------------------------------------------------------
  // Cache de vendas — um select simples, sem chamada externa
  // ------------------------------------------------------------------
  const listaDaJanela = React.useCallback(() => {
    // do dia (hoje - 90) até ONTEM. Hoje fica de fora porque o dia ainda
    // não fechou no CardápioWeb.
    const hoje = new Date();
    const dias = [];
    for (let i = JANELA_DIAS; i >= 1; i--) dias.push(ymd(somarDias(hoje, -i)));
    return dias;
  }, []);

  const buscarCache = React.useCallback(async () => {
    const dias = listaDaJanela();
    const inicioHistorico = ymd(somarDias(new Date(), -JANELA_HISTORICO));
    const { data, error } = await supabase
      .from("vendas_diarias")
      .select("dia, faturamento_bruto, atualizado_em")
      .gte("dia", inicioHistorico)
      .lte("dia", dias[dias.length - 1])
      .order("dia", { ascending: true });
    if (error) { setErro(error.message); return null; }
    const diasCache = data || [];
    const presentes = new Set(diasCache.map((l) => l.dia));
    // De proposito so os 90: o historico extra serve pro comparativo de
    // meses, nao pra cobrar sincronizacao.
    const faltando = dias.filter((d) => !presentes.has(d));
    const dentroDaJanela = diasCache.filter((l) => presentes.has(l.dia) && l.dia >= dias[0]);
    let atualizadoEm = null;
    diasCache.forEach((l) => {
      if (l.atualizado_em && (!atualizadoEm || l.atualizado_em > atualizadoEm)) atualizadoEm = l.atualizado_em;
    });
    setCache({
      total: dentroDaJanela.length,
      ultimoDia: diasCache.length ? diasCache[diasCache.length - 1].dia : null,
      atualizadoEm,
      faltando,
    });
    return diasCache;
  }, [listaDaJanela]);

  // ------------------------------------------------------------------
  // Toda a matemática de previsão — idêntica à versão anterior, só que
  // alimentada pelo cache em vez da resposta do CardápioWeb
  // ------------------------------------------------------------------
  const calcularFaturamento = React.useCallback((diasCache) => {
    if (!diasCache || diasCache.length === 0) { setFaturamento(null); return; }
    const hoje = new Date();
    const porDia = {};
    diasCache.forEach((l) => { porDia[l.dia] = Number(l.faturamento_bruto) || 0; });

    // médias de dia útil e fim de semana, últimos 30 dias
    let somaUtil = 0, nUtil = 0, somaFds = 0, nFds = 0;
    for (let i = 1; i <= 30; i++) {
      const d = somarDias(hoje, -i);
      const chave = ymd(d);
      if (!(chave in porDia)) continue; // dia sem cache não entra na média
      const valor = porDia[chave];
      if (ehFimDeSemana(d)) { somaFds += valor; nFds++; } else { somaUtil += valor; nUtil++; }
    }
    const mediaUtil = nUtil > 0 ? somaUtil / nUtil : 0;
    const mediaFds = nFds > 0 ? somaFds / nFds : 0;

    // mês atual: realizado até hoje + previsto pros dias que faltam.
    // O cache vai só até ONTEM (o dia de hoje ainda não fechou no
    // CardápioWeb), então hoje entra como PREVISTO, não como realizado —
    // senão o dia sumiria da conta, não entrando em nenhum dos dois.
    const anoAtual = hoje.getFullYear(), mesAtual = hoje.getMonth();
    const totalDiasMes = diasNoMes(anoAtual, mesAtual);
    const temHojeNoCache = ymd(hoje) in porDia;
    let realizadoMes = 0;
    for (let dia = 1; dia <= hoje.getDate(); dia++) {
      const chave = `${anoAtual}-${String(mesAtual + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
      realizadoMes += porDia[chave] || 0;
    }
    let previstoRestoMes = 0;
    for (let dia = hoje.getDate() + (temHojeNoCache ? 1 : 0); dia <= totalDiasMes; dia++) {
      const d = new Date(anoAtual, mesAtual, dia);
      previstoRestoMes += ehFimDeSemana(d) ? mediaFds : mediaUtil;
    }
    // mês seguinte inteiro, só com a média (não tem realizado ainda)
    const proxMesIndex = mesAtual + 1, proxAno = proxMesIndex > 11 ? anoAtual + 1 : anoAtual, proxMesNorm = proxMesIndex % 12;
    const diasProxMes = diasNoMes(proxAno, proxMesNorm);
    let previstoProxMes = 0;
    for (let dia = 1; dia <= diasProxMes; dia++) {
      const d = new Date(proxAno, proxMesNorm, dia);
      previstoProxMes += ehFimDeSemana(d) ? mediaFds : mediaUtil;
    }
    // comparativo semana a semana: mês atual (até hoje) vs mesmas
    // semanas do mês anterior — semana = blocos de 7 dias corridos do
    // mês (1-7, 8-14, 15-21, 22-28, 29+)
    const mesAnteriorIndex = mesAtual - 1, anoAnterior = mesAnteriorIndex < 0 ? anoAtual - 1 : anoAtual, mesAnteriorNorm = (mesAnteriorIndex + 12) % 12;
    const semanas = [];
    for (let semana = 0; semana < 5; semana++) {
      const diaIni = semana * 7 + 1;
      const diaFimAtual = Math.min(diaIni + 6, totalDiasMes);
      if (diaIni > totalDiasMes) break;
      let somaAtual = 0;
      for (let dia = diaIni; dia <= Math.min(diaFimAtual, hoje.getDate()); dia++) {
        const chave = `${anoAtual}-${String(mesAtual + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        somaAtual += porDia[chave] || 0;
      }
      const diasNoMesAnterior = diasNoMes(anoAnterior, mesAnteriorNorm);
      const diaFimAnterior = Math.min(diaIni + 6, diasNoMesAnterior);
      let somaAnterior = 0;
      for (let dia = diaIni; dia <= diaFimAnterior; dia++) {
        const chave = `${anoAnterior}-${String(mesAnteriorNorm + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        somaAnterior += porDia[chave] || 0;
      }
      if (somaAtual === 0 && somaAnterior === 0 && diaIni > hoje.getDate()) continue;
      semanas.push({ label: `Semana ${semana + 1}`, atual: round2(somaAtual), anterior: round2(somaAnterior) });
    }
    // ------------------------------------------------------------------
    // Os 3 meses anteriores, nos MESMOS dias
    //
    // Comparar "agosto ate hoje" com "julho inteiro" e a armadilha classica:
    // no dia 10 voce sempre parece estar afundando, e no dia 30 sempre
    // parece estar voando. Aqui cada mes anterior e cortado no mesmo dia do
    // mes em que estamos — 1 a 31 contra 1 a 31.
    //
    // Quando o mes anterior tem menos dias que hoje (hoje e 31, junho tem
    // 30), a janela dele encolhe pro que existe e a tela DIZ isso. Comparar
    // 31 dias com 30 calados e mentir 3% pra baixo todo mes de 31.
    //
    // O mes fechado vem junto, menor: e a outra pergunta que se faz olhando
    // isso ("quanto deu o mes inteiro?"), e ter que abrir outra tela pra
    // responder e o que faz ninguem olhar.
    // ------------------------------------------------------------------
    const NOMES_MES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho",
                       "Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
    const somaDoMes = (ano, mes, diaIni, diaFim) => {
      let soma = 0;
      let comDado = 0;
      for (let dia = diaIni; dia <= diaFim; dia++) {
        const chave = `${ano}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
        if (chave in porDia) { soma += porDia[chave]; comDado += 1; }
      }
      return { soma, comDado };
    };

    const diaDeCorte = hoje.getDate();
    const meses = [];
    for (let atras = 1; atras <= 3; atras++) {
      const idx = mesAtual - atras;
      const ano = idx < 0 ? anoAtual - 1 : anoAtual;
      const mes = (idx + 12) % 12;
      const totalDias = diasNoMes(ano, mes);
      // o mes anterior pode ser mais curto que o dia de hoje
      const corte = Math.min(diaDeCorte, totalDias);
      const mesmos = somaDoMes(ano, mes, 1, corte);
      const fechado = somaDoMes(ano, mes, 1, totalDias);
      // Mes sem nenhum dia no cache nao entra: linha zerada parece queda de
      // 100% e nao e queda nenhuma, e falta de dado.
      if (mesmos.comDado === 0) continue;
      meses.push({
        label: `${NOMES_MES[mes]}${ano !== anoAtual ? ` ${ano}` : ""}`,
        ate: round2(mesmos.soma),
        diasComparados: corte,
        diasComDado: mesmos.comDado,
        cortadoPorSerCurto: corte < diaDeCorte,
        fechado: round2(fechado.soma),
        fechadoCompleto: fechado.comDado === totalDias,
      });
    }

    setFaturamento({
      mesAtualLabel: NOMES_MES[mesAtual],
      diaDeCorte,
      meses,
      realizadoMes: round2(realizadoMes),
      previstoRestoMes: round2(previstoRestoMes),
      totalMes: round2(realizadoMes + previstoRestoMes),
      previstoProxMes: round2(previstoProxMes),
      mediaUtil: round2(mediaUtil),
      mediaFds: round2(mediaFds),
      diasNaMedia: nUtil + nFds,
      semanas,
    });
  }, []);

  const atualizar = async () => {
    setRecalculando(true);
    setErro("");
    const dias = await buscarCache();
    calcularFaturamento(dias);
    await Promise.all([buscarCustos(), buscarProdutos(periodo), buscarCmv()]);
    setRecalculando(false);
  };

  // ------------------------------------------------------------------
  // Carga inicial do histórico — fatiada, com pausa, e retomável
  // ------------------------------------------------------------------
  const popularHistorico = async () => {
    setErro("");
    cancelarRef.current = false;
    setSincronizando(true);

    const dias = listaDaJanela();
    // relê o cache na hora, pra não trabalhar em cima de estado velho
    const diasCache = await buscarCache();
    const presentes = new Set((diasCache || []).map((l) => l.dia));

    // fatias de dias corridos; pula inteira a fatia que já está toda no cache
    const fatias = [];
    for (let i = 0; i < dias.length; i += TAMANHO_FATIA) {
      const bloco = dias.slice(i, i + TAMANHO_FATIA);
      if (bloco.every((d) => presentes.has(d))) continue;
      fatias.push(bloco);
    }

    if (fatias.length === 0) {
      setSincronizando(false);
      setProgresso(null);
      await atualizar();
      return;
    }

    const totalDias = fatias.reduce((s, f) => s + f.length, 0);
    let diasFeitos = 0;

    for (let i = 0; i < fatias.length; i++) {
      if (cancelarRef.current) break;
      const bloco = fatias[i];
      const de = bloco[0], ate = bloco[bloco.length - 1];
      setProgresso({ fatia: i + 1, totalFatias: fatias.length, diasFeitos, totalDias, de, ate });

      let tentativas = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data, error } = await supabase.functions.invoke("sincronizar-vendas-diarias", {
          body: { data_inicio: de, data_fim: ate },
        });
        let msg = "";
        if (error) msg = await extrairErroFuncao(error);
        else if (data?.error) msg = data.error;
        if (!msg) break;

        const ehLimite = /limit|429|consultas por minuto|rate/i.test(msg);
        if (ehLimite && tentativas < 2) {
          tentativas++;
          setProgresso({ fatia: i + 1, totalFatias: fatias.length, diasFeitos, totalDias, de, ate, esperando: true });
          await esperar(PAUSA_APOS_LIMITE);
          if (cancelarRef.current) break;
          continue;
        }
        setErro(`${msg} — parou em ${de}. Clique de novo em "Continuar carga" que ele retoma daqui.`);
        setSincronizando(false);
        setProgresso(null);
        await atualizar();
        return;
      }

      if (cancelarRef.current) break;
      diasFeitos += bloco.length;
      setProgresso({ fatia: i + 1, totalFatias: fatias.length, diasFeitos, totalDias, de, ate });
      if (i < fatias.length - 1) await esperar(PAUSA_ENTRE_FATIAS);
    }

    setSincronizando(false);
    setProgresso(null);
    if (cancelarRef.current) setErro("Carga interrompida. Os dias já baixados ficaram salvos — clique em \"Continuar carga\" quando quiser retomar.");
    await atualizar();
  };

  React.useEffect(() => {
    (async () => {
      setCarregando(true);
      const [dias] = await Promise.all([buscarCache(), buscarCustos(), buscarCmv()]);
      calcularFaturamento(dias);
      setCarregando(false);
    })();
  }, [buscarCache, buscarCustos, buscarCmv, calcularFaturamento]);

  // troca de período recarrega só a parte de produtos
  React.useEffect(() => { buscarProdutos(periodo); }, [buscarProdutos, periodo]);

  const lucroPrevisto = faturamento && custos ? round2(faturamento.totalMes - custos.totalPrevisto) : null;

  // Margem de contribuição projetada = faturamento previsto menos o que
  // esse faturamento vai consumir de ingrediente.
  //
  // A taxa vem do mix REAL do mês — o que você de fato vendeu —, não da
  // média das margens do cardápio. Um mês puxado por hambúrguer tem uma
  // taxa diferente de um puxado por bebida, e assim o número acompanha.
  //
  // Divide por `receita_com_ficha`, não pela receita toda: prato sem
  // ficha entra com custo zero e derrubaria a taxa artificialmente.
  const projecao = React.useMemo(() => {
    if (!faturamento || !cmv) return null;
    const comFicha = Number(cmv.receita_com_ficha) || 0;
    const semFicha = Number(cmv.receita_sem_ficha) || 0;
    const receita = comFicha + semFicha;
    if (comFicha <= 0) return null;
    const taxa = (Number(cmv.cmv) || 0) / comFicha;
    const cmvPrevisto = round2(faturamento.totalMes * taxa);
    return {
      taxa: taxa * 100,
      cmvPrevisto,
      margem: round2(faturamento.totalMes - cmvPrevisto),
      margemPct: faturamento.totalMes > 0 ? ((faturamento.totalMes - cmvPrevisto) / faturamento.totalMes) * 100 : 0,
      cobertura: receita > 0 ? (comFicha / receita) * 100 : 0,
      semFicha,
    };
  }, [faturamento, cmv]);

  // Rankings de produto. Tudo derivado da mesma lista que veio do banco,
  // então os números do topo e das variações nunca discordam entre si.
  const ranking = React.useMemo(() => {
    if (!produtos || produtos.length === 0) return null;
    const total = produtos.reduce((s, p) => s + p.valor_atual, 0);
    const vendidos = produtos.filter((p) => p.valor_atual > 0);
    const maiores = [...vendidos].sort((a, b) => b.valor_atual - a.valor_atual).slice(0, QUANTOS_NO_RANKING);
    // só entra na variação o produto acima do piso de preço E que tenha
    // vendido no período anterior — sem base anterior não existe % de
    // variação, só entrada nova (que tem quadro próprio logo abaixo)
    const comparaveis = produtos
      .filter((p) => p.preco_medio > PISO_PRECO && p.valor_ant > 0)
      .map((p) => ({ ...p, pct: variacao(p.valor_atual, p.valor_ant), delta: round2(p.valor_atual - p.valor_ant) }));
    const crescimentos = comparaveis.filter((p) => p.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, QUANTOS_NO_RANKING);
    // Vender ZERO não é queda — é sumiço, e sumiço quase sempre é item
    // tirado do cardápio ou renomeado, não produto perdendo espaço. Se
    // entrasse aqui, ocupava as cinco vagas com −100% e escondia a queda
    // de verdade: o produto que continua vendendo, só que menos.
    const quedas = comparaveis
      .filter((p) => p.pct < 0 && p.valor_atual > 0)
      .sort((a, b) => a.pct - b.pct).slice(0, QUANTOS_NO_RANKING);
    const novos = produtos
      .filter((p) => p.valor_ant === 0 && p.valor_atual > 0 && p.preco_medio > PISO_PRECO)
      .sort((a, b) => b.valor_atual - a.valor_atual);
    // Quem vendia e parou. Fica em quadro próprio, e cada um tenta achar
    // entre os que ENTRARAM no período alguém com nome parecido — que é
    // o sinal de renomeação.
    const sumiram = comparaveis
      .filter((p) => p.valor_atual === 0)
      .map((p) => {
        let melhor = null;
        for (const n of novos) {
          const forca = parecenca(p.produto, n.produto);
          if (forca >= 0.5 && (!melhor || forca > melhor.forca)) melhor = { produto: n.produto, forca };
        }
        return { ...p, provavelRenome: melhor };
      })
      .sort((a, b) => b.valor_ant - a.valor_ant);
    return { total, maiores, crescimentos, quedas, novos, vendidos, sumiram };
  }, [produtos]);

  // Quem está segurando o quadro "Por linha de produto".
  //
  // Dois casos que o aviso antigo embolava num só: produto FORA DO
  // CADASTRO (vendeu e não achei prato com aquele código — escolher linha
  // não resolve, não existe prato pra receber) e prato SEM LINHA (existe,
  // está casado, só falta o campo). Só o segundo tem seletor.
  const semLinhaDetalhe = React.useMemo(() => {
    if (!produtos) return [];
    const porNome = new Map();
    const repetidos = new Set();
    pratosCadastro.forEach((p) => {
      if (porNome.has(p.nome)) repetidos.add(p.nome);
      porNome.set(p.nome, p);
    });
    return produtos
      // O banco NUNCA devolve linha vazia: desempenho_produtos faz
      // coalesce(linha, 'Sem linha definida'). Eu filtrava por vazio, a
      // lista dava sempre zero, e o botão nunca aparecia — o dado estava
      // certo e a pergunta é que estava errada. Compara pelo rótulo, que
      // é o que existe de verdade.
      .filter((p) => p.valor_atual > 0 && semLinhaDefinida(p.linha))
      .map((p) => {
        const prato = p.no_cadastro && !repetidos.has(p.produto) ? porNome.get(p.produto) : null;
        return { ...p, pratoId: prato?.id || null };
      })
      .sort((a, b) => b.valor_atual - a.valor_atual);
  }, [produtos, pratosCadastro]);

  // Os que nem prato tem. Sao esses — e so esses — que o Importar
  // resolve; para o resto o seletor de linha ja basta.
  // Os pratos do cadastro em ordem alfabetica, pro seletor de "e qual
  // prato meu?". Inativo fica de fora: ele foi juntado em outro e
  // apontar pra ele devolveria a venda pro prato morto.
  const pratosOrdenados = React.useMemo(
    () => [...pratosCadastro]
      .filter((p) => p.ativo !== false)
      .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR")),
    [pratosCadastro]
  );

  // ------------------------------------------------------------------
  // Abrir a linha pra ver quem esta dentro dela
  //
  // A linha resume, e resumo esconde. "Bebidas +43,3%" pode ser refri
  // voando e cerveja afundando ao mesmo tempo, e as duas noticias se
  // cancelam no total — voce ve um numero calmo em cima de duas coisas
  // que precisam de decisao. Abrir a linha e o unico jeito de saber
  // QUEM fez o numero.
  //
  // Nao precisa de nada novo do banco: o `desempenho_produtos` ja traz
  // periodo atual e anterior de cada produto. Era so nunca ter sido
  // mostrado agrupado.
  // ------------------------------------------------------------------
  const [linhaAberta, setLinhaAberta] = useState(null);
  const [produtoAberto, setProdutoAberto] = useState(null);

  const produtosPorLinha = React.useMemo(() => {
    const m = new Map();
    (produtos || []).forEach((p) => {
      const k = String(p.linha || "").trim();
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(p);
    });
    // Ordenado pelo faturamento de agora: quem sustenta a linha aparece
    // primeiro, e o que sumiu cai pro fim — que e onde ele incomoda.
    m.forEach((lista) => lista.sort((a, b) => b.valor_atual - a.valor_atual));
    return m;
  }, [produtos]);

  const foraDoCadastro = React.useMemo(
    () => semLinhaDetalhe.filter((p) => !p.pratoId),
    [semLinhaDetalhe]
  );

  const salvarLinhaDoProduto = async (item, linha) => {
    if (!item.pratoId || !linha) return;
    setSalvandoLinha(item.produto);
    setErroLinha("");
    const { error } = await supabase.from("pratos").update({ linha_produto: linha }).eq("id", item.pratoId);
    setSalvandoLinha(null);
    if (error) { setErroLinha(error.message); return; }
    // Recarrega o desempenho: a linha nova muda o quadro de cima, e ver o
    // número andar é o que diz que valeu a pena preencher.
    await buscarProdutos(periodo);
  };

  // ------------------------------------------------------------------
  // "Esse item vendido e qual prato meu?"
  //
  // Antes este botao mandava o CardapioWeb criar o prato. Foi assim que
  // nasceram os irmaos: "Coca Cola Zero 350 Ml" do lado do "Coca Cola
  // Zero" que ja existia — nomes diferentes pra regra de casamento, o
  // mesmo refrigerante na vida real. E irmao racha a venda e a ficha em
  // dois, entao o CMV passa a contar metade do custo.
  //
  // A regra agora e a que voce estabeleceu: o CardapioWeb da venda e
  // preco, o cadastro e seu. Aqui voce aponta o prato uma vez e o
  // sistema nunca mais pergunta — a proxima venda com esse nome ja
  // chega casada.
  // ------------------------------------------------------------------
  const [ensinando, setEnsinando] = useState(null);
  // Itens fora do cadastro em que a pessoa disse "já tenho esse prato":
  // nesses, o seletor volta a ser "É qual prato meu?" em vez de linha.
  const [jaTenhoPrato, setJaTenhoPrato] = useState(() => new Set());
  // Recado verde depois de gravar ("Coca Ls zero entrou em Bebidas").
  const [recadoLinha, setRecadoLinha] = useState("");

  // ------------------------------------------------------------------
  // Revenda: só escolher a linha
  //
  // Coca lata, água, cerveja: o CardápioWeb vende, mas não existe prato no
  // cadastro, porque revenda não tem ficha técnica. Sem prato não havia
  // onde gravar a linha, e o item ficava preso na "Sem linha definida".
  // Agora, escolher a linha cria o item no cadastro (nome e preço da
  // venda, migração 203: criar_prato_do_vendido), grava a linha e ensina
  // o nome — a próxima venda já chega na linha certa.
  // Sem ficha, o item entra na margem com custo zero, como já entrava.
  // ------------------------------------------------------------------
  const criarRevendaNaLinha = async (item, linha) => {
    if (!linha) return;
    setSalvandoLinha(item.produto);
    setErroLinha(""); setRecadoLinha("");
    const preco = item.qtd_atual > 0 ? item.valor_atual / item.qtd_atual : (item.preco_medio || 0);
    const { data: novoId, error } = await supabase.rpc("criar_prato_do_vendido", {
      p_nome: item.produto,
      p_item_id: null,
      p_preco: round2(preco),
    });
    if (error || !novoId) {
      setSalvandoLinha(null);
      setErroLinha(
        /does not exist|schema cache/i.test(error?.message || "")
          ? "Falta rodar a migração 203 no banco."
          : (error?.message || "Não deu para criar o item no cadastro.")
      );
      return;
    }
    const { error: e2 } = await supabase.from("pratos").update({ linha_produto: linha }).eq("id", novoId);
    setSalvandoLinha(null);
    if (e2) { setErroLinha(`O item entrou no cadastro, mas a linha não gravou: ${e2.message}`); return; }
    setRecadoLinha(`“${item.produto}” entrou em ${linha}.`);
    await buscarProdutos(periodo);
  };

  const ensinarPrato = async (item, pratoId) => {
    if (!pratoId) return;
    setEnsinando(item.produto);
    setErroLinha("");
    const { error } = await supabase.rpc("ensinar_apelido_de_prato", {
      p_nome_lido: item.produto,
      p_prato: pratoId,
      p_item_id: null,
    });
    setEnsinando(null);
    if (error) {
      setErroLinha(
        /does not exist|schema cache/i.test(error.message || "")
          ? "Falta rodar a migração 106 no banco."
          : error.message
      );
      return;
    }
    // Recarrega: a venda salta pro prato certo na hora. Ver o número
    // mudar de lugar é a prova de que a lição pegou.
    await buscarProdutos(periodo);
  };

  const janela = janelas(periodo);
  const semPedidos = cobertura && Number(cobertura.dias_com_pedido) === 0;
  const faltando = cache?.faltando?.length || 0;
  const cacheVazio = !cache || cache.total === 0;
  const cacheParcial = !cacheVazio && faltando > 0;
  const pct = progresso && progresso.totalDias > 0 ? Math.round((progresso.diasFeitos / progresso.totalDias) * 100) : 0;

  function dataHoraCurta(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // ==================================================================
  // Desenho
  //
  // Esta tela não tem mais moldura própria: ela mora dentro do Comercial,
  // em três abas, e o Comercial diz qual parte mostrar (`secao`):
  //   • "custos"   → Previsão e custos: entra, sai, sobra, margem, mês a mês
  //   • "produtos" → linhas de produto, "Sem linha definida" e ranking
  //   • "operacao" → o PainelOperacao, sem mudança
  // O Comercial mantém o MESMO Dashboard montado entre as três abas: trocar
  // de aba não recarrega nada e não interrompe a carga do histórico.
  // ==================================================================
  if (secao === "operacao") return <PainelOperacao />;

  const corVar = (p) => (p == null ? "#8A8778" : p >= 0 ? "#2F8F5B" : "#C4432B");
  const txtVar = (p, casas = 1) => (p == null ? "—" : `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(casas).replace(".", ",")}%`);

  // Carga do histórico em andamento: aparece nas duas abas, para ninguém
  // achar que ela parou só porque trocou de aba.
  const cartaoCarga = sincronizando && progresso && (
    <div style={{ ...cardStyle, marginBottom: 14 }}>
      <div style={labelStyle}>Carregando histórico</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: "#22231F" }}>Fatia {progresso.fatia} de {progresso.totalFatias}</div>
      <div style={barraStyle}><div style={{ ...barraFillStyle, width: `${pct}%` }} /></div>
      <div style={notaStyle}>
        {progresso.diasFeitos} de {progresso.totalDias} dias · buscando {progresso.de} a {progresso.ate}
      </div>
      {progresso.esperando && (
        <div style={{ ...notaStyle, color: "#7A6A1E", marginTop: 4 }}>
          O CardápioWeb pediu pra esperar — aguardando pra tentar essa fatia de novo.
        </div>
      )}
      <div style={{ ...notaStyle, marginTop: 6 }}>
        Pausa de {PAUSA_ENTRE_FATIAS / 1000}s entre fatias, pra respeitar o limite de 5 consultas/min. Pode trocar de aba ou ir fazer outra coisa.
      </div>
      <button onClick={() => { cancelarRef.current = true; }} style={{ ...btnGhost, width: "100%", marginTop: 10 }}>Interromper</button>
    </div>
  );

  const avisoErro = erro && (
    <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div style={{ fontSize: 13 }}>{erro}</div></div>
  );

  const botaoAtualizar = !sincronizando && (
    <button onClick={atualizar} disabled={recalculando} style={{ ...btnGhost, width: "100%", display: "flex", justifyContent: "center", alignItems: "center", gap: 6, marginTop: 16 }}>
      {recalculando ? <Loader2 size={14} /> : <RefreshCw size={14} />} Atualizar
    </button>
  );

  // ------------------------------------------------------------------
  // Aba "Produtos"
  // ------------------------------------------------------------------
  if (secao === "produtos") {
    const linhasSemAFaltar = (linhas || []).filter((l) => !semLinhaDefinida(l.linha));
    const fatiaSemLinha = (linhas || []).find((l) => semLinhaDefinida(l.linha));
    return (
      <div>
        {cartaoCarga}
        {avisoErro}

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
          <span style={{ fontSize: 12.5, color: "#5C5A4E", marginRight: 2 }}>Período</span>
          {[["mes", "Mês atual"], ["30", "Últimos 30 dias"], ["7", "Últimos 7 dias"]].map(([k, rot]) => (
            <button key={k} onClick={() => { setPeriodo(k); setVerTodos(false); }} style={chipStyle(periodo === k)}>{rot}</button>
          ))}
        </div>
        <div style={{ ...notaStyle, marginBottom: 12 }}>{janela.titulo} contra {janela.comparado}.</div>

        {carregando ? (
          <div style={{ fontSize: 13, color: "#8A8778" }}>Carregando…</div>
        ) : erroProdutos ? (
          <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div style={{ fontSize: 13 }}>{erroProdutos}</div></div>
        ) : semPedidos ? (
          <div style={avisoStyle}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 13 }}>
              O detalhe dos pedidos desse período ainda não foi baixado. O faturamento total vem do resumo diário, que não sabe qual item foi vendido — por isso esta aba fica vazia.
            </div>
          </div>
        ) : (
          <>
            {/* ----------------------------------------------------------
                "Sem linha definida" no topo da aba.
                É aqui que se tira Coca Ls, X Salada de Frango e companhia
                da fatia sem linha. Antes o botão morava no meio do quadro
                de linhas, lá embaixo; agora é a primeira coisa da aba, e
                o quadro some sozinho quando não sobra nenhum produto.
                ---------------------------------------------------------- */}
            {semLinhaDetalhe.length > 0 && (
              <div style={{ ...cardStyle, border: "2px solid #E8D48A", background: "#FFFCF2", marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#22231F", display: "flex", alignItems: "center", gap: 6 }}>
                      <AlertTriangle size={15} color="#C08A2E" /> {ROTULO_SEM_LINHA} · {semLinhaDetalhe.length} {semLinhaDetalhe.length === 1 ? "produto" : "produtos"}
                    </div>
                    <div style={{ ...notaStyle, marginTop: 2 }}>
                      {brl(semLinhaDetalhe.reduce((t, p) => t + p.valor_atual, 0))} no período sem linha
                      {cobertura && cobertura.pct_com_linha != null ? ` · ${cobertura.pct_com_linha}% do faturamento já tem linha` : ""}
                    </div>
                  </div>
                  <button onClick={() => setAbrirSemLinha((v) => !v)}
                    style={{ ...btnGhost, background: abrirSemLinha ? "#FFFFFF" : "#22231F", color: abrirSemLinha ? "#22231F" : "#F3EFE3",
                             border: abrirSemLinha ? "1px solid #E8E2D2" : "none", fontWeight: 700 }}>
                    {abrirSemLinha ? "Esconder a lista" : `Definir a linha desses ${semLinhaDetalhe.length}`}
                  </button>
                </div>

                {abrirSemLinha && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ ...notaStyle, lineHeight: 1.5, marginBottom: 6 }}>
                      Escolha a linha aqui mesmo — grava na hora e a lista encolhe na sua frente.
                      Ordenados pelo que mais fatura: o primeiro é o que mais muda o resultado.
                      {foraDoCadastro.length > 0 && (
                        <> Os <b style={{ color: "#A32D2D" }}>{foraDoCadastro.length} em vermelho</b> não estão no cadastro de pratos — quase sempre
                          revenda. Escolher a linha coloca o item no cadastro e daí em diante toda venda com esse nome cai lá sozinha.</>
                      )}
                    </div>
                    {erroLinha && <div style={{ fontSize: 12, color: "#A32D2D", padding: "6px 0" }}>{erroLinha}</div>}
                    {recadoLinha && !erroLinha && (
                      <div style={{ fontSize: 12, color: "#2F8F5B", background: "#E7F3EC", border: "1px solid #BFE0CC",
                                    borderRadius: 8, padding: "7px 10px", margin: "4px 0 6px" }}>✓ {recadoLinha}</div>
                    )}
                    {semLinhaDetalhe.slice(0, 40).map((p, idx) => (
                      <div key={p.produto} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                                                    padding: "9px 0", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                        <div style={{ flex: 1, minWidth: 150 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "#22231F", ...nomeStyle }}>{p.produto}</div>
                          <div style={{ fontSize: 11.5, color: p.pratoId ? "#8A8778" : "#A32D2D", marginTop: 1 }}>
                            {p.qtd_atual.toLocaleString("pt-BR")} un
                            {p.pratoId ? "" : (p.sem_codigo ? " · vem sem código do CardápioWeb" : " · fora do cadastro (revenda?)")}
                            {p.ensinado && " · casado por você"}
                          </div>
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{brl(p.valor_atual)}</span>
                        {p.pratoId ? (
                          <SeletorLinha valor="" linhas={LINHAS_PRODUTO} onCriada={lembrarLinha}
                            disabled={salvandoLinha === p.produto}
                            vazio={salvandoLinha === p.produto ? "salvando…" : "Escolher linha…"}
                            onEscolher={(l) => l && salvarLinhaDoProduto(p, l)}
                            style={{ padding: "7px 8px", fontSize: 12, border: "1px solid #E8E2D2",
                                     borderRadius: 8, background: "#FFFFFF", fontFamily: "inherit",
                                     color: "#22231F", minWidth: 160 }} />
                        ) : !jaTenhoPrato.has(p.produto) ? (
                          /* Fora do cadastro: o normal é revenda (Coca lata,
                             água). Escolher a linha cria o item e grava. */
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                            <SeletorLinha valor="" linhas={LINHAS_PRODUTO} onCriada={lembrarLinha}
                              disabled={salvandoLinha === p.produto}
                              vazio={salvandoLinha === p.produto ? "salvando…" : "Escolher linha…"}
                              onEscolher={(l) => l && criarRevendaNaLinha(p, l)}
                              style={{ padding: "7px 8px", fontSize: 12, border: "1px solid #E8E2D2",
                                       borderRadius: 8, background: "#FFFFFF", fontFamily: "inherit",
                                       color: "#22231F", minWidth: 190 }} />
                            <button onClick={() => setJaTenhoPrato((s0) => new Set(s0).add(p.produto))}
                              style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 11.5,
                                       color: "#8A6A0F", fontWeight: 700, cursor: "pointer" }}>
                              já tenho esse prato no cadastro
                            </button>
                          </div>
                        ) : (
                          /* "Já tenho esse prato": o seletor lista os SEUS
                             pratos, e a resposta vale pra sempre — sem criar
                             um item repetido no cadastro. */
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                            <select defaultValue="" disabled={ensinando === p.produto}
                              onChange={(e) => ensinarPrato(p, e.target.value)}
                              style={{ padding: "7px 8px", fontSize: 12, border: "1px solid #E1C6C6",
                                       borderRadius: 8, background: "#FFFFFF", fontFamily: "inherit",
                                       color: "#22231F", minWidth: 190 }}>
                              <option value="">{ensinando === p.produto ? "gravando…" : "É qual prato meu?"}</option>
                              {pratosOrdenados.map((pr) => (
                                <option key={pr.id} value={pr.id}>{pr.nome}{pr.linha_produto ? ` · ${pr.linha_produto}` : ""}</option>
                              ))}
                            </select>
                            <button onClick={() => setJaTenhoPrato((s0) => { const n = new Set(s0); n.delete(p.produto); return n; })}
                              style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 11.5,
                                       color: "#8A6A0F", fontWeight: 700, cursor: "pointer" }}>
                              não tenho, é revenda: escolher a linha
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {semLinhaDetalhe.length > 40 && (
                      <div style={{ ...notaStyle, paddingTop: 8, borderTop: "1px solid #F0EBDD" }}>
                        Mostrando os 40 que mais faturam, de {semLinhaDetalhe.length}. Preencha esses e a lista se refaz com os próximos.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {!ranking ? (
              <div style={{ ...cardStyle, fontSize: 13, color: "#8A8778" }}>Nenhuma venda detalhada nesse período.</div>
            ) : (
              <>
                {/* ---------------- por linha de produto ---------------- */}
                {linhas && linhas.length > 0 && (
                  <>
                    <div style={sectionLabel}><Layers size={12} style={{ verticalAlign: -1, marginRight: 4 }} />Por linha de produto</div>
                    <div style={{ ...cardStyle, padding: "4px 14px", marginBottom: 16 }}>
                      {[...linhasSemAFaltar, ...(fatiaSemLinha ? [fatiaSemLinha] : [])].map((l, idx) => {
                        const share = ranking.total > 0 ? (l.valor_atual / ranking.total) * 100 : 0;
                        const p = variacao(l.valor_atual, l.valor_ant);
                        const ehSemLinha = semLinhaDefinida(l.linha);
                        const lista = produtosPorLinha.get(String(l.linha || "").trim()) || [];
                        return (
                          <div key={l.linha} style={{ padding: "10px 0", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: ehSemLinha ? "#7A6A1E" : "#22231F" }}>
                              <span style={nomeStyle}>{l.linha}</span>
                              <span style={{ fontWeight: 700, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{brl(l.valor_atual)}</span>
                            </div>
                            <div style={barraShare}><div style={{ ...barraShareFill, width: `${Math.min(100, share)}%`, background: ehSemLinha ? "#C08A2E" : "#22231F" }} /></div>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, ...notaStyle }}>
                              <span>
                                {share.toFixed(1).replace(".", ",")}% do total ·{" "}
                                {ehSemLinha ? (
                                  <span>{l.produtos} {l.produtos === 1 ? "produto" : "produtos"}{semLinhaDetalhe.length > 0 ? " · preencha no quadro acima" : ""}</span>
                                ) : lista.length > 0 ? (
                                  <button
                                    onClick={() => { setLinhaAberta((v) => v === l.linha ? null : l.linha); setProdutoAberto(null); }}
                                    style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "#8A6A0F", fontWeight: 700, cursor: "pointer" }}>
                                    {l.produtos} {l.produtos === 1 ? "produto" : "produtos"} {linhaAberta === l.linha ? "▴" : "▾"}
                                  </button>
                                ) : (
                                  <span>{l.produtos} {l.produtos === 1 ? "produto" : "produtos"}</span>
                                )}
                              </span>
                              {p != null
                                ? <span style={{ color: corVar(p), fontWeight: 700 }}>{txtVar(p)}</span>
                                : <span>sem base anterior</span>}
                            </div>

                            {/* -------- os produtos que fazem a linha -------- */}
                            {!ehSemLinha && linhaAberta === l.linha && (
                              <div style={{ marginTop: 9, border: "1px solid #E8E2D2", borderRadius: 10, overflow: "hidden", background: "#FFFFFF" }}>
                                {lista.map((x, i) => {
                                  const v = variacao(x.valor_atual, x.valor_ant);
                                  const aberto = produtoAberto === x.produto;
                                  const novo = x.valor_ant === 0 && x.valor_atual > 0;
                                  const sumiu = x.valor_atual === 0 && x.valor_ant > 0;
                                  const vq = variacao(x.qtd_atual, x.qtd_ant);
                                  const pmAtual = x.qtd_atual > 0 ? x.valor_atual / x.qtd_atual : null;
                                  const pmAnt = x.qtd_ant > 0 ? x.valor_ant / x.qtd_ant : null;
                                  return (
                                    <div key={x.produto} style={{ borderTop: i > 0 ? "1px solid #F0EBDD" : "none", background: aberto ? "#FCFAF4" : "transparent" }}>
                                      <button onClick={() => setProdutoAberto(aberto ? null : x.produto)}
                                        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "8px 11px",
                                                 background: "none", border: "none", font: "inherit", textAlign: "left", cursor: "pointer" }}>
                                        <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, color: "#22231F", ...nomeStyle }}>{x.produto}</span>
                                        <span style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{brl(x.valor_atual)}</span>
                                        <span style={{ fontSize: 11.5, fontWeight: 700, minWidth: 62, textAlign: "right", whiteSpace: "nowrap",
                                                       color: novo ? "#2F8F5B" : sumiu ? "#C4432B" : corVar(v) }}>
                                          {novo ? "novo" : sumiu ? "sumiu" : txtVar(v)}
                                        </span>
                                      </button>
                                      {aberto && (
                                        <div style={{ padding: "0 11px 11px" }}>
                                          <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: "4px 12px", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                                            <span />
                                            <span style={{ color: "#8A8778", textAlign: "right" }}>antes</span>
                                            <span style={{ color: "#8A8778", textAlign: "right" }}>agora</span>
                                            <span style={{ color: "#8A8778", textAlign: "right" }}>var.</span>

                                            <span style={{ color: "#8A8778" }}>Faturamento</span>
                                            <span style={{ textAlign: "right" }}>{brl(x.valor_ant)}</span>
                                            <span style={{ textAlign: "right", fontWeight: 700 }}>{brl(x.valor_atual)}</span>
                                            <span style={{ textAlign: "right", fontWeight: 700, color: corVar(v) }}>{txtVar(v)}</span>

                                            <span style={{ color: "#8A8778" }}>Quantidade</span>
                                            <span style={{ textAlign: "right" }}>{x.qtd_ant.toLocaleString("pt-BR")}</span>
                                            <span style={{ textAlign: "right", fontWeight: 700 }}>{x.qtd_atual.toLocaleString("pt-BR")}</span>
                                            <span style={{ textAlign: "right", fontWeight: 700, color: corVar(vq) }}>{txtVar(vq)}</span>

                                            <span style={{ color: "#8A8778" }}>Preço médio</span>
                                            <span style={{ textAlign: "right" }}>{pmAnt == null ? "—" : brl(pmAnt)}</span>
                                            <span style={{ textAlign: "right", fontWeight: 700 }}>{pmAtual == null ? "—" : brl(pmAtual)}</span>
                                            <span style={{ textAlign: "right", color: "#8A8778" }}>
                                              {pmAnt != null && pmAtual != null && pmAnt > 0 ? txtVar(((pmAtual - pmAnt) / pmAnt) * 100) : "—"}
                                            </span>
                                          </div>
                                          {/* A leitura que o numero sozinho nao da.
                                              Faturamento subindo com quantidade caindo
                                              e preco, nao demanda — e as duas coisas
                                              pedem decisoes opostas. */}
                                          <div style={{ ...notaStyle, marginTop: 7, lineHeight: 1.55 }}>
                                            {vq != null && v != null && vq < -2 && v > 2
                                              ? "Faturou mais vendendo menos: quem segurou foi o preço, não a procura."
                                              : vq != null && v != null && vq > 2 && v < -2
                                              ? "Vendeu mais e faturou menos — desconto ou promoção comendo a diferença."
                                              : novo
                                              ? "Não tinha venda no período anterior."
                                              : sumiu
                                              ? "Vendia antes e parou. Vale conferir se saiu do cardápio ou só sumiu do CardápioWeb."
                                              : vq != null && v != null && Math.abs(vq - v) < 5
                                              ? "Quantidade e faturamento andaram juntos — é procura, não preço."
                                              : ""}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {/* A linha diz "12 produtos" contando so quem
                                    vendeu AGORA; a lista mostra tambem quem
                                    vendia antes e parou. */}
                                {(() => {
                                  const pararam = lista.filter((x) => x.valor_atual === 0 && x.valor_ant > 0).length;
                                  return pararam > 0 ? (
                                    <div style={{ padding: "7px 11px", borderTop: "1px solid #F0EBDD", ...notaStyle, lineHeight: 1.5 }}>
                                      {pararam} {pararam === 1 ? "produto vendia" : "produtos vendiam"} antes e
                                      {pararam === 1 ? " parou" : " pararam"} — por isso a lista tem mais itens que a contagem da linha.
                                    </div>
                                  ) : null;
                                })()}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* ---------------- ranking em três colunas ---------------- */}
                <div style={sectionLabel}>Ranking</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
                  <div style={blocoStyle}>
                    <div style={blocoTitulo}><Trophy size={13} /> 5 maiores faturamentos</div>
                    {ranking.maiores.map((p, idx) => (
                      <div key={p.produto} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                        <span style={posicaoStyle}>{idx + 1}</span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, color: "#22231F", ...nomeStyle }}>{p.produto}</div>
                          <div style={notaStyle}>
                            {p.qtd_atual.toLocaleString("pt-BR")} un · {ranking.total > 0 ? ((p.valor_atual / ranking.total) * 100).toFixed(1).replace(".", ",") : "0"}% do total
                          </div>
                        </div>
                        <span style={{ fontSize: 13, fontWeight: 700, color: "#22231F", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{brl(p.valor_atual)}</span>
                      </div>
                    ))}
                  </div>

                  <div style={blocoStyle}>
                    <div style={{ ...blocoTitulo, color: "#2F8F5B" }}><TrendingUp size={13} /> 5 maiores crescimentos</div>
                    {ranking.crescimentos.length === 0 && <div style={vazioStyle}>Nenhum produto com base de comparação cresceu nesse período.</div>}
                    {ranking.crescimentos.map((p, idx) => (
                      <div key={p.produto} style={{ padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: "#22231F" }}>
                          <span style={nomeStyle}>{p.produto}</span>
                          <span style={{ fontWeight: 800, color: "#2F8F5B", flexShrink: 0 }}>+{p.pct.toFixed(0)}%</span>
                        </div>
                        <div style={notaStyle}>{brl(p.valor_ant)} → {brl(p.valor_atual)} · {brl(p.preco_medio)} a un.</div>
                      </div>
                    ))}
                  </div>

                  <div style={blocoStyle}>
                    <div style={{ ...blocoTitulo, color: "#C4432B" }}><TrendingDown size={13} /> 5 maiores quedas</div>
                    {ranking.quedas.length === 0 && <div style={vazioStyle}>Nenhum produto com base de comparação caiu nesse período.</div>}
                    {ranking.quedas.map((p, idx) => (
                      <div key={p.produto} style={{ padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: "#22231F" }}>
                          <span style={nomeStyle}>{p.produto}</span>
                          <span style={{ fontWeight: 800, color: "#C4432B", flexShrink: 0 }}>−{Math.abs(p.pct).toFixed(0)}%</span>
                        </div>
                        <div style={notaStyle}>{brl(p.valor_ant)} → {brl(p.valor_atual)} · {brl(p.preco_medio)} a un.</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ ...notaStyle, margin: "6px 2px 14px", lineHeight: 1.55 }}>
                  Crescimento e queda só consideram produtos acima de {brl(PISO_PRECO)}: bala, bombom e refrigerante variam muito em percentual sem mover o caixa.
                  Produto que vendeu <b>zero</b> não entra na queda — vai para “Pararam de vender”.
                </div>

                {/* ---------------- quem parou e quem entrou, lado a lado ---------------- */}
                {(ranking.sumiram.length > 0 || ranking.novos.length > 0) && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10, marginBottom: 14 }}>
                    {ranking.sumiram.length > 0 && (
                      <div style={blocoStyle}>
                        <div style={blocoTitulo}>Pararam de vender</div>
                        {ranking.sumiram.slice(0, 8).map((p, idx) => (
                          <div key={p.produto} style={{ padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: "#22231F" }}>
                              <span style={nomeStyle}>{p.produto}</span>
                              <span style={{ fontSize: 12, color: "#8A8778", flexShrink: 0 }}>vendia {brl(p.valor_ant)}</span>
                            </div>
                            {p.provavelRenome ? (
                              <div style={{ ...notaStyle, color: "#8A6A0F", marginTop: 2 }}>
                                provavelmente virou <b>{p.provavelRenome.produto}</b>, que entrou no período — confira no cardápio
                              </div>
                            ) : (
                              <div style={{ ...notaStyle, marginTop: 2 }}>sem nome parecido entre os que entraram — saiu do cardápio ou parou mesmo</div>
                            )}
                          </div>
                        ))}
                        <div style={{ ...notaStyle, padding: "9px 14px", borderTop: "1px solid #F0EBDD", lineHeight: 1.55 }}>
                          Vendeu no período anterior e zero neste. Quase sempre é item tirado do cardápio ou <b>renomeado</b> — aí ele aparece em “Entraram no período” com o nome novo.
                        </div>
                      </div>
                    )}
                    {ranking.novos.length > 0 && (
                      <div style={blocoStyle}>
                        <div style={blocoTitulo}>Entraram no período</div>
                        {ranking.novos.slice(0, QUANTOS_NO_RANKING).map((p, idx) => (
                          <div key={p.produto} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none", fontSize: 13 }}>
                            <span style={{ ...nomeStyle, color: "#22231F" }}>{p.produto}</span>
                            <span style={{ color: "#22231F", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{brl(p.valor_atual)}</span>
                          </div>
                        ))}
                        <div style={{ ...notaStyle, padding: "0 14px 10px" }}>Não venderam nada no período anterior, então não entram no ranking de crescimento.</div>
                      </div>
                    )}
                  </div>
                )}

                <button onClick={() => setVerTodos((v) => !v)} style={{ ...btnGhost, width: "100%", marginBottom: verTodos ? 8 : 0 }}>
                  {verTodos ? "Esconder a lista completa" : `Ver todos os ${ranking.vendidos.length} produtos`}
                </button>

                {verTodos && (
                  <>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                      {ORDENS_LISTA.map((o) => (
                        <button key={o.chave} onClick={() => setOrdemLista(o.chave)} style={chipStyle(ordemLista === o.chave)}>{o.rotulo}</button>
                      ))}
                    </div>
                    <div style={blocoStyle}>
                      {ordenarLista(ranking.vendidos, ordemLista).map((p, idx) => {
                        const v = variacao(p.valor_atual, p.valor_ant);
                        return (
                          <div key={p.produto} style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 14px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 13, color: "#22231F", ...nomeStyle }}>{p.produto}</div>
                              <div style={{ ...notaStyle, color: p.no_cadastro ? "#8A8778" : "#A32D2D" }}>
                                {p.no_cadastro ? p.linha : "fora do cadastro de pratos"} · {p.qtd_atual.toLocaleString("pt-BR")} un
                              </div>
                            </div>
                            <div style={{ textAlign: "right", flexShrink: 0 }}>
                              <div style={{ fontSize: 13, color: "#22231F", fontVariantNumeric: "tabular-nums" }}>{brl(p.valor_atual)}</div>
                              {v != null && <div style={{ fontSize: 11.5, fontWeight: 700, color: corVar(v) }}>{txtVar(v, 0)}</div>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
        {botaoAtualizar}
      </div>
    );
  }

  // ------------------------------------------------------------------
  // Aba "Previsão e custos" (padrão)
  // ------------------------------------------------------------------
  const linhaConta = { display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderBottom: "1px solid #EFE9DA", fontSize: 13 };
  return (
    <div>
      {cartaoCarga}
      {avisoErro}

      {/* Estado do histórico, numa faixa fina: a primeira coisa da aba é o
          dinheiro, não a manutenção do sistema. */}
      {!carregando && !sincronizando && (
        <div style={{
          display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
          background: (cacheVazio || cacheParcial) ? "#FBF3D9" : "#FFFFFF",
          border: "1px solid " + ((cacheVazio || cacheParcial) ? "#E8D48A" : "#E8E2D2"),
          borderRadius: 10, padding: "8px 12px", marginBottom: 14,
        }}>
          <span style={{ ...dotStyle, background: cacheVazio ? "#A32D2D" : cacheParcial ? "#C08A2E" : "#0F6E56" }} />
          <div style={{ fontSize: 12.5, color: (cacheVazio || cacheParcial) ? "#7A6A1E" : "#8A8778", flex: 1, minWidth: 180 }}>
            {cacheVazio
              ? "Histórico de vendas ainda não carregado — sem ele a previsão não tem base."
              : cacheParcial
                ? `Faltam ${faltando} dias no histórico · a previsão funciona, mas fica menos confiável`
                : `Histórico completo · ${cache.total} dias · atualizado ${dataHoraCurta(cache.atualizadoEm)}`}
          </div>
          {(cacheVazio || cacheParcial) && (
            <button onClick={popularHistorico}
              style={{ ...btnGhost, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", fontWeight: 700, color: "#22231F" }}>
              <RefreshCw size={14} />
              {cacheVazio ? "Carregar histórico" : "Continuar carga"}
              <span style={{ color: "#8A8778", fontWeight: 500 }}>
                · {Math.max(1, Math.round((faltando / TAMANHO_FATIA) * (PAUSA_ENTRE_FATIAS / 1000 + TAMANHO_FATIA * SEGUNDOS_POR_DIA) / 60))} min
              </span>
            </button>
          )}
        </div>
      )}

      {carregando ? (
        <div style={{ fontSize: 13, color: "#8A8778" }}>Carregando…</div>
      ) : faturamento && custos ? (
        <>
          <div style={sectionLabel}>O mês em dinheiro</div>

          {/* O dinheiro que JA ENTROU vem primeiro e vem grande. Previsao e
              palpite — bom pra planejar, ruim pra abrir a tela e saber onde
              voce esta. */}
          <div style={{ ...cardStyle, background: "#F6F1E7", borderColor: "#E3DCCA",
                        display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div>
              <div style={labelStyle}>Faturamento de {faturamento.mesAtualLabel.toLowerCase()} até aqui</div>
              <div style={{ fontSize: 30, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>
                {brl(faturamento.realizadoMes)}
              </div>
              <div style={{ ...notaStyle, marginTop: 2 }}>dia 1 ao dia {faturamento.diaDeCorte} · dinheiro que já entrou</div>
            </div>
            {faturamento.meses.length > 0 && (() => {
              const m = faturamento.meses[0];
              const p = m.ate > 0 ? ((faturamento.realizadoMes - m.ate) / m.ate) * 100 : null;
              return (
                <div style={{ textAlign: "right" }}>
                  <div style={notaStyle}>vs {m.label.toLowerCase()}, mesmos dias</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: corVar(p), display: "flex", alignItems: "center", gap: 4, justifyContent: "flex-end" }}>
                    {p != null && (p >= 0 ? <TrendingUp size={15} /> : <TrendingDown size={15} />)} {txtVar(p)}
                  </div>
                  <div style={{ ...notaStyle, fontVariantNumeric: "tabular-nums" }}>{brl(m.ate)}</div>
                </div>
              );
            })()}
          </div>

          {/* Três cartões na ordem em que a conta acontece: entra, sai, sobra. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 10 }}>
            <div style={cardStyle}>
              <div style={labelStyle}>Entra · faturamento previsto</div>
              <div style={valorMedio}>{brl(faturamento.totalMes)}</div>
              <div style={{ ...notaStyle, marginTop: 2 }}>realizado {brl(faturamento.realizadoMes)} + previsto {brl(faturamento.previstoRestoMes)}</div>
            </div>
            <div style={cardStyle}>
              <div style={labelStyle}>Sai · custos lançados</div>
              <div style={{ ...valorMedio, color: "#C4432B" }}>{brl(custos.totalPrevisto)}</div>
              <div style={{ ...notaStyle, marginTop: 2 }}>já lançado {brl(custos.totalJaLancado)}</div>
            </div>
            <div style={{ ...cardStyle, background: "#F6F1E7", borderColor: "#E3DCCA" }}>
              <div style={labelStyle}>Sobra prevista</div>
              <div style={{ ...valorMedio, color: lucroPrevisto >= 0 ? "#2F8F5B" : "#C4432B" }}>{brl(lucroPrevisto)}</div>
              <div style={{ ...notaStyle, marginTop: 2 }}>só com o que já está lançado em contas</div>
            </div>
          </div>

          {/* Esse número engana quando falta conta lançada: faturar 130 mil
              e ter 14 mil de custo daria 89% de "lucro", que nenhuma
              hamburgueria tem. */}
          {faturamento.totalMes > 0 && custos.totalPrevisto / faturamento.totalMes < 0.45 && (
            <div style={{ ...avisoStyle, marginTop: 10, marginBottom: 0 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                Sobra otimista: os custos lançados são só{" "}
                <b>{((custos.totalPrevisto / faturamento.totalMes) * 100).toFixed(0)}%</b> do faturamento previsto.
                Faltam contas do mês (pessoal, aluguel, energia, impostos, compras ainda não lançadas).
                O número que já desconta os ingredientes é a margem de contribuição, logo abaixo; o resultado de verdade está no DRE.
              </div>
            </div>
          )}

          {/* Margem de contribuição e custos por centro, lado a lado */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10, marginTop: 10 }}>
            {projecao && (
              <div style={cardStyle}>
                <div style={{ ...labelStyle, marginBottom: 6 }}>Margem de contribuição projetada</div>
                <div style={linhaConta}><span style={{ color: "#5C5A4E" }}>Faturamento previsto</span><b style={{ fontVariantNumeric: "tabular-nums" }}>{brl(faturamento.totalMes)}</b></div>
                <div style={linhaConta}><span style={{ color: "#5C5A4E" }}>(−) Custo dos ingredientes</span><b style={{ color: "#C4432B", fontVariantNumeric: "tabular-nums" }}>{brl(projecao.cmvPrevisto)}</b></div>
                <div style={{ ...linhaConta, borderBottom: "none", alignItems: "baseline" }}>
                  <b style={{ fontSize: 14 }}>Sobra pra pagar o resto</b>
                  <b style={{ fontSize: 16, color: "#2F8F5B", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                    {brl(projecao.margem)} <span style={{ fontSize: 12 }}>· {projecao.margemPct.toFixed(1).replace(".", ",")}%</span>
                  </b>
                </div>
                <div style={{ ...notaStyle, lineHeight: 1.55 }}>
                  Os ingredientes comem <b>{projecao.taxa.toFixed(1).replace(".", ",")}%</b> da venda, pelo que suas fichas técnicas dizem sobre o que
                  você realmente vendeu esse mês — não pela média do cardápio. É <b>margem de contribuição, não lucro</b>:
                  pessoal, aluguel, energia e imposto ainda saem daí, e estão no DRE.
                </div>
                {projecao.cobertura < 90 && (
                  <div style={{ fontSize: 12, color: "#7A6A1E", background: "#FBF3D9", border: "1px solid #E8D48A", borderRadius: 8, padding: "8px 10px", marginTop: 8, lineHeight: 1.5 }}>
                    Só {projecao.cobertura.toFixed(0)}% da venda do mês veio de prato com ficha cadastrada.
                    Os {brl(projecao.semFicha)} restantes entram com custo zero, então a margem real é menor que essa.
                  </div>
                )}
              </div>
            )}
            <div style={cardStyle}>
              <div style={{ ...labelStyle, marginBottom: 6 }}>Custos por centro de custo</div>
              {Object.entries(custos.porCentroCusto).sort((a, b) => b[1] - a[1]).map(([centro, valor], idx, arr) => (
                <div key={centro} style={{ ...linhaConta, borderBottom: idx === arr.length - 1 ? "none" : linhaConta.borderBottom }}>
                  <span style={{ color: centro === "sem_centro" ? "#A32D2D" : "#5C5A4E" }}>
                    {centro === "sem_centro" ? "Sem centro de custo" : (centroLabel[centro] || centro)}
                  </span>
                  <b style={{ fontVariantNumeric: "tabular-nums" }}>{brl(valor)}</b>
                </div>
              ))}
              {Object.keys(custos.porCentroCusto).length === 0 && <div style={{ fontSize: 13, color: "#8A8778" }}>Nenhuma conta lançada esse mês ainda.</div>}
            </div>
          </div>

          {/* --------------------------------------------------------
              Mes a mes, nos mesmos dias. A regra e uma so: comparar
              periodo com periodo do MESMO tamanho. "Agosto ate o dia 20"
              contra "julho inteiro" e o calendario fingindo queda.
              -------------------------------------------------------- */}
          {faturamento.meses.length > 0 && (() => {
            const maior = Math.max(faturamento.realizadoMes, ...faturamento.meses.map((x) => x.ate), 1);
            return (
              <>
                <div style={{ ...sectionLabel, marginTop: 18 }}>Mês a mês — do dia 1 ao dia {faturamento.diaDeCorte}</div>
                <div style={{ ...cardStyle, padding: "4px 14px" }}>
                  <div style={{ ...linhaConta, fontSize: 14, padding: "10px 0" }}>
                    <b>{faturamento.mesAtualLabel}</b>
                    <b style={{ fontVariantNumeric: "tabular-nums" }}>{brl(faturamento.realizadoMes)}</b>
                  </div>
                  {faturamento.meses.map((m, idx) => {
                    const p = m.ate > 0 ? ((faturamento.realizadoMes - m.ate) / m.ate) * 100 : null;
                    return (
                      <div key={m.label} style={{ padding: "10px 0", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: "#22231F" }}>
                          <span>{m.label}</span>
                          <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{brl(m.ate)}</span>
                        </div>
                        <div style={barraShare}>
                          <div style={{ ...barraShareFill, width: `${Math.min(100, (m.ate / maior) * 100)}%`, background: "#B9B2A0" }} />
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, ...notaStyle }}>
                          <span>
                            {/* Sem isto a comparacao mente calada: dia 31
                                contra um mes de 30 sempre parece crescimento. */}
                            {m.cortadoPorSerCurto
                              ? `só tem ${m.diasComparados} dias — comparado 1 a ${m.diasComparados} dos dois lados`
                              : m.diasComDado < m.diasComparados
                              ? `${m.diasComDado} de ${m.diasComparados} dias no cache`
                              : `mês fechado: ${brl(m.fechado)}`}
                          </span>
                          {p != null
                            ? <span style={{ color: corVar(p), fontWeight: 700 }}>{txtVar(p)}</span>
                            : <span>sem base</span>}
                        </div>
                      </div>
                    );
                  })}
                  {faturamento.meses.length < 3 && (
                    <div style={{ padding: "9px 0", borderTop: "1px solid #F0EBDD", ...notaStyle, lineHeight: 1.5 }}>
                      Aparecem {faturamento.meses.length} {faturamento.meses.length === 1 ? "mês" : "meses"} porque
                      é o que existe de venda no cache. Vai completar três conforme o histórico crescer.
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          <div style={{ ...cardStyle, marginTop: 10, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div style={labelStyle}>Previsão pro mês seguinte</div>
              <div style={valorMedio}>{brl(faturamento.previstoProxMes)}</div>
            </div>
            <div style={{ ...notaStyle, maxWidth: 440, lineHeight: 1.5 }}>
              Média de dia útil ({brl(faturamento.mediaUtil)}) e de fim de semana ({brl(faturamento.mediaFds)}) dos últimos 30 dias
              {faturamento.diasNaMedia < 30 ? ` — só ${faturamento.diasNaMedia} dias disponíveis no cache` : ""}.
            </div>
          </div>

          <div style={{ ...notaStyle, marginTop: 10 }}>
            O semana a semana do mês está na aba Mês (curva do mês). Linhas de produto, ranking e a “Sem linha definida” estão na aba Produtos.
          </div>
        </>
      ) : null}
      {botaoAtualizar}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilos (mesma paleta e mesmos tamanhos do Comercial)
// ---------------------------------------------------------------------------
const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const valorMedio = { fontSize: 22, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums", lineHeight: 1.15 };
const sectionLabel = { fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", marginBottom: 8 };
const labelStyle = { fontSize: 11, color: "#8A8778", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 4 };
const notaStyle = { fontSize: 12, color: "#8A8778" };
const btnGhost = { background: "#FFFFFF", color: "#55534A", border: "1px solid #E8E2D2", borderRadius: 10, padding: "10px 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const avisoStyle = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 14 };
const dotStyle = { width: 7, height: 7, borderRadius: "50%", flex: "none" };
const barraStyle = { height: 7, borderRadius: 99, background: "#E3DDCB", overflow: "hidden", margin: "10px 0 7px" };
const barraFillStyle = { height: "100%", background: "#22231F", borderRadius: 99, transition: "width .3s" };
const blocoStyle = { border: "1px solid #E8E2D2", borderRadius: 12, overflow: "hidden", background: "#FFFFFF" };
const blocoTitulo = { display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 800, letterSpacing: 0.3, textTransform: "uppercase", color: "#55534A", padding: "10px 14px", background: "#F6F1E7", borderBottom: "1px solid #E8E2D2" };
const nomeStyle = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const posicaoStyle = { width: 20, height: 20, borderRadius: 999, background: "#F6F1E7", color: "#55534A", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const barraShare = { height: 6, borderRadius: 99, background: "#EFE9DA", overflow: "hidden", margin: "6px 0 5px" };
const barraShareFill = { height: "100%", background: "#22231F", borderRadius: 99 };
const vazioStyle = { padding: "12px 14px", fontSize: 12.5, color: "#8A8778" };
const chipStyle = (ativo) => ({
  padding: "6px 12px", borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
  border: ativo ? "1px solid #22231F" : "1px solid #E8E2D2",
  background: ativo ? "#22231F" : "#FFFFFF", color: ativo ? "#F3EFE3" : "#55534A",
});

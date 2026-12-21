import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Loader2, AlertTriangle, Search, ChevronLeft, X,
  Clock, CheckCircle2, Ghost,
} from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";

// ---------------------------------------------------------------------
// Desempenho — onde o tempo da operação vai
//
// O pedido não é uma esteira: ele se DIVIDE. Hambúrguer vai pra chapa,
// milk-shake pro bar, batata pra cozinha, chopp pro caixa — tudo ao mesmo
// tempo. O pedido só fica pronto quando a ÚLTIMA estação termina, e as
// outras ficam com a comida parada esperando.
//
// Por isso o tempo é por ESTAÇÃO dentro do pedido, não por pedido. E por
// isso existe a "espera de montagem", que é o tempo entre a primeira
// estação terminar e a última — o número que não existe em relatório
// nenhum e que é onde mora o "chegou tudo junto, mas frio".
//
// De onde vêm os dados (desde 29/10/2026, ver "Só análise" abaixo):
//   o webhook do CardápioWeb, com a hora de cada etapa do pedido. A
//   cozinha opera no KDS do CardápioWeb; o painel não é mais tablet.
// ---------------------------------------------------------------------

const ABAS = [
  { chave: "analise",  label: "Análise" },
  { chave: "produtos", label: "Produtos e setores" },
  { chave: "antes",    label: "Antes da troca" },
];

function semAcento(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function chaveNome(s) {
  return semAcento(s).trim().toLowerCase().replace(/\s+/g, " ");
}
function min1(v) {
  if (v === null || v === undefined) return "—";
  return Number(v).toFixed(1).replace(".", ",");
}

// ---------------------------------------------------------------------
// Só análise (30/10/2026)
//
// Até 28/10 a cozinha marcava "peguei" e "terminei" num tablet do painel.
// Dava o tempo exato de cada estação, mas a fila do painel dependia do
// aviso do CardápioWeb chegar certo, e aparecia pedido duplicado e
// fantasma no meio do serviço. Operar em dois lugares não funciona.
//
// Desde 29/10 a cozinha opera só no KDS do CardápioWeb, e o painel é só
// pra quem analisa. O tempo sai dos avisos que o CardápioWeb manda
// (migração 175): aceito → pronto → saiu → fechado, por pedido.
//
// O CardápioWeb divide o pedido por setor na tela dele, mas não manda pra
// fora qual setor terminou nem quando (conferido na 174). Por isso o tempo
// por setor é ESTIMADO: compara pedidos com e sem cada setor e separa
// quanto cada um soma. Não é cronômetro, mas aponta o mesmo gargalo.
//
// Os tempos exatos do tablet continuam no banco e aparecem em
// "Antes da troca".
// ---------------------------------------------------------------------
const TROCA_KDS = "2026-10-29";           // primeiro dia só com o CardápioWeb
const ULTIMO_DIA_TABLET = "2026-10-28";

// `embutido`: a tela mora dentro de Comercial → Operação, que já tem o
// cabeçalho e as sub-abas. Aí ela não desenha moldura nem abas próprias, e
// quem diz qual parte mostrar é `abaExterna` ("analise" | "produtos" | "antes").
export default function Desempenho({ perfil, permissoes, onVoltar, embutido = false, abaExterna, onIrPara }) {
  const editarProdutos = podeEditar(permissoes, "desempenho.produtos") || perfil?.is_admin;
  const [abaInterna, setAbaInterna] = useState("analise");
  const aba = embutido ? (abaExterna || "analise") : abaInterna;
  const setAba = (a) => (embutido ? onIrPara && onIrPara(a) : setAbaInterna(a));
  const [setores, setSetores] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await supabase
        // `estacao` separa quem PRODUZ de quem so faz checklist e conta
        // estoque. A Gerencia continua existindo nos dois outros lugares,
        // mas nao entra na conta de tempo por setor.
        .from("setores_estoque").select("chave, label, ordem")
        .eq("ativo", true).eq("estacao", true).order("ordem");
      if (!vivo) return;
      if (error) setErro(error.message);
      setSetores(data || []);
      setCarregando(false);
    })();
    return () => { vivo = false; };
  }, []);

  const conteudo = (
    <>
      {erro && (
        <div style={avisoErro}><AlertTriangle size={16} /> {erro}</div>
      )}

      {!embutido && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
          {ABAS.map((a) => (
            <button key={a.chave} onClick={() => setAba(a.chave)}
              style={{ ...chip, ...(aba === a.chave ? chipAtivo : {}) }}>
              {a.label}
            </button>
          ))}
        </div>
      )}

      {carregando ? (
        <div style={vazio}><Loader2 size={16} /> Carregando…</div>
      ) : aba === "analise" ? (
        <Analise setores={setores} editar={editarProdutos} aoMapear={() => setAba("produtos")} />
      ) : aba === "produtos" ? (
        <Produtos setores={setores} editar={editarProdutos} />
      ) : (
        <AntesDaTroca />
      )}
    </>
  );

  if (embutido) return <div>{conteudo}</div>;
  return (
    <Shell titulo="Desempenho" subtitulo="Tempo de cozinha e gargalo por setor, pelo CardápioWeb" onVoltar={onVoltar}>
      {conteudo}
    </Shell>
  );
}

// =====================================================================
// ANÁLISE — o caminho do pedido e quanto cada setor soma
// =====================================================================
const PERIODOS = [
  { chave: "ontem", label: "Ontem" },
  { chave: "fds",   label: "Fim de semana" },
  { chave: "7",     label: "7 dias" },
  { chave: "30",    label: "30 dias" },
];
// Abaixo disso a estimativa por setor oscila de um dia pro outro.
const COBERTURA_MINIMA = 0.7;
const PEDIDOS_MINIMOS = 30;
const PEDIDOS_POR_SETOR = 8;

const fmtDiaSP = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
});
const fmtHoraSP = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23",
});
const fmtQuandoSP = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit",
});

// Dia operacional de agora: 5h às 5h, pelo relógio de Rio Verde.
function diaOperacionalHoje() {
  return fmtDiaSP.format(new Date(Date.now() - 5 * 3600 * 1000));
}
function somarDias(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function intervaloDoPeriodo(chave) {
  const hoje = diaOperacionalHoje();
  if (chave === "ontem") { const o = somarDias(hoje, -1); return { inicio: o, fim: o }; }
  if (chave === "fds") {
    // Sexta a domingo. De sexta a domingo: o fim de semana corrente até hoje.
    // De segunda a quinta: o último fim de semana inteiro.
    const dow = new Date(hoje + "T12:00:00Z").getUTCDay();
    if (dow === 5) return { inicio: hoje, fim: hoje };
    if (dow === 6) return { inicio: somarDias(hoje, -1), fim: hoje };
    if (dow === 0) return { inicio: somarDias(hoje, -2), fim: hoje };
    const domingo = somarDias(hoje, -dow);
    return { inicio: somarDias(domingo, -2), fim: domingo };
  }
  const dias = Number(chave) || 7;
  return { inicio: somarDias(hoje, -(dias - 1)), fim: hoje };
}
function minutos(de, ate) {
  if (!de || !ate) return null;
  return (new Date(ate) - new Date(de)) / 60000;
}
function mediana(valores) {
  const v = valores.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function primeiroNome(n) {
  return String(n || "").trim().split(/\s+/)[0] || "?";
}
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
function diaDaSemana(iso) {
  return DIAS_SEMANA[new Date(iso + "T12:00:00Z").getUTCDay()];
}
function dataCurta(iso) {
  const [, m, d] = String(iso).split("-");
  return `${d}/${m}`;
}

// Mínimos quadrados com uma pitada de ridge: tempo = base + Σ setor.
// Com 3 a 5 setores o sistema é pequeno; a pitada evita que um setor que
// quase nunca aparece sozinho leve um número absurdo.
function estimarPorSetor(pedidos, chaves) {
  const k = chaves.length;
  if (k === 0 || pedidos.length === 0) return null;
  const n = k + 1;
  const A = Array.from({ length: n }, () => new Array(n).fill(0));
  const b = new Array(n).fill(0);
  for (const p of pedidos) {
    const x = [1, ...chaves.map((c) => (p.setores.has(c) ? 1 : 0))];
    for (let i = 0; i < n; i++) {
      b[i] += x[i] * p.cozinha;
      for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j];
    }
  }
  for (let i = 1; i < n; i++) A[i][i] += 1;
  // Eliminação de Gauss com pivô parcial.
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-9) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let j = c; j < n; j++) A[r][j] -= f * A[c][j];
      b[r] -= f * b[c];
    }
  }
  const x = b.map((v, i) => v / A[i][i]);
  return { base: x[0], porSetor: Object.fromEntries(chaves.map((c, i) => [c, x[i + 1]])) };
}

function analisar(linhas, setores) {
  const nomeSetor = (c) => setores.find((s) => s.chave === c)?.label || c;
  // Pedido só com produto "sem preparo" (refrigerante, chopp, água, bala)
  // não passa por estação nenhuma e nunca tem "pronto": fica fora (243).
  const soSemPreparo = (r) => (r.itens || []).length > 0 && r.itens.every((i) => i.sem_preparo);
  const naoCancelados = linhas.filter((r) => !r.cancelado);
  const foraSemPreparo = naoCancelados.filter(soSemPreparo).length;
  const validos = naoCancelados.filter((r) => !soSemPreparo(r));
  const semTempo = validos.filter((r) => r.nasceu_fechado && !r.aceito_em).length;
  const fluxo = validos.filter((r) => r.aceito_em);

  const comSetores = (r) => new Set((r.itens || []).map((i) => i.setor).filter(Boolean));
  // Tempo de cozinha acima de 2 h é pedido esquecido aberto, não preparo.
  const medidos = fluxo
    .map((r) => ({ ...r, cozinha: minutos(r.aceito_em, r.pronto_em), setores: comSetores(r) }))
    .filter((r) => r.cozinha !== null && r.cozinha > 0 && r.cozinha <= 120);

  const etapas = {
    aceitar: mediana(validos.map((r) => minutos(r.criado_em, r.aceito_em)).filter((m) => m !== null && m >= 0 && m <= 60)),
    cozinha: mediana(medidos.map((r) => r.cozinha)),
    esperando: mediana(medidos.map((r) => minutos(r.pronto_em, r.saiu_em)).filter((m) => m !== null && m >= 0 && m <= 120)),
    fechar: mediana(validos.filter((r) => !r.nasceu_fechado)
      .map((r) => minutos(r.criado_em, r.fechado_em)).filter((m) => m !== null && m > 0 && m <= 300)),
  };

  // Ordem do cadastro primeiro; setor que só existe nos itens vai no fim.
  const presentes = new Set(medidos.flatMap((r) => [...r.setores]));
  const chaves = [...setores.map((s) => s.chave).filter((c) => presentes.has(c)),
                  ...[...presentes].filter((c) => !setores.some((s) => s.chave === c))];
  const comAlgum = medidos.filter((r) => r.setores.size > 0);
  const est = estimarPorSetor(comAlgum, chaves);
  const porSetor = chaves.map((c) => {
    const com = comAlgum.filter((r) => r.setores.has(c));
    const sem = comAlgum.filter((r) => !r.setores.has(c));
    return {
      chave: c, label: nomeSetor(c), n: com.length,
      soma: est ? est.porSetor[c] : null,
      com: mediana(com.map((r) => r.cozinha)), sem: mediana(sem.map((r) => r.cozinha)),
    };
  });

  const confiaveis = porSetor.filter((s) => s.n >= PEDIDOS_POR_SETOR && s.soma !== null && s.soma > 0);
  const pior = confiaveis.sort((a, b) => b.soma - a.soma)[0] || null;

  // O produto que mais pesa no pior setor: pedidos com ele × os outros
  // pedidos do mesmo setor sem ele.
  let produtoPesado = null;
  if (pior) {
    const doSetor = comAlgum.filter((r) => r.setores.has(pior.chave));
    const nomes = new Set(doSetor.flatMap((r) => (r.itens || []).filter((i) => i.setor === pior.chave).map((i) => i.nome)));
    for (const nome of nomes) {
      const com = doSetor.filter((r) => r.itens.some((i) => i.nome === nome));
      const sem = doSetor.filter((r) => !r.itens.some((i) => i.nome === nome));
      if (com.length < 5 || sem.length < 5) continue;
      const dif = mediana(com.map((r) => r.cozinha)) - mediana(sem.map((r) => r.cozinha));
      if (dif > 0 && (!produtoPesado || dif > produtoPesado.dif)) produtoPesado = { nome, dif, n: com.length };
    }
  }

  const grupos = {};
  for (const r of comAlgum) {
    const lista = chaves.filter((c) => r.setores.has(c));
    const chave = lista.join("+");
    (grupos[chave] ||= { setores: lista.map(nomeSetor), tempos: [] }).tempos.push(r.cozinha);
  }
  const combinacoes = Object.values(grupos)
    .filter((g) => g.tempos.length >= 3)
    .map((g) => ({ setores: g.setores, n: g.tempos.length, mediana: mediana(g.tempos) }))
    .sort((a, b) => a.mediana - b.mediana)
    .slice(0, 8);

  // Por hora de aceite. Depois da meia-noite entra no "22h+".
  const FAIXAS = ["antes das 17h", "17h", "18h", "19h", "20h", "21h", "22h+"];
  const porFaixa = {};
  for (const r of medidos) {
    const h = Number(fmtHoraSP.format(new Date(r.aceito_em)));
    const f = h >= 22 || h < 5 ? "22h+" : h < 17 ? "antes das 17h" : `${h}h`;
    (porFaixa[f] ||= []).push(r.cozinha);
  }
  const porHora = FAIXAS
    .filter((f) => f !== "antes das 17h" || porFaixa[f])
    .map((f) => ({ faixa: f, n: (porFaixa[f] || []).length, mediana: mediana(porFaixa[f] || []) }));

  const lentos = [...medidos].sort((a, b) => b.cozinha - a.cozinha).slice(0, 5)
    .map((r) => ({ ...r, setoresNomes: chaves.filter((c) => r.setores.has(c)).map(nomeSetor) }));

  const semSetor = new Set(validos.flatMap((r) => (r.itens || []).filter((i) => !i.setor && !i.sem_preparo).map((i) => i.nome)));

  // "Pronto" por estação: dos pedidos aceitos que levavam itens da
  // estação, quantos tiveram "pronto" medido. O "pronto" é do pedido
  // inteiro (o CardápioWeb não marca por área), então um pedido sem
  // "pronto" conta para todas as estações dele.
  const idsMedidos = new Set(medidos.map((r) => r.pedido_id));
  const fluxoComSetor = fluxo.filter((r) => !r.nasceu_fechado)
    .map((r) => ({ ...r, setores: comSetores(r), temPronto: idsMedidos.has(r.pedido_id) }));
  const prontoPorEstacao = chavesDoCadastro(setores, fluxoComSetor).map((c) => {
    const dela = fluxoComSetor.filter((r) => r.setores.has(c));
    const com = dela.filter((r) => r.temPronto).length;
    return { chave: c, label: nomeSetor(c), pedidos: dela.length, com, pct: dela.length ? com / dela.length : null };
  }).filter((x) => x.pedidos > 0);

  // Noite a noite: pedidos, "pronto", e a estação que mais deixou passar.
  const noites = {};
  for (const r of fluxoComSetor) (noites[r.dia] ||= []).push(r);
  const porNoite = Object.entries(noites).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([dia, lista]) => {
    const com = lista.filter((r) => r.temPronto).length;
    let pior = null;
    for (const c of new Set(lista.flatMap((r) => [...r.setores]))) {
      const dela = lista.filter((r) => r.setores.has(c));
      const faltou = dela.filter((r) => !r.temPronto).length;
      if (faltou > 0 && (!pior || faltou > pior.faltou)) pior = { chave: c, label: nomeSetor(c), faltou, de: dela.length };
    }
    return { dia, pedidos: lista.length, com, pior };
  });

  // Tempo típico de cada estação: mediana dos pedidos que passaram SÓ
  // por ela. É o tempo da estação sem ninguém em paralelo.
  const sozinha = Object.fromEntries(chaves.map((c) => {
    const so = comAlgum.filter((r) => r.setores.size === 1 && r.setores.has(c)).map((r) => r.cozinha);
    return [c, { n: so.length, mediana: mediana(so) }];
  }));

  return {
    total: validos.length, semTempo, foraSemPreparo, fluxo: fluxo.length, medidos: medidos.length,
    cobertura: fluxo.length ? medidos.length / fluxo.length : 0,
    etapas, base: est?.base ?? null, porSetor, pior, produtoPesado,
    combinacoes, porHora, lentos, semSetor: [...semSetor].sort(),
    prontoPorEstacao, porNoite, sozinha,
  };
}

// Estações na ordem do cadastro; as que só aparecem nos itens vão no fim.
function chavesDoCadastro(setores, pedidos) {
  const presentes = new Set(pedidos.flatMap((r) => [...r.setores]));
  return [...setores.map((s) => s.chave).filter((c) => presentes.has(c)),
          ...[...presentes].filter((c) => !setores.some((s) => s.chave === c))];
}

// ---------------------------------------------------------------------
// ENTREGA — do "pronto" à porta do cliente (migração 238)
//
//   pronto → saiu      o lanche pronto esperando o entregador
//   saiu   → entregue  na rua; "entregue" é quando o pedido é concluído
//
// "Na rua" só vale para entregador da casa: Keeta e iFood concluem quando
// o entregador deles conclui. Acima de 45 min costuma ser pedido
// concluído na volta, não na porta do cliente.
// ---------------------------------------------------------------------
const NA_RUA_SUSPEITO = 45;
const NOME_PLATAFORMA = { keeta: "Keeta", ifood: "iFood", food99: "99Food", rappi: "Rappi" };

function analisarEntrega(linhas, entregas) {
  const porId = Object.fromEntries(linhas.filter((r) => !r.cancelado).map((r) => [r.pedido_id, r]));
  const grupos = {};
  for (const e of entregas) {
    const r = porId[e.pedido_id];
    if (!r) continue;
    const casa = e.entregue_por === "merchant" || !e.entregue_por;
    const chave = casa ? `casa:${e.driver_id || "sem"}` : `app:${e.entregue_por}`;
    const g = (grupos[chave] ||= {
      chave, casa, driver_id: casa ? e.driver_id || null : null,
      label: casa
        ? (e.driver_id ? (e.entregador || `nº ${e.driver_id}`) : "Sem entregador escolhido")
        : `${NOME_PLATAFORMA[e.entregue_por] || e.entregue_por} (entregador deles)`,
      temNome: !!e.entregador, esperando: [], naRua: [], n: 0,
    });
    g.n += 1;
    const esp = minutos(r.pronto_em, r.saiu_em);
    if (esp !== null && esp >= 0 && esp <= 120) g.esperando.push(esp);
    const rua = minutos(r.saiu_em, r.fechado_em);
    if (casa && rua !== null && rua > 0 && rua <= 240) g.naRua.push(rua);
  }
  const lista = Object.values(grupos).map((g) => ({
    ...g, esperandoMed: mediana(g.esperando), naRuaMed: g.casa ? mediana(g.naRua) : null,
  })).sort((a, b) => (a.casa === b.casa ? b.n - a.n : a.casa ? -1 : 1));
  const casa = lista.filter((g) => g.casa);
  return {
    lista,
    esperando: mediana(lista.flatMap((g) => g.esperando)),
    naRua: mediana(casa.flatMap((g) => g.naRua)),
  };
}

// ---------------------------------------------------------------------
// SALÃO × DELIVERY (21/12/2026)
//
// No salão o "pronto" já é a entrega: bateu o sino, o lanche vai pra mesa.
// Então o salão só mede preparo, e o "pronto → saiu" é só do delivery.
// Quem decide é o tipo do pedido no CardápioWeb (order_type, guardado em
// pedidos_cache): "delivery" é delivery; mesa, balcão e retirada contam
// como salão. Pedido sem tipo guardado cai pelo canal.
// ---------------------------------------------------------------------
// Limites do vermelho: vêm das Metas do Placar (21/12/2026), pra régua ser
// uma só. Cozinha = "Tempo de cozinha (todos)" (tempo_lanche). Motoboy =
// "Tempo até sair" (tempo_saida, do aceite à saída) menos o tempo de
// cozinha: o que sobra é o tanto que o pedido pode esperar pronto.
// Enquanto as metas não chegam (ou sem permissão pra lê-las), vale 12 e 10.
const LIMITES = { preparo: 12, despacho: 10, daMeta: false };
async function carregarLimites() {
  const hoje = new Date(Date.now() - 5 * 3600 * 1000);
  const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const { data, error } = await supabase.rpc("placar_resumo", { p_inicio: dia, p_fim: dia });
  const m = !error && data?.metas ? data.metas : null;
  const lanche = Number(m?.tempo_lanche);
  const saida = Number(m?.tempo_saida);
  if (lanche > 0) {
    LIMITES.preparo = lanche;
    LIMITES.despacho = saida > lanche ? saida - lanche : LIMITES.despacho;
    LIMITES.daMeta = true;
  }
  return { ...LIMITES };
}
const CANAIS_APP = new Set(["ifood", "food99", "keeta", "rappi"]);
const GRUPOS_CANAL = [
  { chave: "salao",   label: "Salão",            nota: "pronto = entregue (bateu o sino, foi pra mesa)" },
  { chave: "apps",    label: "Aplicativos",      nota: "iFood, 99Food, Keeta" },
  { chave: "proprio", label: "Delivery próprio", nota: "cardápio digital e WhatsApp" },
];

function grupoDoPedido(r, tipos) {
  const tipo = tipos[r.pedido_id];
  const canal = String(r.canal || "").toLowerCase();
  if (tipo) {
    if (tipo !== "delivery") return "salao";
    return CANAIS_APP.has(canal) ? "apps" : "proprio";
  }
  if (CANAIS_APP.has(canal)) return "apps";
  if (canal === "portal") return "salao";
  return "proprio";
}

function medirGrupo(lista) {
  const fluxo = lista.filter((r) => r.aceito_em);
  const preparo = fluxo.map((r) => minutos(r.aceito_em, r.pronto_em)).filter((m) => m !== null && m > 0 && m <= 120);
  const despacho = fluxo.map((r) => minutos(r.pronto_em, r.saiu_em)).filter((m) => m !== null && m >= 0 && m <= 120);
  return {
    pedidos: lista.length,
    semKds: lista.filter((r) => r.nasceu_fechado && !r.aceito_em).length,
    fluxo: fluxo.length,
    comPronto: preparo.length,
    pct: fluxo.length ? preparo.length / fluxo.length : null,
    preparo: mediana(preparo),
    acima: preparo.length ? preparo.filter((m) => m > LIMITES.preparo).length / preparo.length : null,
    despacho: mediana(despacho),
    despachoAcima: despacho.length ? despacho.filter((m) => m > LIMITES.despacho).length / despacho.length : null,
    despachoN: despacho.length,
    // Na rua: da saída até o pedido ser concluído (o entregador conclui).
    rua: mediana(fluxo.map((r) => minutos(r.saiu_em, r.fechado_em)).filter((m) => m !== null && m >= 0 && m <= 240)),
    // Do pedido feito até concluído.
    total: mediana(lista.map((r) => minutos(r.criado_em || r.aceito_em, r.fechado_em)).filter((m) => m !== null && m >= 5 && m <= 240)),
  };
}

// Acima disso, "na rua" costuma ser pedido concluído na volta do motoboy.
const RUA_SUSPEITA = 45;

// Linha do tempo de um canal de delivery: cozinha → esperando motoboy → na rua.
function CaminhoDelivery({ g, m }) {
  const app = g.chave === "apps";
  const coz = m.preparo, esp = m.despacho, rua = m.rua;
  const partes = [
    { nome: "cozinha", v: coz, limite: LIMITES.preparo, acima: m.acima },
    { nome: "esperando motoboy", v: esp, limite: LIMITES.despacho, acima: m.despachoAcima },
    { nome: app ? "na rua · entregador do app" : "na rua · nosso motoboy", v: rua, limite: null, suspeito: !app && rua != null && rua > RUA_SUSPEITA },
  ];
  const soma = partes.reduce((a, p) => a + (p.v || 0), 0) || 1;
  const corPct = m.pct == null ? "#8A8778" : m.pct >= 0.9 ? "#2F8F5B" : m.pct >= 0.7 ? "#B7791F" : "#C4432B";
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        <span style={{ fontSize: 14.5, fontWeight: 800 }}>{g.label}</span>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: corPct }}>
          "pronto" marcado em {m.pct == null ? "—" : `${Math.round(m.pct * 100)}%`} · {m.comPronto} de {m.fluxo}
        </span>
      </div>
      {coz == null && esp == null ? (
        <div style={{ fontSize: 12.5, color: "#8A8778" }}>Sem pedidos com "pronto" marcado no período.</div>
      ) : (
        <>
          <div style={{ display: "flex", height: 40, borderRadius: 8, overflow: "hidden" }}>
            {partes.map((p, i) => {
              if (p.v == null) return null;
              const ruim = p.limite != null ? p.v > p.limite : p.suspeito;
              const fundo = p.limite == null && !p.suspeito ? "#BFD6EE" : ruim ? "#C4432B" : "#2F8F5B";
              const texto = p.limite == null && !p.suspeito ? "#1F3F60" : "#FFFFFF";
              return (
                <div key={i} title={p.nome} style={{ width: `${Math.max(14, (p.v / soma) * 100)}%`, background: fundo, color: texto,
                                                      padding: "4px 8px", boxSizing: "border-box", lineHeight: 1.15, overflow: "hidden", whiteSpace: "nowrap" }}>
                  <div style={{ fontSize: 10.5 }}>{p.nome}</div>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>{Math.round(p.v)} min</div>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", fontSize: 11.5, color: "#6B6558", marginTop: 4 }}>
            {partes.map((p, i) => {
              if (p.v == null) return null;
              const largura = `${Math.max(14, (p.v / soma) * 100)}%`;
              let txt, cor = "#6B6558";
              if (p.limite != null) {
                const passou = p.v > p.limite;
                txt = `limite ${p.limite}${passou ? ` · passou ${Math.round(p.v - p.limite)}` : ""}${p.acima != null ? ` · ${Math.round(p.acima * 100)}% acima` : ""}`;
                if (passou) cor = "#A32D2D";
              } else if (p.suspeito) {
                txt = "concluído na volta? conclua na porta do cliente";
                cor = "#A32D2D";
              } else {
                txt = m.total != null ? `entregue ≈ ${Math.round(m.total)} min depois do pedido` : "";
              }
              return <span key={i} style={{ width: largura, color: cor, paddingRight: 6, boxSizing: "border-box" }}>{txt}</span>;
            })}
          </div>
        </>
      )}
    </div>
  );
}

function analisarCanais(linhas, tipos) {
  const soSemPreparo = (r) => (r.itens || []).length > 0 && r.itens.every((i) => i.sem_preparo);
  const validos = linhas.filter((r) => !r.cancelado && !soSemPreparo(r))
    .map((r) => ({ ...r, grupo: grupoDoPedido(r, tipos) }));
  const total = Object.fromEntries(GRUPOS_CANAL.map((g) => [g.chave, medirGrupo(validos.filter((r) => r.grupo === g.chave))]));
  const dias = [...new Set(validos.map((r) => r.dia))].sort().reverse();
  const porNoite = dias.map((dia) => {
    const doDia = validos.filter((r) => r.dia === dia);
    return {
      dia,
      grupos: Object.fromEntries(GRUPOS_CANAL.map((g) => [g.chave, medirGrupo(doDia.filter((r) => r.grupo === g.chave))])),
      pedidos: Object.fromEntries(GRUPOS_CANAL.map((g) => [g.chave, doDia.filter((r) => r.grupo === g.chave)])),
    };
  });
  const entrega = validos.filter((r) => r.grupo !== "salao");
  const listas = Object.fromEntries(GRUPOS_CANAL.map((g) => [g.chave, validos.filter((r) => r.grupo === g.chave)]));
  return { total, porNoite, listas, despachoDelivery: medirGrupo(entrega).despacho };
}

// Tipo de cada pedido (delivery, retirada, mesa) vem do pedido completo.
async function buscarTiposPedido(inicio, fim) {
  const mapa = {};
  const passo = 1000;
  for (let de = 0; de < 20000; de += passo) {
    const { data, error } = await supabase.from("pedidos_cache")
      .select("id, tipo:payload->>order_type")
      .gte("dia", somarDias(inicio, -1)).lte("dia", somarDias(fim, 1))
      .order("id").range(de, de + passo - 1);
    if (error || !data) break;
    for (const r of data) if (r.tipo) mapa[String(r.id)] = r.tipo;
    if (data.length < passo) break;
  }
  return mapa;
}

function corPct(v, bom, medio) {
  if (v === null || v === undefined) return "#8A8778";
  return v >= bom ? "#2F8F5B" : v >= medio ? "#B7791F" : "#C4432B";
}
function corAcima(v) {
  if (v === null || v === undefined) return "#8A8778";
  return v <= 0.1 ? "#2F8F5B" : v <= 0.25 ? "#B7791F" : "#C4432B";
}
function corMin(v, vermelho) {
  if (v === null || v === undefined) return "#8A8778";
  return v > vermelho ? "#C4432B" : v > vermelho / 2 ? "#B7791F" : "#2F8F5B";
}
function fmtPct(v) { return v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`; }
function fmtMin(v) { return v === null || v === undefined ? "—" : `${min1(v)} min`; }

function Indicador({ label, valor, cor, nota }) {
  return (
    <div style={{ background: "#FBF8F0", borderRadius: 9, padding: "10px 12px" }}>
      <div style={{ fontSize: 12, color: "#6B6558" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: cor || "#2B2A26", fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      {nota && <div style={{ fontSize: 11, color: "#8A8778" }}>{nota}</div>}
    </div>
  );
}

// Lista de pedidos de uma noite/canal, uma barra por pedido:
//   laranja/vermelho = tempo na cozinha (vermelho passou de 12 min, verde dentro)
//   azul             = esperando o motoboy (só delivery)
//   tracejado        = o limite de 12 min
const fmtHoraCurta = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
function horaCurta(iso) { return iso ? fmtHoraCurta.format(new Date(iso)) : "—"; }

function ListaPedidos({ pedidos, salao }) {
  const [aberto, setAberto] = useState(null);
  const linhas = (pedidos || []).map((r) => {
    const coz = minutos(r.aceito_em, r.pronto_em);
    const esp = salao ? null : minutos(r.pronto_em, r.saiu_em);
    const nomes = [...new Set((r.itens || []).map((i) => i.nome).filter(Boolean))];
    return {
      r, nomes,
      coz: coz !== null && coz > 0 && coz <= 120 ? coz : null,
      esp: esp !== null && esp >= 0 && esp <= 120 ? esp : null,
    };
  }).filter((l) => l.r.aceito_em || l.r.pronto_em);
  linhas.sort((a, b) => {
    if ((a.coz === null) !== (b.coz === null)) return a.coz === null ? 1 : -1;
    return ((b.coz || 0) + (b.esp || 0)) - ((a.coz || 0) + (a.esp || 0));
  });
  const escala = Math.max(30, ...linhas.map((l) => (l.coz || 0) + (l.esp || 0)));
  const pctDe = (m) => `${Math.max(0, (m / escala) * 100)}%`;
  const quadrado = (cor) => ({ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: cor, verticalAlign: -1, marginRight: 4 });

  if (linhas.length === 0) {
    return <div style={{ fontSize: 12.5, color: "#8A8778", padding: "8px 10px" }}>Nenhum pedido passou pelo KDS nesta noite.</div>;
  }
  return (
    <div style={{ background: "#FFFDF8", border: "1px solid #EFE9DA", borderRadius: 10, padding: "10px 12px", margin: "0 4px" }}>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11.5, color: "#6B6558", marginBottom: 8 }}>
        <span><span style={quadrado("#2F8F5B")} />cozinha no tempo</span>
        <span><span style={quadrado("#C4432B")} />cozinha passou de {LIMITES.preparo} min</span>
        {!salao && <span><span style={quadrado("#8DB8E6")} />esperando o motoboy</span>}
        <span style={{ color: "#C4432B" }}>┆ {LIMITES.preparo} min</span>
      </div>
      {linhas.map((l) => {
        const abertoAqui = aberto === l.r.pedido_id;
        const corCoz = l.coz !== null && l.coz > LIMITES.preparo ? "#C4432B" : "#2F8F5B";
        return (
          <div key={l.r.pedido_id} style={{ borderTop: "1px solid #F4EEE3" }}>
            <div onClick={() => setAberto(abertoAqui ? null : l.r.pedido_id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(abertoAqui ? null : l.r.pedido_id); } }}
              role="button" tabIndex={0} aria-expanded={abertoAqui}
              style={{ display: "grid", gridTemplateColumns: "64px minmax(0, 160px) minmax(0, 1fr)", gap: 10,
                       alignItems: "center", padding: "6px 0", cursor: "pointer" }}>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>#{l.r.referencia || String(l.r.pedido_id).slice(-5)}</div>
              <div style={{ fontSize: 12, color: "#6B6558", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {l.nomes[0] || "—"}{l.nomes.length > 1 ? ` +${l.nomes.length - 1}` : ""}
              </div>
              {l.coz === null ? (
                <div style={{ height: 20, border: "1px dashed #CFC8B6", borderRadius: 4, fontSize: 11, color: "#8A8778",
                              lineHeight: "18px", paddingLeft: 8 }}>sem "pronto"</div>
              ) : (
                <div style={{ position: "relative", height: 20 }}>
                  <div style={{ display: "flex", height: 20 }}>
                    <div style={{ width: pctDe(l.coz), minWidth: 18, background: corCoz, color: "#FFFFFF", fontSize: 11,
                                  fontWeight: 700, lineHeight: "20px", paddingLeft: 5, boxSizing: "border-box",
                                  borderRadius: l.esp ? "4px 0 0 4px" : 4, whiteSpace: "nowrap", overflow: "hidden" }}>
                      {Math.round(l.coz)}
                    </div>
                    {l.esp !== null && l.esp > 0 && (
                      <div style={{ width: pctDe(l.esp), minWidth: 18, background: "#8DB8E6", color: "#0C447C", fontSize: 11,
                                    fontWeight: 700, lineHeight: "20px", paddingLeft: 5, boxSizing: "border-box",
                                    borderRadius: "0 4px 4px 0", whiteSpace: "nowrap", overflow: "hidden" }}>
                        {Math.round(l.esp)}
                      </div>
                    )}
                  </div>
                  <div style={{ position: "absolute", left: pctDe(LIMITES.preparo), top: -3, bottom: -3,
                                borderLeft: "1.5px dashed #C4432B" }} />
                </div>
              )}
            </div>
            {abertoAqui && (
              <div style={{ padding: "4px 0 10px 74px", fontSize: 12.5, color: "#3D3B34", lineHeight: 1.6 }}>
                <div>{l.nomes.join(", ") || "Sem itens registrados"}</div>
                <div style={{ color: "#6B6558", marginTop: 2 }}>
                  aceito {horaCurta(l.r.aceito_em)} · pronto {horaCurta(l.r.pronto_em)}
                  {!salao && ` · saiu ${horaCurta(l.r.saiu_em)}`}
                  {` · fechado ${horaCurta(l.r.fechado_em)}`}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Todos os pedidos que passaram do limite, com quanto passou (21/12/2026).
// Salão: só a cozinha. Delivery: cozinha e espera do motoboy.
function PassaramLista({ pedidos, salao }) {
  const linhas = (pedidos || []).map((r) => {
    const coz = minutos(r.aceito_em, r.pronto_em);
    const esp = salao ? null : minutos(r.pronto_em, r.saiu_em);
    const c = coz !== null && coz > 0 && coz <= 120 ? coz : null;
    const e = esp !== null && esp >= 0 && esp <= 120 ? esp : null;
    const pc = c !== null && c > LIMITES.preparo ? c - LIMITES.preparo : 0;
    const pe = e !== null && e > LIMITES.despacho ? e - LIMITES.despacho : 0;
    return { r, c, e, pc, pe, nomes: [...new Set((r.itens || []).map((i) => i.nome).filter(Boolean))] };
  });
  // Por faixa de hora do aceite: quantos passaram de quantos medidos.
  const faixaDe = (iso) => {
    if (!iso) return null;
    const h = Number(fmtHoraSP.format(new Date(iso)));
    return h < 5 ? "madrugada" : `${h}h`;
  };
  const porHora = {};
  for (const l of linhas) {
    if (l.c === null && l.e === null) continue;
    const f = faixaDe(l.r.aceito_em);
    if (!f) continue;
    const x = (porHora[f] ||= { medidos: 0, passou: 0 });
    x.medidos += 1;
    if (l.pc > 0 || l.pe > 0) x.passou += 1;
  }
  const ordemFaixa = (f) => (f === "madrugada" ? 99 : parseInt(f, 10));
  const faixas = Object.entries(porHora).sort((a, b) => ordemFaixa(a[0]) - ordemFaixa(b[0]));
  const piorFaixa = faixas.filter(([, x]) => x.medidos >= 3).sort((a, b) => b[1].passou / b[1].medidos - a[1].passou / a[1].medidos)[0];
  const passaram = linhas.filter((l) => l.pc > 0 || l.pe > 0)
    .sort((a, b) => (b.pc + b.pe) - (a.pc + a.pe));
  const tdx = { padding: "6px 6px", borderBottom: "1px solid #F4EEE3", fontVariantNumeric: "tabular-nums", fontSize: 12.5 };
  if (passaram.length === 0) {
    return <div style={{ fontSize: 12.5, color: "#2F8F5B", padding: "6px 0" }}>Nenhum pedido passou do limite no período.</div>;
  }
  const passou = (v, extra) => (v === null ? <span style={{ color: "#8A8778" }}>—</span> : extra > 0
    ? <span><b style={{ color: "#C4432B" }}>{Math.round(v)} min</b> <span style={{ color: "#C4432B", fontSize: 11.5 }}>(+{Math.round(extra)})</span></span>
    : <span style={{ color: "#2F8F5B" }}>{Math.round(v)} min</span>);
  return (
    <>
    {faixas.length > 0 && (
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 11.5, color: "#6B6558", marginBottom: 5 }}>
          Em que horário passam mais · passaram / medidos{piorFaixa ? ` · pior horário: ${piorFaixa[0]}` : ""}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {faixas.map(([f, x]) => {
            const t = x.medidos ? x.passou / x.medidos : 0;
            const cor = t >= 0.5 ? "#C4432B" : t >= 0.25 ? "#B7791F" : "#2F8F5B";
            return (
              <div key={f} style={{ border: `1px solid ${cor}`, borderRadius: 8, padding: "4px 9px", fontSize: 12, minWidth: 64, textAlign: "center",
                                    background: piorFaixa && piorFaixa[0] === f ? "#FDECEA" : "#FFFFFF" }}>
                <div style={{ fontWeight: 800 }}>{f}</div>
                <div style={{ color: cor, fontWeight: 700 }}>{x.passou}/{x.medidos}</div>
              </div>
            );
          })}
        </div>
      </div>
    )}
    <div style={{ overflowX: "auto", maxHeight: 420, overflowY: "auto", border: "1px solid #F0EBDD", borderRadius: 8 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 600 }}>
        <thead>
          <tr style={{ position: "sticky", top: 0, background: "#FFFDF8" }}>
            <th style={{ ...th, fontSize: 11 }}>Noite</th>
            <th style={{ ...th, fontSize: 11 }}>Pedido</th>
            <th style={{ ...th, fontSize: 11 }}>Itens</th>
            <th style={{ ...th, fontSize: 11 }}>Horários</th>
            <th style={{ ...th, fontSize: 11, textAlign: "right" }}>Cozinha</th>
            {!salao && <th style={{ ...th, fontSize: 11, textAlign: "right" }}>Esperou motoboy</th>}
          </tr>
        </thead>
        <tbody>
          {passaram.map((l) => (
            <tr key={l.r.pedido_id}>
              <td style={{ ...tdx, whiteSpace: "nowrap" }}>{diaDaSemana(l.r.dia)} {dataCurta(l.r.dia)}</td>
              <td style={{ ...tdx, fontWeight: 700 }}>#{l.r.referencia || String(l.r.pedido_id).slice(-5)}</td>
              <td style={{ ...tdx, color: "#6B6558", maxWidth: 240 }}>{l.nomes.join(", ") || "—"}</td>
              <td style={{ ...tdx, color: "#6B6558", whiteSpace: "nowrap", fontSize: 11.5 }}>
                aceito {horaCurta(l.r.aceito_em)} · pronto {horaCurta(l.r.pronto_em)}{!salao && ` · saiu ${horaCurta(l.r.saiu_em)}`}
              </td>
              <td style={{ ...tdx, textAlign: "right", whiteSpace: "nowrap" }}>{passou(l.c, l.pc)}</td>
              {!salao && <td style={{ ...tdx, textAlign: "right", whiteSpace: "nowrap" }}>{passou(l.e, l.pe)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function SalaoDelivery({ c }) {
  const [aberto, setAberto] = useState(null);
  const s = c.total.salao;
  return (
    <>
      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>O caminho do salão</span>
          <span style={{ fontSize: 12, color: "#8A8778" }}>bateu o sino = foi pra mesa</span>
        </div>

        <div style={{ fontSize: 12, color: "#6B6558", marginBottom: 6 }}>Quantas comandas foram medidas</div>
        {(() => {
          const total = s.pedidos || 1;
          const faltou = Math.max(0, s.fluxo - s.comPronto);
          const barra = (n, fundo, cor, texto, nota, corNota) => (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: `${Math.max(18, (n / total) * 100)}%`, background: fundo, color: cor, borderRadius: 5,
                            padding: "5px 9px", fontSize: 12.5, whiteSpace: "nowrap", boxSizing: "border-box" }}>
                <b>{n}</b> {texto}
              </div>
              {nota && <span style={{ fontSize: 11.5, color: corNota || "#6B6558" }}>{nota}</span>}
            </div>
          );
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 16 }}>
              {barra(s.pedidos, "#F1ECE0", "#3D3B34", "comandas no salão, balcão e retirada")}
              {s.semKds > 0 && barra(s.semKds, "#DCD6C8", "#3D3B34", "lançadas já fechadas no caixa", "não passam pelo KDS")}
              {barra(s.fluxo, "#BFD6EE", "#1F3F60", "foram para o KDS")}
              {barra(s.comPronto, s.pct >= 0.9 ? "#2F8F5B" : "#C4432B", "#FFFFFF", 'com "pronto"',
                `${fmtPct(s.pct)} · meta 90%${faltou ? ` · ${faltou} bateram o sino e não marcaram` : ""}`,
                s.pct >= 0.9 ? "#2F8F5B" : "#A32D2D")}
            </div>
          );
        })()}

        <div style={{ fontSize: 12, color: "#6B6558", marginBottom: 6 }}>Tempo da cozinha até a mesa · metade das comandas</div>
        {s.preparo == null ? (
          <div style={{ fontSize: 12.5, color: "#8A8778" }}>Sem comandas com "pronto" no período.</div>
        ) : (
          <>
            <div style={{ position: "relative", height: 40, background: "#F4EEE3", borderRadius: 8 }}>
              <div style={{ position: "absolute", left: 0, top: 0, bottom: 0,
                            width: `${Math.max(14, Math.min(100, (s.preparo / Math.max(LIMITES.preparo, s.preparo)) * 100))}%`,
                            background: s.preparo > LIMITES.preparo ? "#C4432B" : "#2F8F5B", borderRadius: 8, color: "#FFFFFF",
                            padding: "4px 9px", boxSizing: "border-box", lineHeight: 1.15 }}>
                <div style={{ fontSize: 10.5 }}>cozinha → mesa</div>
                <div style={{ fontSize: 14, fontWeight: 800 }}>{Math.round(s.preparo)} min</div>
              </div>
              <div style={{ position: "absolute", left: `${Math.min(100, (LIMITES.preparo / Math.max(LIMITES.preparo, s.preparo)) * 100)}%`,
                            top: -4, bottom: -4, borderLeft: "2px dashed #C4432B" }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#6B6558", marginTop: 4 }}>
              <span>{fmtPct(s.acima)} das comandas passaram de {LIMITES.preparo} min</span>
              <span style={{ color: "#A32D2D" }}>limite {LIMITES.preparo}{LIMITES.daMeta ? " · meta do Placar" : ""}</span>
            </div>
          </>
        )}

        <div style={{ fontSize: 12, color: "#6B6558", margin: "14px 0 6px" }}>Comandas que passaram do limite · da que mais passou para a que menos passou</div>
        <PassaramLista pedidos={c.listas.salao} salao />
      </div>

      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>O caminho do delivery</span>
          <span style={{ fontSize: 12, color: "#8A8778" }}>metade dos pedidos ficou dentro destes tempos</span>
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11.5, color: "#6B6558", marginBottom: 12 }}>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#2F8F5B", verticalAlign: -1, marginRight: 4 }} />dentro do limite</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#C4432B", verticalAlign: -1, marginRight: 4 }} />passou do limite</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#BFD6EE", verticalAlign: -1, marginRight: 4 }} />na rua</span>
        </div>
        {GRUPOS_CANAL.filter((g) => g.chave !== "salao").map((g) => (
          <div key={g.chave}>
            <CaminhoDelivery g={g} m={c.total[g.chave]} />
            <button onClick={() => setAberto(aberto === `passou-${g.chave}` ? null : `passou-${g.chave}`)}
              style={{ border: "1px solid #E8E2D2", background: "#FFFFFF", borderRadius: 8, padding: "6px 11px", fontSize: 12.5,
                       fontWeight: 700, cursor: "pointer", fontFamily: "inherit", margin: "-8px 0 14px" }}>
              {aberto === `passou-${g.chave}` ? "esconder" : "ver"} os pedidos de {g.label.toLowerCase()} que passaram do limite
            </button>
            {aberto === `passou-${g.chave}` && (
              <div style={{ margin: "-6px 0 16px" }}><PassaramLista pedidos={c.listas[g.chave]} /></div>
            )}
          </div>
        ))}
        <div style={{ fontSize: 12, color: "#6B6558", lineHeight: 1.55 }}>
          Cozinha: do aceite ao "pronto". Esperando motoboy: do "pronto" até sair. Na rua: da saída até o pedido ser concluído.
          Limites{LIMITES.daMeta ? " de Placar → Metas" : " padrão"}: cozinha {LIMITES.preparo} min; motoboy {LIMITES.despacho} min
          {LIMITES.daMeta ? ` ("Tempo até sair" menos a cozinha)` : ""}. Salão e retirada não entram aqui.
        </div>
      </div>

      {c.porNoite.length > 1 && (
        <div style={{ ...cardStyle, marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <div style={rotulo}>Noite a noite · salão e delivery</div>
            <div style={{ fontSize: 12, color: "#8A8778" }}>toque numa linha para ver os pedidos</div>
          </div>
          <table style={tabela}>
            <thead>
              <tr>
                <th style={th}>Noite</th>
                <th style={th}></th>
                <th style={{ ...th, textAlign: "right" }}>"Pronto" marcado</th>
                <th style={{ ...th, textAlign: "right" }}>Tempo na cozinha</th>
                <th style={{ ...th, textAlign: "right" }}>Acima de {LIMITES.preparo} min</th>
                <th style={{ ...th, textAlign: "right" }}>Esperando o motoboy</th>
                <th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {c.porNoite.flatMap((n) => GRUPOS_CANAL.filter((g) => n.grupos[g.chave].pedidos > 0).flatMap((g, i) => {
                const m = n.grupos[g.chave];
                const chaveLinha = `${n.dia}-${g.chave}`;
                const aberta = aberto === chaveLinha;
                const linha = (
                  <tr key={chaveLinha} onClick={() => setAberto(aberta ? null : chaveLinha)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(aberta ? null : chaveLinha); } }}
                    tabIndex={0} role="button" aria-expanded={aberta} title="Ver os pedidos"
                    style={{ cursor: "pointer", background: aberta ? "#FBF3D9" : undefined }}>
                    <td style={{ ...td, fontWeight: 700 }}>{i === 0 ? `${diaDaSemana(n.dia)} ${dataCurta(n.dia)}` : ""}</td>
                    <td style={td}>{g.label}</td>
                    <td style={{ ...td, textAlign: "right", color: corPct(m.pct, 0.9, 0.7), fontWeight: 700 }}>{m.fluxo ? `${m.comPronto} de ${m.fluxo} · ${fmtPct(m.pct)}` : "—"}</td>
                    <td style={{ ...td, textAlign: "right", color: corMin(m.preparo, LIMITES.preparo) }}>{fmtMin(m.preparo)}</td>
                    <td style={{ ...td, textAlign: "right", color: corAcima(m.acima) }}>{fmtPct(m.acima)}</td>
                    <td style={{ ...td, textAlign: "right", color: g.chave === "salao" ? "#8A8778" : corMin(m.despacho, LIMITES.despacho) }}>
                      {g.chave === "salao" ? "—" : fmtMin(m.despacho)}
                    </td>
                    <td style={{ ...td, width: 24, color: "#8A8778", fontSize: 16 }}>{aberta ? "▾" : "›"}</td>
                  </tr>
                );
                if (!aberta) return [linha];
                return [linha, (
                  <tr key={`${chaveLinha}-lista`}>
                    <td colSpan={7} style={{ padding: "4px 0 14px", borderBottom: "1px solid #F4EEE3" }}>
                      <ListaPedidos pedidos={n.pedidos[g.chave]} salao={g.chave === "salao"} />
                    </td>
                  </tr>
                )];
              }))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Analise({ setores, editar, aoMapear }) {
  const [periodo, setPeriodo] = useState("7");
  const [linhas, setLinhas] = useState([]);
  const [entregas, setEntregas] = useState([]);
  const [escalados, setEscalados] = useState([]);
  const [pessoas, setPessoas] = useState([]);
  const [tipos, setTipos] = useState({});
  const [falta238, setFalta238] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [verExplicacao, setVerExplicacao] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const { inicio, fim } = intervaloDoPeriodo(periodo);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro("");
    (async () => {
      const [{ data, error }, ent, esc, pes, tip] = await Promise.all([
        supabase.rpc("desempenho_cardapioweb", { p_inicio: inicio, p_fim: fim }),
        supabase.rpc("desempenho_entregas", { p_inicio: inicio, p_fim: fim }),
        supabase.rpc("desempenho_escalados", { p_inicio: inicio, p_fim: fim }),
        supabase.from("pessoas").select("id, nome").eq("ativo", true).order("nome"),
        buscarTiposPedido(inicio, fim),
      ]);
      if (!vivo) return;
      setTipos(tip || {});
      setFalta238(!!(ent.error || esc.error));
      setEntregas(ent.data || []);
      setEscalados(esc.data || []);
      setPessoas(pes.data || []);
      if (error) {
        setErro(/desempenho_cardapioweb/.test(error.message || "")
          ? "Falta rodar a migração 175 no Supabase."
          : error.message);
      }
      setLinhas(data || []);
      setCarregando(false);
    })();
    return () => { vivo = false; };
  }, [inicio, fim, recarga]);

  const a = useMemo(() => analisar(linhas, setores), [linhas, setores]);
  const ent = useMemo(() => analisarEntrega(linhas, entregas), [linhas, entregas]);
  const [limites, setLimites] = useState(() => ({ ...LIMITES }));
  useEffect(() => {
    let vivo = true;
    carregarLimites().then((l) => { if (vivo) setLimites(l); });
    return () => { vivo = false; };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const canais = useMemo(() => analisarCanais(linhas, tipos), [linhas, tipos, limites]);

  // Quem estava em cada estação: {estacao: {nome: noites}} e {dia: {estacao: [nomes]}}
  const { noitesPorPessoa, escalaDaNoite, diasComEscala } = useMemo(() => {
    const noitesPorPessoa = {}, escalaDaNoite = {};
    for (const e of escalados) {
      if (!e.estacao) continue;
      const nome = primeiroNome(e.nome);
      const m = (noitesPorPessoa[e.estacao] ||= {});
      m[nome] = (m[nome] || 0) + 1;
      ((escalaDaNoite[e.dia] ||= {})[e.estacao] ||= []).push(nome);
    }
    return { noitesPorPessoa, escalaDaNoite, diasComEscala: new Set(escalados.map((e) => e.dia)) };
  }, [escalados]);

  async function nomearEntregador(driverId, pessoaId) {
    const p = pessoas.find((x) => x.id === pessoaId);
    const { error } = await supabase.from("entregadores_cardapioweb").upsert({
      driver_id: driverId, pessoa_id: pessoaId || null, nome: p?.nome || null,
      atualizado_em: new Date().toISOString(),
    });
    if (error) { setErro(error.message); return; }
    setRecarga((n) => n + 1);
  }
  const pouco = a.cobertura < COBERTURA_MINIMA || a.medidos < PEDIDOS_MINIMOS;
  const pct = Math.round(a.cobertura * 100);
  const corteNoMeio = inicio < TROCA_KDS;

  const tetoHora = Math.max(1, ...a.porHora.map((h) => h.mediana || 0));
  const piorHora = a.porHora.reduce((m, h) => ((h.mediana || 0) > (m?.mediana || 0) ? h : m), null);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {PERIODOS.map((p) => (
          <button key={p.chave} onClick={() => setPeriodo(p.chave)}
            style={{ ...chip, ...(periodo === p.chave ? chipAtivo : {}) }}>
            {p.label}
          </button>
        ))}
      </div>

      {erro && <div style={avisoErro}><AlertTriangle size={16} /> {erro}</div>}

      {carregando ? (
        <div style={vazio}><Loader2 size={16} /> Carregando…</div>
      ) : a.total === 0 ? (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div>Nenhum pedido do CardápioWeb entre {dataCurta(inicio)} e {dataCurta(fim)}.</div>
        </div>
      ) : (
        <>
          {/* Salão × delivery: no salão o "pronto" já é a entrega. */}
          <SalaoDelivery c={canais} />

          {/* Cobertura do "pronto": é ela que diz se o resto vale. */}
          <div style={{ ...cardStyle, marginBottom: 12,
                        ...(pouco ? { background: "#FBF3D9", borderColor: "#E8D48A" } : { background: "#EAF6EF", borderColor: "#BFE0CE" }) }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap",
                          color: pouco ? "#7A6A1E" : "#2F8F5B" }}>
              <span style={{ fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                {pouco ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
                "Pronto" marcado em {a.medidos} de {a.fluxo} pedidos ({pct}%)
              </span>
              <span style={{ fontSize: 12 }}>meta: 90%</span>
            </div>
            <div style={{ height: 6, background: "#FFFFFF", borderRadius: 3, margin: "9px 0 7px" }}>
              <div style={{ width: `${Math.min(100, pct)}%`, height: 6, borderRadius: 3,
                            background: pouco ? "#854F0B" : "#2F8F5B" }} />
            </div>
            <div style={{ fontSize: 12, color: pouco ? "#7A6A1E" : "#2F6B45", lineHeight: 1.55 }}>
              Só pedido com "pronto" no KDS do CardápioWeb entra no tempo de cozinha.
              {pouco && " Com menos de 70%, o tempo por setor ainda oscila: vale cobrar o \"pronto\" em todo pedido."}
              {a.semTempo > 0 && ` ${a.semTempo} ${a.semTempo === 1 ? "mesa lançada já fechada não tem" : "mesas lançadas já fechadas não têm"} tempo e não ${a.semTempo === 1 ? "conta" : "contam"}.`}
              {a.foraSemPreparo > 0 && ` ${a.foraSemPreparo} ${a.foraSemPreparo === 1 ? "pedido só de produto sem preparo (refrigerante, chopp, água…) ficou" : "pedidos só de produto sem preparo (refrigerante, chopp, água…) ficaram"} de fora: não passam por estação nenhuma.`}
              {corteNoMeio && ` Antes de ${dataCurta(TROCA_KDS)} a cozinha marcava no tablet do painel, e o "pronto" do CardápioWeb quase não aparece nesses dias — os tempos exatos deles estão em "Antes da troca".`}
            </div>
          </div>

          {falta238 && (
            <div style={{ ...avisoAmarelo, marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>Falta rodar a migração 238 no Supabase: sem ela não aparecem a entrega por entregador nem quem estava em cada estação.</div>
            </div>
          )}

          {/* 1. Como ler: as quatro etapas, com o número de cada uma */}
          <div style={{ ...cardStyle, marginBottom: 12, background: "#FBF8F0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div style={rotulo}>O caminho do pedido · mediana</div>
              <button onClick={() => setVerExplicacao((v) => !v)}
                style={{ border: "none", background: "none", color: "#6B6558", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                {verExplicacao ? "esconder explicação" : "como ler esta tela"}
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
              <Etapa label="1 · Chegou → aceito" valor={a.etapas.aceitar} nota="quem aceita: o caixa" />
              <Etapa label="2 · Aceito → pronto" valor={a.etapas.cozinha} nota="preparo nas estações" />
              <Etapa label="3 · Pronto → saiu" valor={ent.esperando ?? canais.despachoDelivery} nota="esperando o entregador · só delivery" />
              <Etapa label="4 · Saiu → entregue" valor={ent.naRua} nota="na rua · entregador da casa" />
            </div>
            {verExplicacao && (
              <div style={{ fontSize: 13, color: "#3D3B34", lineHeight: 1.65, marginTop: 12 }}>
                Cada etapa é um toque no CardápioWeb, e o painel mede o tempo entre um toque e outro:
                <ol style={{ margin: "6px 0 0", paddingLeft: 20 }}>
                  <li><b>Preparo</b> começa quando o pedido é aceito e termina quando alguém toca em <b>"pronto"</b> no KDS.
                    Se ninguém toca, o pedido fica de fora da conta. Por isso o quadro de "pronto" logo abaixo é o primeiro a olhar.</li>
                  <li>Quando o lanche vai para <b>duas estações ao mesmo tempo</b> (hambúrguer na chapa, batata na cozinha), as duas
                    trabalham juntas. O pedido fica pronto quando <b>a mais lenta</b> termina, e não pela soma das duas.
                    O quadro "Tempo de cada estação" separa quanto cada uma pesa.</li>
                  <li><b>Saiu</b> é quando o pedido é despachado com um entregador. <b>Entregue</b> é quando o pedido é concluído.
                    Para o tempo de entrega ficar certo, o pedido precisa ser concluído na hora da entrega, e não na volta do entregador.</li>
                </ol>
              </div>
            )}
          </div>

          {/* 2. Quem não está marcando "pronto" */}
          {a.prontoPorEstacao.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div style={rotulo}>Quem não está marcando "pronto"</div>
              <table style={tabela}>
                <thead>
                  <tr>
                    <th style={th}>Estação</th>
                    <th style={{ ...th, textAlign: "right" }}>Pedidos com itens dela</th>
                    <th style={{ ...th, textAlign: "right" }}>Com "pronto"</th>
                    <th style={th}></th>
                    <th style={th}>Na estação nessas noites</th>
                  </tr>
                </thead>
                <tbody>
                  {[...a.prontoPorEstacao].sort((x, y) => x.pct - y.pct).map((e) => {
                    const pctE = Math.round((e.pct || 0) * 100);
                    const cor = e.pct >= 0.9 ? "#2F8F5B" : e.pct >= 0.5 ? "#B7791F" : "#C4432B";
                    const gente = Object.entries(noitesPorPessoa[e.chave] || {}).sort((x, y) => y[1] - x[1]);
                    return (
                      <tr key={e.chave}>
                        <td style={{ ...td, fontWeight: 700 }}>{e.label}</td>
                        <td style={{ ...td, textAlign: "right" }}>{e.pedidos}</td>
                        <td style={{ ...td, textAlign: "right", color: cor, fontWeight: 700 }}>{e.com} · {pctE}%</td>
                        <td style={td}>
                          <div style={{ width: 110, height: 8, borderRadius: 4, background: "#EFE9DA", overflow: "hidden" }}>
                            <div style={{ width: `${pctE}%`, height: 8, background: cor }} />
                          </div>
                        </td>
                        <td style={{ ...td, fontSize: 12.5 }}>
                          {gente.length
                            ? gente.map(([n, q]) => `${n} (${q} ${q === 1 ? "noite" : "noites"})`).join(", ")
                            : <span style={{ color: "#8A8778" }}>ninguém nesta estação na Escala do dia</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {a.porNoite.length > 1 && (
                <>
                  <div style={{ ...rotulo, marginTop: 18 }}>Noite a noite</div>
                  <table style={tabela}>
                    <thead>
                      <tr>
                        <th style={th}>Noite</th>
                        <th style={{ ...th, textAlign: "right" }}>Pedidos</th>
                        <th style={{ ...th, textAlign: "right" }}>Com "pronto"</th>
                        <th style={th}>Estação que mais deixou passar</th>
                        <th style={th}>Quem estava nela</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.porNoite.map((n) => {
                        const pctN = n.pedidos ? n.com / n.pedidos : 0;
                        const nomes = n.pior ? (escalaDaNoite[n.dia]?.[n.pior.chave] || []) : [];
                        return (
                          <tr key={n.dia}>
                            <td style={td}>{diaDaSemana(n.dia)} {dataCurta(n.dia)}</td>
                            <td style={{ ...td, textAlign: "right" }}>{n.pedidos}</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 700,
                                         color: pctN >= 0.9 ? "#2F8F5B" : pctN >= 0.5 ? "#B7791F" : "#C4432B" }}>
                              {n.com} · {Math.round(pctN * 100)}%
                            </td>
                            <td style={td}>{n.pior ? `${n.pior.label} · ${n.pior.de - n.pior.faltou} de ${n.pior.de}` : "—"}</td>
                            <td style={{ ...td, fontSize: 12.5 }}>
                              {!n.pior ? "—"
                                : nomes.length ? nomes.join(", ")
                                : <span style={{ color: "#8A8778" }}>{diasComEscala.has(n.dia) ? "ninguém nesta estação na escala" : "escala não lançada"}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
              <div style={{ background: "#FFF6DC", border: "1px solid #F0D98A", borderRadius: 10, padding: "10px 14px",
                            fontSize: 12.5, lineHeight: 1.6, marginTop: 12, color: "#5E5218" }}>
                O CardápioWeb <b>não diz quem tocou</b> em "pronto", e o "pronto" vale para o pedido inteiro, não para cada item.
                Por isso a tela cruza o pedido com a <b>Escala do dia</b>: um pedido sem "pronto" conta para cada estação
                que tinha itens nele, e aparece quem estava nessa estação naquela noite.
              </div>
            </div>
          )}

          <div style={{ ...cardStyle, marginBottom: 12 }}>
            <div style={rotulo}>Tempo de cada estação · estimado</div>
            {a.base === null ? (
              <div style={{ fontSize: 13, color: "#8A8778" }}>
                Ainda não há pedidos com "pronto" e setor suficientes para separar o tempo de cada estação.
              </div>
            ) : (
              <>
                <table style={tabela}>
                  <thead>
                    <tr>
                      <th style={th}>Estação</th>
                      <th style={{ ...th, textAlign: "right" }}>Tempo sozinha</th>
                      <th style={{ ...th, textAlign: "right" }}>Quanto atrasa o pedido</th>
                      <th style={{ ...th, textAlign: "right" }}>Pedidos medidos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.porSetor.map((s) => {
                      const ehPior = a.pior?.chave === s.chave;
                      const so = a.sozinha[s.chave] || { n: 0, mediana: null };
                      const pouca = s.n < PEDIDOS_POR_SETOR;
                      return (
                        <tr key={s.chave}>
                          <td style={{ ...td, fontWeight: ehPior ? 800 : 600 }}>{s.label}</td>
                          <td style={{ ...td, textAlign: "right" }}>
                            {so.n >= 3 ? <b>{min1(so.mediana)} min</b> : <span style={{ color: "#8A8778" }}>—</span>}
                            <div style={{ fontSize: 11, color: "#8A8778" }}>{so.n} {so.n === 1 ? "pedido só dela" : "pedidos só dela"}</div>
                          </td>
                          <td style={{ ...td, textAlign: "right", fontWeight: 700,
                                       color: pouca ? "#8A8778" : ehPior ? "#C4432B" : (s.soma || 0) > 0.5 ? "#B7791F" : "#2F8F5B" }}>
                            {pouca ? "pouco dado"
                              : (s.soma || 0) <= 0.3 ? "não atrasa"
                              : `+${min1(s.soma)} min`}
                          </td>
                          <td style={{ ...td, textAlign: "right", color: "#8A8778" }}>{s.n}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div style={{ background: "#EAF2FB", border: "1px solid #BFD6EE", borderRadius: 10, padding: "10px 14px",
                              fontSize: 12.5, lineHeight: 1.6, marginTop: 10, color: "#1F3F60" }}>
                  <b>Tempo sozinha:</b> quanto leva um pedido que passou <u>só</u> por essa estação, do aceite ao "pronto".<br />
                  <b>Quanto atrasa o pedido:</b> compara pedidos parecidos com e sem a estação. Quando o pedido vai para chapa e
                  cozinha ao mesmo tempo, ele fica pronto quando a mais lenta termina. Então "chapa +2 min" quer dizer que,
                  quando a chapa entra, o pedido sai em média 2 min mais tarde. Todo pedido já leva uns {min1(a.base)} min de
                  base (aceitar, montar, embalar).<br />
                  Cronômetro exato por estação só seria possível se o CardápioWeb avisasse quando cada área termina a sua parte,
                  e hoje ele não avisa. Com mais pedidos marcados, a estimativa fica mais firme.
                </div>
                {a.pior && !pouco && (
                  <div style={{ background: "#FDECEA", color: "#A32D2D", borderRadius: 9, padding: "10px 12px",
                                fontSize: 13, marginTop: 10, lineHeight: 1.55 }}>
                    <b>Onde melhorar: {a.pior.label}.</b> Pedido com {a.pior.label.toLowerCase()} leva {min1(a.pior.com)} min;
                    sem, {min1(a.pior.sem)}.
                    {a.produtoPesado && ` O item que mais pesa lá é ${a.produtoPesado.nome} (+${min1(a.produtoPesado.dif)} min em ${a.produtoPesado.n} pedidos).`}
                  </div>
                )}
              </>
            )}
          </div>

          {/* 4. Entrega, por entregador */}
          {ent.lista.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div style={rotulo}>Entrega · por entregador</div>
              <table style={tabela}>
                <thead>
                  <tr>
                    <th style={th}>Entregador</th>
                    <th style={{ ...th, textAlign: "right" }}>Entregas</th>
                    <th style={{ ...th, textAlign: "right" }}>Pronto esperando</th>
                    <th style={{ ...th, textAlign: "right" }}>Na rua</th>
                    <th style={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {ent.lista.map((g) => {
                    const suspeito = g.naRuaMed !== null && g.naRuaMed > NA_RUA_SUSPEITO;
                    return (
                      <tr key={g.chave}>
                        <td style={td}>
                          {g.casa && g.driver_id && editar ? (
                            <select value={pessoas.find((p) => p.nome === g.label)?.id || ""}
                              onChange={(e) => nomearEntregador(g.driver_id, e.target.value)}
                              style={{ border: "1px solid #E7E1D2", borderRadius: 8, padding: "4px 8px", fontSize: 12.5,
                                       background: "#FFFFFF", fontFamily: "inherit", maxWidth: 230 }}>
                              <option value="">{g.temNome ? g.label : `nº ${g.driver_id} → escolher a pessoa`}</option>
                              {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                            </select>
                          ) : g.casa && !g.driver_id ? (
                            <i style={{ color: "#6B6558" }}>{g.label}</i>
                          ) : g.label}
                        </td>
                        <td style={{ ...td, textAlign: "right" }}>{g.n}</td>
                        <td style={{ ...td, textAlign: "right" }}>{g.esperandoMed === null ? "—" : `${min1(g.esperandoMed)} min`}</td>
                        <td style={{ ...td, textAlign: "right", fontWeight: 700, color: suspeito ? "#C4432B" : "#22231F" }}>
                          {g.casa ? (g.naRuaMed === null ? "—" : `${min1(g.naRuaMed)} min`) : <span style={{ color: "#8A8778", fontWeight: 400 }}>com eles</span>}
                        </td>
                        <td style={td}>{suspeito && <span style={pilula}>conclui na volta?</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div style={{ background: "#FFF6DC", border: "1px solid #F0D98A", borderRadius: 10, padding: "10px 14px",
                            fontSize: 12.5, lineHeight: 1.6, marginTop: 12, color: "#5E5218" }}>
                <b>Pronto esperando</b> vai do "pronto" no KDS até o pedido sair com o entregador. <b>Na rua</b> vai da saída até
                o pedido ser concluído, e só conta para entregador da casa.<br />
                O CardápioWeb manda o <b>número</b> do entregador, não o nome. Escolha a pessoa uma vez em cada linha e o painel
                guarda. "Na rua" acima de {NA_RUA_SUSPEITO} min costuma ser pedido concluído na volta, e não na porta do cliente.
                Para medir certo, o pedido precisa ser concluído ao entregar.
              </div>
            </div>
          )}

          {a.combinacoes.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div style={rotulo}>Por combinação de setores</div>
              <table style={tabela}>
                <thead>
                  <tr>
                    <th style={th}>Pedido usa</th>
                    <th style={{ ...th, textAlign: "right" }}>Cozinha</th>
                    <th style={{ ...th, textAlign: "right" }}>Pedidos</th>
                  </tr>
                </thead>
                <tbody>
                  {a.combinacoes.map((c) => (
                    <tr key={c.setores.join("+")}>
                      <td style={td}>{c.setores.map((s) => <span key={s} style={pilula}>{s}</span>)}</td>
                      <td style={{ ...td, textAlign: "right", fontWeight: 700,
                                   color: a.etapas.cozinha !== null && c.mediana >= a.etapas.cozinha + 3 ? "#C4432B" : "#22231F" }}>
                        {min1(c.mediana)}
                      </td>
                      <td style={{ ...td, textAlign: "right", color: "#8A8778" }}>{c.n}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {a.porHora.some((h) => h.n > 0) && (
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div style={rotulo}>Por hora · cozinha mediana</div>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 80 }}>
                {a.porHora.map((h) => (
                  <div key={h.faixa} title={`${h.n} pedidos`}
                    style={{ flex: 1, height: `${Math.max(3, ((h.mediana || 0) / tetoHora) * 100)}%`,
                             background: h === piorHora ? "#D85A30" : "#C9BFA6", borderRadius: "3px 3px 0 0",
                             opacity: h.n === 0 ? 0.3 : 1 }} />
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                {a.porHora.map((h) => (
                  <div key={h.faixa} style={{ flex: 1, textAlign: "center", fontSize: 11, color: "#8A8778", lineHeight: 1.35 }}>
                    {h.faixa}<br />
                    <span style={{ color: h === piorHora ? "#C4432B" : "#6B6558", fontWeight: 700 }}>
                      {h.n ? `${min1(h.mediana)} min` : "—"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {a.lentos.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 12 }}>
              <div style={rotulo}>Pedidos mais lentos</div>
              {a.lentos.map((r, i) => (
                <div key={r.pedido_id} style={{ display: "flex", justifyContent: "space-between", gap: 8,
                                                 fontSize: 13, padding: "7px 0", alignItems: "center",
                                                 borderTop: i ? "1px solid #F4EEE3" : "none" }}>
                  <span>
                    {r.referencia || `#${r.pedido_id}`} · {fmtQuandoSP.format(new Date(r.aceito_em))}
                    {r.canal ? ` · ${r.canal}` : ""}{" "}
                    {r.setoresNomes.map((s) => <span key={s} style={pilula}>{s}</span>)}
                  </span>
                  <span style={{ fontWeight: 700, whiteSpace: "nowrap",
                                 color: a.etapas.cozinha !== null && r.cozinha >= a.etapas.cozinha * 1.5 ? "#C4432B" : "#22231F" }}>
                    {Math.round(r.cozinha)} min
                  </span>
                </div>
              ))}
            </div>
          )}

          {a.semSetor.length > 0 && (
            <div style={{ ...cardStyle, display: "flex", justifyContent: "space-between", alignItems: "center",
                          gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontSize: 13 }}>
                {a.semSetor.length} {a.semSetor.length === 1 ? "produto vendido sem setor fica" : "produtos vendidos sem setor ficam"} fora da conta
                <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 2 }}>
                  {a.semSetor.slice(0, 4).join(", ")}{a.semSetor.length > 4 ? "…" : ""}
                </div>
              </div>
              <button onClick={aoMapear} style={{ ...btnSec, padding: "8px 14px", fontSize: 13 }}>Mapear setores</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Etapa({ label, valor, nota }) {
  return (
    <div style={{ background: "#F7F1E6", borderRadius: 9, padding: "10px 12px" }}>
      <div style={{ fontSize: 12, color: "#6B6558" }}>{label}</div>
      <div style={{ fontSize: 21, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
        {valor === null ? "—" : `${min1(valor)} min`}
      </div>
      {nota && <div style={{ fontSize: 11, color: "#8A8778" }}>{nota}</div>}
    </div>
  );
}

// =====================================================================
// ANTES DA TROCA — os tempos exatos do tablet, até 28/10
// =====================================================================
function AntesDaTroca() {
  const [dia, setDia] = useState(ULTIMO_DIA_TABLET);
  return (
    <div>
      <div style={{ ...avisoAmarelo, marginBottom: 12 }}>
        <Clock size={16} />
        <div>
          Até {dataCurta(ULTIMO_DIA_TABLET)} a cozinha marcava "peguei" e "terminei" no tablet do painel.
          Estes são os tempos exatos por estação daquele período. Depois disso a cozinha passou para o
          KDS do CardápioWeb, e a análise está na aba Análise.
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <span style={{ fontSize: 13, color: "#6B6558" }}>Dia</span>
        <input type="date" value={dia} max={ULTIMO_DIA_TABLET}
          onChange={(e) => e.target.value && setDia(e.target.value)} style={inputStyle} />
      </div>
      <Hoje key={dia} dia={dia} />
    </div>
  );
}

// =====================================================================
// HOJE — como cada estação foi
// =====================================================================
function Hoje({ dia }) {
  const [linhas, setLinhas] = useState([]);
  const [espera, setEspera] = useState(null);
  const [ranking, setRanking] = useState([]);
  const [piores, setPiores] = useState([]);
  const [porLinha, setPorLinha] = useState([]);
  const [inicioMedicao, setInicioMedicao] = useState(null);
  const [fantasmas, setFantasmas] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [{ data: est, error: e1 }, { data: esp, error: e2 },
              { data: rank }, { data: piores }, { data: linhasProd },
              { data: cfg }, { data: tempos }, { data: fant }] = await Promise.all([
        supabase.rpc("desempenho_estacoes", { p_inicio: dia, p_fim: dia }),
        supabase.rpc("espera_montagem", { p_inicio: dia, p_fim: dia }),
        // 048, 049 e 050 sao opcionais para esta tela: se ainda nao rodaram,
        // os blocos novos somem e o resto continua igual. Erro aqui nao
        // quebra nada — por isso nenhum destes tem `error` lido.
        supabase.rpc("kds_ranking_pratos", { p_inicio: dia, p_fim: dia }),
        supabase.rpc("kds_pedidos_espera", { p_inicio: dia, p_fim: dia, p_limite: 6 }),
        supabase.rpc("kds_ranking_linhas", { p_inicio: dia, p_fim: dia }),
        supabase.from("kds_config").select("inicio_medicao").maybeSingle(),
        supabase.rpc("kds_tempo_estacao", { p_inicio: dia, p_fim: dia }),
        // migração 133; sem ela o bloco de fantasmas só não aparece
        supabase.rpc("fantasmas_do_dia", { p_dia: dia }),
      ]);
      if (!vivo) return;
      if (e1) setErro(e1.message);
      if (e2) setErro(e2.message);
      // desempenho_estacoes continua sendo a fonte de "segurou", que depende
      // de comparar itens do mesmo pedido. kds_tempo_estacao (051) traz o
      // tempo de um item medido item a item, que e o que nao dava pra obter
      // somando duas medias. Se a 051 nao rodou, `tempos` vem vazio e a
      // coluna cai no total antigo — a tela nao quebra, so fica menos exata.
      const porSetor = {};
      for (const t of tempos || []) porSetor[t.setor] = t;
      setLinhas((est || []).map((l) => ({ ...l, tempo: porSetor[l.setor] || null })));
      setEspera(Array.isArray(esp) ? esp[0] : esp);
      setRanking(rank || []);
      setPiores(piores || []);
      setPorLinha(linhasProd || []);
      setInicioMedicao(cfg?.inicio_medicao || null);
      setFantasmas(Array.isArray(fant) ? fant[0] : fant);
      setCarregando(false);
    })();
    return () => { vivo = false; };
  }, [dia]);

  if (carregando) return <div style={vazio}><Loader2 size={16} /> Carregando…</div>;

  const comDado = linhas.filter((l) => Number(l.itens) > 0);
  // O KDS foi zerado: numero de antes do corte e fila presa e treino, nao
  // desempenho. Se o dia aberto e anterior ao corte, a tela diz isso em vez
  // de deixar alguem ler um 34,8 min de fila como se fosse real.
  const corte = inicioMedicao ? new Date(inicioMedicao) : null;
  const antesDoCorte = corte && new Date(dia + "T23:59:59") < corte;

  return (
    <div>
      {erro && <div style={avisoErro}><AlertTriangle size={16} /> {erro}</div>}

      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between",
                    gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <div style={{ ...rotulo, marginBottom: 0 }}>Tempo médio de um item</div>
        {corte && (
          <div style={{ fontSize: 11, color: "#8A8778" }}>
            medindo desde {corte.toLocaleString("pt-BR", {
              day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
            })}
          </div>
        )}
      </div>

      {/* Pedido fantasma: só aparece quando houve. Zero fantasma não
          precisa de espaço na tela; três fantasmas numa noite, sim. */}
      {fantasmas && Number(fantasmas.total) > 0 && (
        <div style={{ ...cardStyle, marginBottom: 14, borderColor: "#EBC9C1", background: "#FDF4F1" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <Ghost size={16} color="#A32D2D" />
            <span style={{ fontSize: 20, fontWeight: 800, color: "#A32D2D",
                           fontVariantNumeric: "tabular-nums" }}>{fantasmas.total}</span>
            <span style={{ fontSize: 13, color: "#8E2420", fontWeight: 600 }}>
              pedido{Number(fantasmas.total) === 1 ? "" : "s"} fantasma neste dia
            </span>
          </div>
          {fantasmas.por_canal && Object.keys(fantasmas.por_canal).length > 0 && (
            <div style={{ fontSize: 11.5, color: "#6B6558", marginTop: 4 }}>
              {Object.entries(fantasmas.por_canal).map(([c, n]) => `${c}: ${n}`).join(" · ")}
            </div>
          )}
          {Array.isArray(fantasmas.ultimos) && fantasmas.ultimos.length > 0 && (
            <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 6, lineHeight: 1.7 }}>
              {fantasmas.ultimos.slice(0, 5).map((f, i) => (
                <div key={i}>
                  {f.hora} · {f.referencia || "sem referência"}
                  {f.setor ? ` · visto no ${f.setor}` : ""}
                </div>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11, color: "#8A8778", marginTop: 8, lineHeight: 1.55 }}>
            Fantasma repetido no mesmo canal é defeito de integração, não distração da
            equipe: vale conferir o CardápioWeb antes de cobrar alguém.
          </div>
        </div>
      )}

      {antesDoCorte && (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div>
            Este dia é anterior ao início da medição. O que aparece aqui é do período
            de treino e de fila presa — não vale como desempenho.
          </div>
        </div>
      )}

      {comDado.length === 0 ? (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div>
            Nenhuma produção marcada no tablet neste dia.
          </div>
        </div>
      ) : (
        <>
          <ColunasEstacao linhas={comDado} />

          {espera && Number(espera.pedidos_com_varias) > 0 && (
            <>
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6,
                            color: "#8A8778", fontWeight: 800, marginBottom: 8 }}>
                Espera de montagem
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Numero valor={`${min1(espera.espera_media_min)} min`} label="Média por pedido" alerta />
                <Numero valor={`${min1(espera.espera_p90_min)} min`} label="P90" alerta />
                <Numero valor={`${min1(espera.espera_total_horas)} h`} label="Somado no dia" />
                <Numero valor={`${espera.pct_varias_estacoes || 0}%`} label="Pedidos com 2+ estações" />
              </div>
              <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
                É o tempo em que a comida ficou pronta esperando o resto do pedido.
                Não dá pra zerar — pedido de quatro estações sempre tem alguma espera —
                mas dá pra escalonar: se a chapa leva 9 min e a batata 4, a cozinha não
                devia começar a batata no minuto zero.
              </div>
            </>
          )}

          <MaisLentoPorLinha linhas={porLinha} />
          <PontosMelhoria estacoes={comDado} porLinha={porLinha} />

          <PioresPedidos pedidos={piores} />
          <MaisLentosRapidos pratos={ranking} />

          <ComoLer estacoes={comDado} temLinhas={porLinha.length > 0} />
        </>
      )}
    </div>
  );
}

// =====================================================================
// PIORES PEDIDOS — onde a comida mais esperou hoje
//
// A tabela de estações diz ONDE o tempo vai. Esta lista diz em QUAL pedido,
// e abre a linha do tempo dele. Sem isso, "a espera média foi 7 minutos"
// não aponta para nada que dê pra investigar na segunda-feira.
// =====================================================================
function PioresPedidos({ pedidos }) {
  const [aberto, setAberto] = useState(null);
  if (!pedidos || pedidos.length === 0) return null;

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.6,
                    color: "#8A8778", fontWeight: 800, marginBottom: 8 }}>
        Pedidos que mais esperaram
      </div>
      <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
        <table style={tabela}>
          <thead>
            <tr>
              <th style={th}>Pedido</th>
              <th style={{ ...th, textAlign: "right" }}>Estações</th>
              <th style={{ ...th, textAlign: "right" }}>Total</th>
              <th style={{ ...th, textAlign: "right" }}>Esperando</th>
              <th style={{ ...th, textAlign: "right" }}>Do pedido</th>
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p) => {
              const grave = Number(p.espera_pct) >= 50;
              return (
                <React.Fragment key={p.pedido_id}>
                  <tr onClick={() => setAberto(aberto === p.pedido_id ? null : p.pedido_id)}
                      style={{ cursor: "pointer" }}>
                    <td style={td}>
                      <b>{p.pedido_id}</b>
                      <div style={{ fontSize: 11, color: "#8A8778" }}>
                        {p.itens} itens · {aberto === p.pedido_id ? "fechar" : "ver a linha do tempo"}
                      </div>
                    </td>
                    <td style={{ ...td, textAlign: "right" }}>{p.estacoes}</td>
                    <td style={{ ...td, textAlign: "right" }}>{min1(p.total_min)}</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 800,
                                 color: grave ? "#C4432B" : "#22231F" }}>{min1(p.espera_min)}</td>
                    <td style={{ ...td, textAlign: "right",
                                 color: grave ? "#C4432B" : "#8A8778" }}>
                      {p.espera_pct == null ? "—" : `${p.espera_pct}%`}
                    </td>
                  </tr>
                  {aberto === p.pedido_id && (
                    <tr>
                      <td colSpan={5} style={{ ...td, background: "#F6F1E7", padding: "12px 14px" }}>
                        <LinhaDoTempo pedido={p.pedido_id} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 9, lineHeight: 1.6 }}>
        <b>Esperando</b> é quanto tempo já havia comida pronta na janela enquanto o resto
        do pedido não saía. <b>Do pedido</b> é o quanto isso representou do tempo total:
        acima de 50% quer dizer que a maior parte do pedido foi comida parada, não comida
        sendo feita. Clique numa linha para ver em qual estação o tempo foi embora.
      </div>
    </div>
  );
}

// =====================================================================
// A LINHA DO TEMPO DE UM PEDIDO
//
// Uma barra por item, posicionada pelo relógio. A faixa vermelha é o
// intervalo em que já havia comida pronta esperando — é o desenho que
// mostra que o problema costuma ser QUANDO a estação foi acionada, não a
// velocidade dela.
// =====================================================================
function LinhaDoTempo({ pedido }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error } = await supabase.rpc("kds_pedido_linha", { p_pedido: pedido });
      if (!vivo) return;
      if (error) { setErro(error.message); setItens([]); return; }
      setItens(data || []);
    })();
    return () => { vivo = false; };
  }, [pedido]);

  if (erro) return <div style={{ fontSize: 12, color: "#C4432B" }}>{erro}</div>;
  if (!itens) return <div style={{ fontSize: 12, color: "#8A8778" }}>Carregando…</div>;
  if (itens.length === 0) return <div style={{ fontSize: 12, color: "#8A8778" }}>Sem itens.</div>;

  const total = Math.max(1, Number(itens[0].total_seg) || 1);
  const prim = Number(itens[0].primeiro_pronto) || 0;
  const ult = Number(itens[0].ultimo_pronto) || total;
  const pc = (s) => `${(100 * Number(s)) / total}%`;
  const corDe = (setor) =>
    setor === "chapa" ? "#22231F" : setor === "cozinha" ? "#6E6F63" : "#A9A496";

  return (
    <div>
      <div style={{ position: "relative", display: "grid", gap: 5 }}>
        {/* a faixa da espera, atrás de tudo */}
        {ult > prim && (
          <div aria-hidden="true" style={{
            position: "absolute", left: pc(prim), width: pc(ult - prim),
            top: 0, bottom: 0, background: "#C4432B", opacity: 0.09, pointerEvents: "none",
          }} />
        )}
        {itens.map((i, k) => (
          <div key={k} style={{ display: "grid", gridTemplateColumns: "minmax(90px,150px) 1fr 54px",
                                gap: 8, alignItems: "center", position: "relative" }}>
            <span style={{ fontSize: 11, color: "#22231F", overflow: "hidden",
                           textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.nome}</span>
            <span style={{ position: "relative", height: 16, background: "#FFFFFF",
                           border: "1px solid #E8E2D2", display: "block" }}>
              <span style={{
                position: "absolute", top: 0, bottom: 0,
                left: pc(i.inicio_seg),
                width: `max(3px, ${(100 * (Number(i.fim_seg) - Number(i.inicio_seg))) / total}%)`,
                background: i.aberto ? "#C9A227" : corDe(i.setor),
              }} />
            </span>
            <span style={{ fontSize: 10.5, color: "#8A8778", textAlign: "right",
                           fontVariantNumeric: "tabular-nums" }}>
              {i.aberto ? "aberto" : `${min1(i.producao_min)}m`}
            </span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 8, lineHeight: 1.5 }}>
        A faixa vermelha é o intervalo com comida pronta esperando. Barra que começa
        tarde não é estação lenta — é estação acionada tarde.
      </div>
    </div>
  );
}

// =====================================================================
// MAIS LENTOS E MAIS RÁPIDOS
//
// O módulo media por estação e nunca por prato. A coluna FILA é a que
// costuma explicar o problema: prato com produção curta e fila longa não
// é difícil de fazer, é esquecido na comanda — e aí aparecer entre os
// "mais rápidos" não quer dizer nada de bom.
//
// Prato que não foi produzido não aparece: sem produção não existe tempo
// para medir. O que não vendeu é pergunta do fechamento mensal.
//
// A mediana, e não a média: um pedido travado sozinho entorta a média de
// um prato feito cinco vezes.
// =====================================================================
function MaisLentosRapidos({ pratos }) {
  if (!pratos || pratos.length === 0) return null;
  const comAmostra = pratos.filter((p) => Number(p.itens) > 0);
  if (comAmostra.length === 0) return null;

  // Com poucos pratos, duas listas mostrariam os MESMOS itens dos dois
  // lados — "mais lento" e "mais rápido" do mesmo conjunto de cinco é
  // ridículo. Abaixo de seis pratos vira uma lista só, ordenada.
  const poucos = comAmostra.length < 6;
  const n = Math.min(5, Math.floor(comAmostra.length / 2));
  const lentos = comAmostra.slice(0, n);
  const rapidos = comAmostra.slice(comAmostra.length - n).reverse();

  return (
    <div style={{ marginTop: 34 }}>
      <div style={rotulo}>
        {poucos ? "Do mais lento ao mais rápido" : "Mais lentos e mais rápidos"}
      </div>
      {poucos ? (
        <ListaPratos itens={comAmostra} />
      ) : (
        <div style={{ display: "grid", gap: 26,
                      gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
          <ListaPratos titulo="Mais lentos" itens={lentos} />
          <ListaPratos titulo="Mais rápidos" itens={rapidos} />
        </div>
      )}
      <div style={{ ...paragrafo, marginTop: 12 }}>
        O número é a <b style={forte}>mediana da produção</b> daquele prato — do
        "peguei" ao "terminei". Prato com produção curta e <b style={forte}>fila</b> longa
        não é difícil de fazer, é esquecido: estar entre os rápidos aí não é elogio.
      </div>
    </div>
  );
}

function ListaPratos({ titulo, itens }) {
  return (
    <div>
      {titulo && (
        <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 4,
                      letterSpacing: -0.1 }}>
          {titulo}{" "}
          <span style={{ fontWeight: 400, color: "#8A8778", fontSize: 11 }}>
            · mediana por prato
          </span>
        </div>
      )}
      {itens.map((p, k) => {
        const filaAlta = Number(p.fila_mediana) > Number(p.producao_mediana);
        return (
          <div key={k} style={{ display: "flex", alignItems: "baseline", gap: 8,
                                padding: "9px 0", fontSize: 12.5,
                                borderTop: "1px solid #E8E2D2" }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", overflow: "hidden",
                             textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {p.nome}
              </span>
              <small style={{ display: "block", fontSize: 10.5, color: "#8A8778",
                              fontVariantNumeric: "tabular-nums" }}>
                {p.setor} · {p.itens} {Number(p.itens) === 1 ? "medição" : "medições"}
                {" · pior "}{min1(p.producao_pior)}m
                {filaAlta && (
                  <b style={{ color: "#C4432B" }}>
                    {" · fila "}{min1(p.fila_mediana)}m
                  </b>
                )}
              </small>
            </span>
            <b style={{ flex: "none", fontVariantNumeric: "tabular-nums",
                        color: filaAlta ? "#C4432B" : "#22231F" }}>
              {min1(p.producao_mediana)}m
            </b>
          </div>
        );
      })}
    </div>
  );
}

// =====================================================================
// PRODUTOS — em que estação cada produto é feito
// =====================================================================
// ---------------------------------------------------------------------
// PRODUTOS E SETORES
//
// Cada produto liga um ou mais setores (Bar · Chapa · Cozinha · Espetinho).
// O combo fechado passa por três — lanche na chapa, batata na cozinha,
// bebida no bar — e com um setor só o tempo dele caía inteiro num lugar.
//
// No banco: pratos.setor guarda o primeiro setor (na ordem do cadastro de
// setores) e pratos.outros_setores os demais (migração 237). Assim tudo que
// lê só pratos.setor continua funcionando.
// ---------------------------------------------------------------------
function ehCombo(nome) { return /\bcombo\b/.test(chaveNome(nome)); }

// "Sem preparo" (migração 243): o que ninguém prepara e por isso nunca tem
// "pronto" no KDS — refrigerante, chopp, cerveja, água, energético, bala,
// chocolate. No CardápioWeb esses estão como "não imprimir".
// A sugestão só pega produto do Bar que ainda não foi marcado, e deixa de
// fora o que o bar prepara de verdade (suco, açaí, milkshake, creme,
// sorvete, churros, drinque) e o que vem com batata ("coca + fritas").
const RE_SEM_PREPARO = /\b(refri|refrigerante|coca|guarana|sprite|fanta|chopp|cerveja|heineken|stella|sol|balde|baldinho|agua|energetico|monster|halls?|mentos|trident|lacta|chocolate|prestigio|diamante negro|twix|5star|choquito|copo)\b/;
const RE_PREPARADO = /(suco|acai|milk ?shake|creme|cascao|sundae|churros|cozumel|fritas|batata|\bcombo\b)/;
function pareceSemPreparo(p) {
  if (p.sem_preparo) return false;
  if (!setoresDo(p).includes("bar")) return false;
  const n = chaveNome(p.nome);
  return RE_SEM_PREPARO.test(n) && !RE_PREPARADO.test(n);
}
function setoresDo(p) {
  return [p.setor, ...(p.outros_setores || [])].filter(Boolean);
}
const COR_SETOR = { bar: "#185FA5", chapa: "#C4432B", cozinha: "#2F8F5B", espetinho: "#8A6A0F" };

function Produtos({ setores, editar }) {
  const [pratos, setPratos] = useState([]);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("sem");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  // false quando a migração 237 ainda não rodou: aí só dá um setor por produto.
  const [temVarios, setTemVarios] = useState(true);
  const [salvando, setSalvando] = useState(null);
  const [marcados, setMarcados] = useState(() => new Set());
  const [marcadosSetores, setMarcadosSetores] = useState(() => new Set());

  // false quando a migração 243 ainda não rodou: aí não tem o botão "Sem preparo".
  const [temSemPreparo, setTemSemPreparo] = useState(true);

  const carregar = useCallback(async () => {
    let r = await supabase.from("pratos").select("id, nome, setor, outros_setores, sem_preparo").order("nome");
    if (r.error && /sem_preparo/.test(r.error.message || "")) {
      setTemSemPreparo(false);
      r = await supabase.from("pratos").select("id, nome, setor, outros_setores").order("nome");
    }
    if (r.error && /outros_setores/.test(r.error.message || "")) {
      setTemVarios(false);
      r = await supabase.from("pratos").select("id, nome, setor").order("nome");
    }
    if (r.error) setErro(r.error.message);
    setPratos((r.data || []).map((p) => ({ ...p, outros_setores: p.outros_setores || [], sem_preparo: !!p.sem_preparo })));
    setCarregando(false);
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const ordem = useMemo(() => setores.map((s) => s.chave), [setores]);
  // Lista de setores escolhidos → { setor, outros_setores } na ordem do cadastro.
  const montar = useCallback((lista) => {
    const ord = [...new Set(lista)].sort((a, b) => {
      const ia = ordem.indexOf(a), ib = ordem.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return { setor: ord[0] || null, outros_setores: ord.slice(1) };
  }, [ordem]);

  const gravar = async (ids, valores) => {
    setErro("");
    const campos = temVarios ? valores : { setor: valores.setor };
    const { error } = await supabase.from("pratos").update(campos).in("id", ids);
    if (error) { setErro(error.message); return false; }
    const so = new Set(ids);
    setPratos((atual) => atual.map((p) => (so.has(p.id) ? { ...p, ...campos } : p)));
    return true;
  };

  // Liga ou desliga um setor do produto. Sem a migração 237, troca o único setor.
  const alternarSetor = async (prato, chave) => {
    if (!editar) return;
    const atuais = setoresDo(prato);
    let lista;
    if (!temVarios) lista = atuais.includes(chave) ? [] : [chave];
    else lista = atuais.includes(chave) ? atuais.filter((c) => c !== chave) : [...atuais, chave];
    setSalvando(prato.id);
    await gravar([prato.id], montar(lista));
    setSalvando(null);
  };

  // Liga ou desliga "sem preparo" (migração 243). Os setores ficam
  // guardados: desligando, o produto volta a contar como antes.
  const gravarSemPreparo = async (ids, valor) => {
    setErro("");
    const { error } = await supabase.from("pratos").update({ sem_preparo: valor }).in("id", ids);
    if (error) { setErro(error.message); return false; }
    const so = new Set(ids);
    setPratos((atual) => atual.map((p) => (so.has(p.id) ? { ...p, sem_preparo: valor } : p)));
    return true;
  };
  const alternarSemPreparo = async (prato) => {
    if (!editar || !temSemPreparo) return;
    setSalvando(prato.id);
    await gravarSemPreparo([prato.id], !prato.sem_preparo);
    setSalvando(null);
  };
  const sugeridos = useMemo(() => pratos.filter(pareceSemPreparo), [pratos]);
  const marcarSugeridos = async () => {
    if (!sugeridos.length) return;
    setSalvando("sugeridos");
    const ok = await gravarSemPreparo(sugeridos.map((p) => p.id), true);
    setSalvando(null);
    if (ok) setFiltro("semPreparo");
  };
  const qtdSemPreparo = pratos.filter((p) => p.sem_preparo).length;

  const semSetor = pratos.filter((p) => !p.sem_preparo && setoresDo(p).length === 0).length;
  const comVarios = pratos.filter((p) => setoresDo(p).length > 1).length;
  // Combos que ainda não têm os três setores do combo (chapa, cozinha e bar).
  const setoresDoCombo = ["chapa", "cozinha", "bar"].filter((c) => ordem.includes(c));
  const combosIncompletos = pratos.filter((p) => ehCombo(p.nome)
    && !setoresDoCombo.every((c) => setoresDo(p).includes(c)));

  const marcarCombos = async () => {
    if (!combosIncompletos.length) return;
    setSalvando("combos");
    // Junta o que o combo já tinha com chapa + cozinha + bar.
    for (const p of combosIncompletos) {
      // eslint-disable-next-line no-await-in-loop
      const ok = await gravar([p.id], montar([...setoresDo(p), ...setoresDoCombo]));
      if (!ok) break;
    }
    setSalvando(null);
  };

  const lista = useMemo(() => {
    const q = chaveNome(busca);
    return pratos.filter((p) => {
      if (q && !chaveNome(p.nome).includes(q)) return false;
      const ss = setoresDo(p);
      if (filtro === "semPreparo") return p.sem_preparo;
      if (filtro === "sugestao") return pareceSemPreparo(p);
      if (filtro === "sem" && (ss.length || p.sem_preparo)) return false;
      if (filtro === "varios" && ss.length < 2) return false;
      if (filtro.startsWith("setor:") && !ss.includes(filtro.slice(6))) return false;
      return true;
    });
  }, [pratos, busca, filtro]);

  // Marcados em lote: escolhe os setores e aplica de uma vez.
  const aplicarMarcados = async () => {
    if (marcados.size === 0 || marcadosSetores.size === 0) return;
    setSalvando("lote");
    const ok = await gravar([...marcados], montar([...marcadosSetores]));
    setSalvando(null);
    if (ok) { setMarcados(new Set()); setMarcadosSetores(new Set()); }
  };
  const alterna = (id) => {
    setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const alternaLote = (c) => {
    setMarcadosSetores((s) => {
      if (!temVarios) return new Set(s.has(c) ? [] : [c]);
      const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n;
    });
  };

  const botaoSetor = (ligado, cor, desabilitado) => ({
    padding: "5px 10px", borderRadius: 8, fontSize: 12, fontWeight: 700, fontFamily: "inherit",
    cursor: desabilitado ? "default" : "pointer",
    border: ligado ? "1px solid transparent" : "1px solid #E8E2D2",
    background: ligado ? cor : "#FFFFFF", color: ligado ? "#FFFFFF" : "#8A8778",
    opacity: desabilitado && !ligado ? 0.6 : 1,
  });

  if (carregando) return <div style={vazio}><Loader2 size={16} /> Carregando…</div>;

  return (
    <div>
      {erro && <div style={avisoErro}><AlertTriangle size={16} /> {erro}</div>}

      {!temVarios && (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div style={{ fontSize: 13 }}>
            Ainda dá para marcar só <b>um setor por produto</b>: falta rodar a migração 237
            (produto em vários setores) no Supabase.
          </div>
        </div>
      )}

      {semSetor > 0 && (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div style={{ fontSize: 13 }}>
            <b>{semSetor} {semSetor === 1 ? "produto sem setor" : "produtos sem setor"}.</b> Enquanto estiverem assim,
            não entram no tempo de setor nenhum.
          </div>
        </div>
      )}

      {temVarios && editar && combosIncompletos.length > 0 && setoresDoCombo.length > 1 && (
        <div style={{ ...avisoAmarelo, background: "#EEF4FB", borderColor: "#BCD3EC", color: "#1D4E80", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, flex: 1, minWidth: 220 }}>
            <b>{combosIncompletos.length} {combosIncompletos.length === 1 ? "combo está" : "combos estão"}</b> sem todos os setores.
            Combo leva lanche, batata e bebida.
          </div>
          <button onClick={marcarCombos} disabled={salvando === "combos"}
            style={{ background: "#185FA5", color: "#FFFFFF", border: "none", borderRadius: 8, padding: "8px 12px",
                     fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
            {salvando === "combos" ? "Gravando…" : `Marcar combos: ${setoresDoCombo.map((c) => setores.find((s) => s.chave === c)?.label || c).join(" + ")}`}
          </button>
        </div>
      )}

      {!temSemPreparo && (
        <div style={avisoAmarelo}>
          <AlertTriangle size={16} />
          <div style={{ fontSize: 13 }}>
            Falta rodar a <b>migração 243</b> no Supabase para aparecer o botão <b>Sem preparo</b>
            (refrigerante, chopp, água… fora do tempo de cozinha).
          </div>
        </div>
      )}

      {temSemPreparo && editar && sugeridos.length > 0 && (
        <div style={{ ...avisoAmarelo, background: "#EEF4FB", borderColor: "#BCD3EC", color: "#1D4E80", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, flex: 1, minWidth: 220 }}>
            <b>{sugeridos.length} {sugeridos.length === 1 ? "produto do Bar parece" : "produtos do Bar parecem"} sem preparo</b>:
            refrigerante, chopp, cerveja, água, bala, chocolate. Ninguém prepara, então nunca têm "pronto" no KDS.
            {filtro !== "sugestao" && " Confira a lista antes de marcar."}
          </div>
          {filtro !== "sugestao" ? (
            <button onClick={() => setFiltro("sugestao")}
              style={{ background: "#185FA5", color: "#FFFFFF", border: "none", borderRadius: 8, padding: "8px 12px",
                       fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
              Ver a lista
            </button>
          ) : (
            <button onClick={marcarSugeridos} disabled={salvando === "sugeridos"}
              style={{ background: "#185FA5", color: "#FFFFFF", border: "none", borderRadius: 8, padding: "8px 12px",
                       fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
              {salvando === "sugeridos" ? "Gravando…" : `Marcar os ${sugeridos.length} como sem preparo`}
            </button>
          )}
        </div>
      )}

      <div style={{ position: "relative", margin: "12px 0" }}>
        <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "#8A8778" }} />
        <input value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder="Procurar produto…"
          style={{ ...inputStyle, width: "100%", paddingLeft: 30 }} />
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        <button onClick={() => setFiltro("sem")} style={{ ...chip, ...(filtro === "sem" ? chipAtivo : {}) }}>
          Sem setor ({semSetor})
        </button>
        <button onClick={() => setFiltro("todos")} style={{ ...chip, ...(filtro === "todos" ? chipAtivo : {}) }}>
          Todos ({pratos.length})
        </button>
        {temVarios && (
          <button onClick={() => setFiltro("varios")} style={{ ...chip, ...(filtro === "varios" ? chipAtivo : {}) }}>
            Mais de um setor ({comVarios})
          </button>
        )}
        {setores.map((s) => {
          const chave = `setor:${s.chave}`;
          const n = pratos.filter((p) => setoresDo(p).includes(s.chave)).length;
          return (
            <button key={s.chave} onClick={() => setFiltro(chave)}
              style={{ ...chip, ...(filtro === chave ? chipAtivo : {}) }}>
              {s.label} ({n})
            </button>
          );
        })}
        {temSemPreparo && (
          <button onClick={() => setFiltro("semPreparo")}
            style={{ ...chip, ...(filtro === "semPreparo" ? chipAtivo : {}) }}>
            Sem preparo ({qtdSemPreparo})
          </button>
        )}
      </div>

      {editar && marcados.size > 0 && (
        <div style={{ ...cardStyle, marginBottom: 12, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>{marcados.size} marcado(s) →</span>
          {setores.map((s) => (
            <button key={s.chave} onClick={() => alternaLote(s.chave)}
              style={botaoSetor(marcadosSetores.has(s.chave), COR_SETOR[s.chave] || "#22231F", false)}>
              {s.label}
            </button>
          ))}
          <button onClick={aplicarMarcados} disabled={marcadosSetores.size === 0 || salvando === "lote"}
            style={{ ...chip, ...chipAtivo, opacity: marcadosSetores.size === 0 ? 0.5 : 1 }}>
            {salvando === "lote" ? "Gravando…" : "Aplicar"}
          </button>
          <button onClick={() => { setMarcados(new Set()); setMarcadosSetores(new Set()); }} style={{ ...chip, marginLeft: "auto" }}>
            <X size={12} /> Limpar
          </button>
        </div>
      )}

      {lista.length === 0 ? (
        <div style={vazio}>Nenhum produto com esse filtro.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {lista.map((p) => {
            const ss = setoresDo(p);
            const sp = !!p.sem_preparo;
            const ok = ss.length || sp;
            return (
              <div key={p.id} style={{ ...linha, flexWrap: "wrap", borderColor: ok ? "#E8E2D2" : "#F0D8CE",
                                       background: sp ? "#F4F2EC" : ok ? "#FFFFFF" : "#FFFBFA", opacity: salvando === p.id ? 0.6 : 1 }}>
                {editar && (
                  <input type="checkbox" checked={marcados.has(p.id)}
                    onChange={() => alterna(p.id)} style={{ marginRight: 4 }} />
                )}
                <div style={{ flex: 1, minWidth: 180, fontSize: 13.5, fontWeight: 600 }}>
                  {p.nome}
                  {sp ? (
                    <div style={{ fontSize: 11.5, color: "#8A8778", fontWeight: 400, marginTop: 2 }}>
                      sem preparo · fora do tempo de cozinha
                    </div>
                  ) : ehCombo(p.nome) && ss.includes("bar") ? (
                    <div style={{ fontSize: 11.5, color: "#8A8778", fontWeight: 400, marginTop: 2 }}>
                      Bar só conta quando a bebida do combo é preparada (suco, açaí, milkshake, creme)
                    </div>
                  ) : ss.length > 1 && (
                    <div style={{ fontSize: 11.5, color: "#8A8778", fontWeight: 400, marginTop: 2 }}>
                      {ss.length} setores
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                  {setores.map((s) => (
                    <button key={s.chave} onClick={() => alternarSetor(p, s.chave)} disabled={!editar || salvando === p.id || sp}
                      style={{ ...botaoSetor(ss.includes(s.chave), COR_SETOR[s.chave] || "#22231F", !editar || sp),
                               ...(sp ? { opacity: 0.35 } : {}) }}>
                      {s.label}
                    </button>
                  ))}
                  {temSemPreparo && (
                    <>
                      <span style={{ width: 1, alignSelf: "stretch", background: "#E8E2D2", margin: "0 2px" }} />
                      <button onClick={() => alternarSemPreparo(p)} disabled={!editar || salvando === p.id}
                        style={{ ...botaoSetor(sp, "#6B6558", !editar), ...(sp ? {} : { borderStyle: "dashed" }) }}>
                        Sem preparo
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ fontSize: 12, color: "#8A8778", marginTop: 12, lineHeight: 1.6 }}>
        Toque num setor para ligar ou desligar; grava na hora. Ligue todos os setores por onde o
        produto passa: o combo fechado é Chapa (lanche) + Cozinha (batata) + Bar (bebida), e assim o
        pedido com combo conta no tempo dos três, igual ao pedido com os itens separados.
      </div>
    </div>
  );
}

// =====================================================================
// Peças de tela
// =====================================================================
function Shell({ titulo, subtitulo, children, onVoltar }) {
  return (
    <div style={pagina}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          {onVoltar && (
            <button onClick={onVoltar} style={iconBtn}><ChevronLeft size={18} /></button>
          )}
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "#22231F" }}>{titulo}</div>
            {subtitulo && <div style={{ fontSize: 12, color: "#8A8778" }}>{subtitulo}</div>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// CARTÕES DE ESTAÇÃO
//
// Isto aqui era uma tabela com quatro colunas de jargão e números sem
// unidade. "0,1" e "34,8" na mesma linha não dizem nada: o bar levava
// 6 segundos para tirar uma bebida que tinha ficado 35 minutos parada,
// e isso — que é o achado mais caro do dia — se perdia entre as colunas.
//
// Agora cada estação é uma barra e uma frase. A barra mostra o caminho
// do item: quanto ficou parado na fila e quanto a estação trabalhou de
// fato. São dois problemas diferentes com dois remédios diferentes:
// fila grande é gente e ordem de acionar, produção grande é processo.
// A tabela crua continua embaixo, dobrada, para conferência.
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// COLUNAS DE ESTAÇÃO
//
// Isto era uma tabela com quatro colunas de jargão e números sem unidade.
// "0,1" e "34,8" na mesma linha não dizem nada: o bar levava 6 segundos
// para tirar uma bebida que tinha ficado 35 minutos parada, e isso — que
// é o achado mais caro do dia — se perdia entre as colunas.
//
// Agora cada estação é uma coluna, TODAS NA MESMA ESCALA: a mais alta do
// dia define a altura e as outras ficam proporcionais a ela. Essa
// comparação entre estações é a coisa mais útil da tela e não existia,
// porque antes cada barra ia de 0 a 100% dela mesma.
//
// Verde embaixo é a estação trabalhando; o bloco de cima é o item parado
// na fila. São dois problemas com dois remédios: fila é gente e ordem de
// acionar, produção é processo da estação.
// ---------------------------------------------------------------------
function tempoCurto(min) {
  const v = Number(min);
  if (min === null || min === undefined || Number.isNaN(v)) return "—";
  if (v > 0 && v < 1) return `${Math.round(v * 60)} s`;
  return `${min1(v)} min`;
}

// A espera só é o problema quando ela domina o tempo do item. Estação que
// faz em 7 min e espera 5 está equilibrada; a que faz em 6 segundos e
// espera 35 minutos não é lenta, é esquecida.
function esperaDomina(l) {
  const prod = Number(l.producao_media) || 0;
  const fila = Number(l.fila_media) || 0;
  return fila >= 5 && fila > prod;
}

const ALTURA_TORRE = 150;

function ColunasEstacao({ linhas }) {
  // O tempo de um item vem medido item a item pela 051. Somar a fila media
  // com a producao media NAO devolve isso: com medianas a soma nem e valida
  // (mediana de a + mediana de b nao e a mediana de a+b). A soma fica so
  // como ultimo recurso, para a tela nao ficar vazia antes da 051 rodar.
  const total = (l) =>
    l.tempo && l.tempo.total_medio != null
      ? Number(l.tempo.total_medio)
      : (Number(l.fila_media) || 0) + (Number(l.producao_media) || 0);
  const ordenadas = [...linhas].sort((a, b) => total(b) - total(a));
  const teto = Math.max(...ordenadas.map(total), 0.0001);

  return (
    <div>
      <div style={{ display: "grid", gap: 14, alignItems: "end",
                    gridTemplateColumns: `repeat(${Math.max(ordenadas.length, 1)}, 1fr)` }}>
        {ordenadas.map((l) => {
          const prod = Number(l.producao_media) || 0;
          const fila = Number(l.fila_media) || 0;
          const seg = l.segurou_pct == null ? null : Number(l.segurou_pct);
          const grave = esperaDomina(l);
          // A torre tem a altura do tempo medido, repartida na proporcao
          // entre fila e producao. Sem reescalar, uma coluna cujo total
          // medido e menor que fila+producao estouraria a propria altura.
          const soma = fila + prod;
          const escala = soma > 0 ? total(l) / soma : 0;
          return (
            <div key={l.setor} style={{ display: "flex", flexDirection: "column",
                                        alignItems: "center", textAlign: "center" }}>
              <div style={{ fontSize: 18, fontWeight: 700,
                            fontVariantNumeric: "tabular-nums", letterSpacing: -0.3 }}>
                {min1(total(l))}
                <span style={{ fontSize: 11, color: "#8A8778", fontWeight: 400,
                               marginLeft: 1 }}>min</span>
              </div>
              <div style={{ fontSize: 10, color: "#8A8778", marginBottom: 7,
                            letterSpacing: 0.2, minHeight: 13 }}>
                {l.tempo && l.tempo.total_mediana != null
                  ? `mediana ${min1(l.tempo.total_mediana)}`
                  : ""}
              </div>

              <div style={{ width: 44, height: ALTURA_TORRE, display: "flex",
                            flexDirection: "column", justifyContent: "flex-end",
                            borderRadius: 4, overflow: "hidden" }}>
                {/* piso de 2px: sem ele a bebida (6 s contra 35 min de fila)
                    some da coluna e a legenda promete um verde que nao existe */}
                <div style={{ width: "100%", background: grave ? "#C4432B" : "#C9C3B1",
                              height: fila > 0
                                ? `max(2px, ${(fila * escala / teto) * ALTURA_TORRE}px)` : 0 }} />
                <div style={{ width: "100%", background: "#2F8F5B",
                              height: prod > 0
                                ? `max(2px, ${(prod * escala / teto) * ALTURA_TORRE}px)` : 0 }} />
              </div>

              <div style={{ marginTop: 9, paddingTop: 9, width: "100%",
                            borderTop: "1px solid #E8E2D2" }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{l.label || l.setor}</div>
                <div style={{ fontSize: 11, color: "#8A8778", marginTop: 1 }}>
                  {l.itens} {Number(l.itens) === 1 ? "item" : "itens"}
                </div>
                <div style={{ fontSize: 11, color: "#8A8778", marginTop: 7,
                              lineHeight: 1.65, fontVariantNumeric: "tabular-nums" }}>
                  <span style={grave ? { color: "#C4432B", fontWeight: 700 } : undefined}>
                    {tempoCurto(fila)} esperando
                  </span><br />
                  {tempoCurto(prod)} fazendo<br />
                  {seg === null ? "—" : (
                    <span style={seg >= 50 ? { color: "#C4432B", fontWeight: 700 } : undefined}>
                      segurou {seg}%
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 18,
                    fontSize: 11, color: "#8A8778", flexWrap: "wrap" }}>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2,
                      marginRight: 5, verticalAlign: -1, background: "#C9C3B1" }} />
          parado na fila
        </span>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2,
                      marginRight: 5, verticalAlign: -1, background: "#C4432B" }} />
          fila dominando o tempo
        </span>
        <span>
          <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2,
                      marginRight: 5, verticalAlign: -1, background: "#2F8F5B" }} />
          estação trabalhando
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// O MAIS LENTO DE CADA LINHA  (precisa da 049)
//
// Um ranking geral de pratos é sempre dominado pelos hambúrgueres: o
// petisco mais lento da casa nunca apareceria. Separando por linha de
// produto, cada categoria mostra o seu pior.
//
// Prato sem linha_produto preenchida cai em "(sem linha)" e fica marcado
// em vermelho — é a lista do que falta classificar em Fichas Técnicas.
// Escondê-lo faria a tela mentir por omissão.
// ---------------------------------------------------------------------
function MaisLentoPorLinha({ linhas }) {
  if (!linhas || linhas.length === 0) return null;

  return (
    <div style={{ marginTop: 34 }}>
      <div style={rotulo}>O mais lento de cada linha</div>
      {linhas.map((l, i) => {
        const sem = String(l.linha || "").startsWith("(sem");
        return (
          <div key={l.linha} style={{ display: "flex", alignItems: "baseline", gap: 10,
                                      padding: "11px 0", flexWrap: "wrap",
                                      borderTop: i === 0 ? "none" : "1px solid #E8E2D2" }}>
            <span style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.5,
                           fontWeight: 800, width: 118, flex: "none", lineHeight: 1.35,
                           color: sem ? "#C4432B" : "#8A8778" }}>
              {sem ? "Sem linha" : l.linha}
            </span>
            <span style={{ fontSize: 13.5, fontWeight: 600, flex: "1 1 55%", minWidth: 0 }}>
              {l.pior_prato || "—"}
              <small style={{ display: "block", fontSize: 11, color: "#8A8778",
                              fontWeight: 400, marginTop: 1,
                              fontVariantNumeric: "tabular-nums" }}>
                {sem
                  ? `${l.pratos} ${Number(l.pratos) === 1 ? "prato" : "pratos"} sem categoria — classifique em Fichas Técnicas`
                  : `${l.pior_prato_itens} ${Number(l.pior_prato_itens) === 1 ? "medição" : "medições"} · linha inteira ${min1(l.producao_mediana)}m`}
              </small>
            </span>
            <span style={{ fontSize: 15, fontWeight: 700, flex: "none",
                           fontVariantNumeric: "tabular-nums" }}>
              {min1(l.pior_prato_mediana)}
              <span style={{ fontSize: 10.5, color: "#8A8778", fontWeight: 400 }}>m</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------
// PONTOS DE MELHORIA
//
// Os mesmos números de cima, escritos como ação. A ordem é a do custo:
// quem comeu mais tempo aparece primeiro. Nada aqui é texto fixo — se a
// estação melhorar, o ponto some sozinho.
// ---------------------------------------------------------------------
function pontosDeMelhoria(estacoes, porLinha) {
  const pontos = [];
  const total = (l) => (Number(l.fila_media) || 0) + (Number(l.producao_media) || 0);
  const ordenadas = [...estacoes].sort((a, b) => total(b) - total(a));

  for (const l of ordenadas) {
    const nome = String(l.label || l.setor).toLowerCase();
    const prod = Number(l.producao_media) || 0;
    const fila = Number(l.fila_media) || 0;
    const seg = l.segurou_pct == null ? null : Number(l.segurou_pct);

    if (prod < 1 && fila >= 5) {
      pontos.push({
        titulo: `Acione ${nome === "bar" ? "o bar" : `a estação ${nome}`} junto com a chapa, não no fim.`,
        corpo: `O item leva ${tempoCurto(prod)} pra ficar pronto, mas ficou ${tempoCurto(fila)} parado esperando alguém apertar "peguei". É o tempo mais barato de recuperar da casa inteira.`,
      });
    } else if (fila > prod && fila >= 5) {
      const pct = Math.round((fila / (fila + prod)) * 100);
      pontos.push({
        titulo: `Alguém precisa olhar a tela ${nome === "cozinha" ? "da cozinha" : `de ${nome}`}.`,
        corpo: `Dos ${min1(total(l))} min de um item, ${min1(fila)} foram antes de qualquer um pegar — ${pct}% do tempo não foi comida sendo feita, foi comida esperando.`,
      });
    } else if (seg !== null && seg >= 50) {
      pontos.push({
        titulo: `A ${nome} dita o tempo do pedido.`,
        corpo: `Em ${seg}% dos pedidos foi ela a última a terminar. Reforço de gente entra aqui primeiro.`,
      });
    }
  }

  // O gargalo escondido: um prato muito acima da própria linha. Só vale
  // apontar com medição suficiente — um prato feito uma vez é anedota.
  for (const l of porLinha || []) {
    const pior = Number(l.pior_prato_mediana) || 0;
    const linha = Number(l.producao_mediana) || 0;
    if (Number(l.pior_prato_itens) >= 3 && Number(l.pratos) > 1 &&
        linha > 0 && pior >= linha * 1.8) {
      pontos.push({
        titulo: `${l.pior_prato} é o gargalo escondido de ${String(l.linha).toLowerCase()}.`,
        corpo: `${min1(pior)} min de mediana contra ${min1(linha)} min da linha inteira. Item que demora mais que os vizinhos da própria categoria quebra a ordem de servir.`,
      });
    }
  }

  return pontos.slice(0, 5);
}

function PontosMelhoria({ estacoes, porLinha }) {
  const pontos = pontosDeMelhoria(estacoes, porLinha);
  if (pontos.length === 0) {
    return (
      <div style={{ marginTop: 34 }}>
        <div style={rotulo}>Pontos de melhoria</div>
        <div style={{ fontSize: 13, color: "#8A8778", lineHeight: 1.7 }}>
          Nada gritando hoje: nenhuma estação com fila dominando o tempo e nenhuma
          segurando mais da metade dos pedidos. Os números crus continuam abaixo.
        </div>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 34 }}>
      <div style={rotulo}>Pontos de melhoria</div>
      <ol style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {pontos.map((p, i) => (
          <li key={i} style={{ position: "relative", paddingLeft: 26, marginBottom: 14,
                               fontSize: 13.5, lineHeight: 1.6 }}>
            <span style={{ position: "absolute", left: 0, top: 1, width: 17, height: 17,
                           borderRadius: "50%", background: "#22231F", color: "#F7F1E6",
                           fontSize: 10, fontWeight: 800, display: "flex",
                           alignItems: "center", justifyContent: "center" }}>
              {i + 1}
            </span>
            <b>{p.titulo}</b> {p.corpo}
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------
// COMO LER + os números crus, dobrados
// ---------------------------------------------------------------------
function ComoLer({ estacoes, temLinhas }) {
  return (
    <>
      <div style={{ marginTop: 34 }}>
        <div style={rotulo}>Como ler</div>
        <p style={paragrafo}>
          Cada coluna é o caminho de um item naquela estação, e todas estão na mesma
          escala — a altura dá pra comparar entre si. A parte de cima é o tempo{" "}
          <b style={forte}>parado na fila</b>, antes de alguém apertar "peguei"; a verde
          é a estação <b style={forte}>trabalhando</b> de fato. Coluna alta e clara é
          problema de <b style={forte}>gente e ordem de acionar</b>. Coluna alta e verde
          é problema de <b style={forte}>processo da estação</b>. São dois remédios
          diferentes.
          <br /><br />
          O número grande de cada coluna é o <b style={forte}>tempo médio de um item</b>{" "}
          — medido de uma vez só, da abertura do pedido até o item ficar pronto, item a
          item, e só então tirada a média. Não é a soma da fila com a produção: somar
          duas médias não devolve o tempo de nada. A <b style={forte}>mediana</b> logo
          abaixo é o item do meio, e quando ela fica bem menor que a média é porque um
          item travado está puxando o dia.
          <br /><br />
          <b style={forte}>Segurou</b> é quantas vezes a estação foi a última a terminar
          o pedido — é esse número que decide onde entra gente. <b style={forte}>P90</b>{" "}
          é o pior 1 em cada 10: média boa com P90 alto quer dizer que às vezes trava
          feio, e é desse "às vezes" que o cliente reclama.
          {temLinhas && (
            <>
              <br /><br />
              <b style={forte}>O mais lento de cada linha</b> existe porque um ranking
              geral de pratos é sempre dominado pelos hambúrgueres: o petisco mais lento
              da casa nunca apareceria. Separando por linha, cada categoria mostra o seu
              pior.
            </>
          )}
          <br /><br />
          A fila presa é zerada todo dia às 04:00, então item esquecido de ontem não
          suja a conta de hoje.
        </p>
      </div>

      <details style={{ marginTop: 30, borderTop: "1px solid #E8E2D2", paddingTop: 14 }}>
        <summary style={{ ...rotulo, marginBottom: 0, cursor: "pointer" }}>
          Ver os números crus
        </summary>
        <div style={{ ...cardStyle, marginTop: 12, padding: 0, overflow: "hidden" }}>
          <table style={tabela}>
            <thead>
              <tr>
                <th style={th}>Estação</th>
                <th style={{ ...th, textAlign: "right" }}>Itens</th>
                <th style={{ ...th, textAlign: "right" }}>Fila</th>
                <th style={{ ...th, textAlign: "right" }}>Produção</th>
                <th style={{ ...th, textAlign: "right" }}>P90</th>
                <th style={{ ...th, textAlign: "right" }}>Segurou</th>
              </tr>
            </thead>
            <tbody>
              {estacoes.map((l) => (
                <tr key={l.setor}>
                  <td style={td}><b>{l.label || l.setor}</b></td>
                  <td style={{ ...td, textAlign: "right" }}>{l.itens}</td>
                  <td style={{ ...td, textAlign: "right" }}>{min1(l.fila_media)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{min1(l.producao_media)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{min1(l.producao_p90)}</td>
                  <td style={{ ...td, textAlign: "right",
                               color: Number(l.segurou_pct) >= 50 ? "#C4432B" : "#22231F",
                               fontWeight: Number(l.segurou_pct) >= 50 ? 800 : 400 }}>
                    {l.segurou_pct == null ? "—" : `${l.segurou_pct}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
          Tudo em minutos. <b>Produção</b> é do "peguei" ao "terminei" — a estação em si.
          <b> Fila</b> é o tempo antes de alguém pegar, que é falta de gente, não da estação.
        </div>
      </details>
    </>
  );
}

const rotulo = {
  fontSize: 11, textTransform: "uppercase", letterSpacing: 0.7,
  color: "#8A8778", fontWeight: 800, marginBottom: 11,
};
const paragrafo = { fontSize: 13, color: "#8A8778", lineHeight: 1.75, margin: 0 };
const forte = { color: "#22231F", fontWeight: 600 };

function Numero({ valor, label, alerta }) {
  return (
    <div style={{ ...cardStyle, flex: 1, minWidth: 128, textAlign: "center", padding: "12px 10px" }}>
      <div style={{ fontSize: 21, fontWeight: 800, fontVariantNumeric: "tabular-nums",
                    color: alerta ? "#C4432B" : "#22231F" }}>
        {valor}
      </div>
      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 2 }}>{label}</div>
    </div>
  );
}

// =====================================================================
// Estilos
// =====================================================================
const pagina = { minHeight: "100vh", background: "#F7F1E6", padding: "18px 14px 40px", fontFamily: "'Inter', system-ui, sans-serif" };
const cardStyle = {
  background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14,
};
const linha = {
  display: "flex", alignItems: "center", gap: 10,
  background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10, padding: "10px 12px",
};
const inputStyle = {
  boxSizing: "border-box", padding: "9px 11px", borderRadius: 9,
  border: "1px solid #E8E2D2", fontSize: 14, background: "#FFFFFF", color: "#22231F",
  fontFamily: "inherit",
};
const chip = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "7px 12px", borderRadius: 999, border: "1px solid #E8E2D2",
  background: "#FFFFFF", color: "#8A8778", fontSize: 12, fontWeight: 600,
  cursor: "pointer", fontFamily: "inherit",
};
const chipAtivo = { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const btnSec = {
  display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
  background: "#F6F1E7", color: "#22231F", border: "1px solid #E8E2D2", borderRadius: 9,
  padding: "12px 14px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
};
const iconBtn = {
  width: 34, height: 34, borderRadius: 8, border: "1px solid #E8E2D2", background: "#FFFFFF",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#22231F",
};
const vazio = {
  display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#8A8778", padding: "16px 0",
};
const avisoErro = {
  display: "flex", gap: 8, background: "#FDECEA", border: "1px solid #F0C0B8",
  color: "#A32D2D", borderRadius: 10, padding: "11px 13px", fontSize: 13,
  alignItems: "flex-start", marginBottom: 12,
};
const avisoAmarelo = {
  display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
  color: "#7A6A1E", borderRadius: 10, padding: "11px 13px", fontSize: 13,
  alignItems: "flex-start",
};
const tabela = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th = {
  textAlign: "left", fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.6,
  color: "#8A8778", fontWeight: 800, padding: "10px 10px 8px", borderBottom: "1px solid #E8E2D2",
};
const td = { padding: "10px", borderBottom: "1px solid #F4EEE3", fontVariantNumeric: "tabular-nums" };
const pilula = {
  display: "inline-block", fontSize: 11, padding: "2px 8px", borderRadius: 999, marginRight: 4,
  background: "#F7F1E6", border: "1px solid #E8E2D2", color: "#6B6558", whiteSpace: "nowrap",
};

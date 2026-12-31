// ===== FormacaoPrecos.jsx =====
// Formação de preços — Financeiro
//
// A fórmula é a mesma da sua planilha, e vale a pena escrever por extenso
// porque quase todo mundo erra esta conta:
//
//     preço = custo / (1 − margem)
//
// A margem é sobre o PREÇO DE VENDA, não sobre o custo. Um lanche que
// custa 10 com margem de 65% vende a 28,57 — e não a 16,50, que seria
// "custo + 65%". Quem usa a segunda conta acha que tem 65% de margem e
// tem 39%. A planilha já fazia certo (E39/(1-B39)); aqui é igual.
//
// A tela tem cinco abas, e elas são as pontas da mesma conta:
//
//   Preço de venda — o preço do CardápioWeb e, em cada app, o sugerido ao
//              lado do de hoje (PrecosPlataformas.jsx).
//   Preços   — produto a produto: margem ↔ preço, e a ficha técnica
//              ali embaixo, porque sem custo certo não existe margem certa.
//   Tabela   — todos os preços de venda numa grade só, pra fechar o
//              cardápio inteiro de uma vez em vez de abrir 241 produtos.
//   Preço nos apps — o preço que o cliente PAGOU em Keeta, iFood e 99
//              (dos pedidos, migração 255) e quanto sobra depois de o app
//              levar a comissão e a promoção (aba Aplicativos, migração 249).
//   Insumos  — o preço de compra de cada insumo. É daqui que sai o custo
//              de TODO prato: mexeu aqui, mexeu na margem de todos os
//              pratos que usam aquele insumo.
//
// O custo de um prato é Σ (quantidade × custo do insumo), a mesma conta
// do CMV no DRE e da tela de Fichas técnicas. A unidade segue a regra da
// casa: o insumo é comprado em kg/l/un e a receita é digitada em g/ml/un,
// então 150 g de um insumo de R$ 32,00/kg custam R$ 4,80.
//
// O lucro esperado usa o que foi REALMENTE vendido no período (migração
// 079, desempenho_produtos): para cada prato, quantidade vendida × (preço
// − custo). Mudar a margem na tela mostra na hora quanto o mês teria
// dado com aquele preço, sem precisar esperar o mês seguinte.
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, AlertTriangle, Check, Search, RefreshCw, Plus, X, Save, ChevronDown, Pencil, Trash2 } from "lucide-react";
import { supabase, extrairErroFuncao } from "../lib/supabaseClient";
// Preço de venda no CardápioWeb e nos apps, lado a lado (31/12/2026).
import PrecosPlataformas from "./PrecosPlataformas";

function brl(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function pct(v) {
  if (v === null || v === undefined || !isFinite(v)) return "—";
  return `${Number(v).toFixed(1).replace(".", ",")}%`;
}
function paraNumero(t) {
  if (t === null || t === undefined || t === "") return null;
  const n = parseFloat(String(t).replace(",", "."));
  return isNaN(n) ? null : n;
}
function num(t) { return paraNumero(t) ?? 0; }
function ymd(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function semAcento(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
function chaveNome(s) { return semAcento(s).trim().replace(/\s+/g, " "); }

// ---------------------------------------------------------------------------
// Unidades. O insumo é COMPRADO em kg/l/un e o custo guardado é por essa
// unidade. A receita é DIGITADA em g/ml/un, que é como se cozinha. Sem
// essa separação, 150 g de carne viram 150 kg de carne no custo — é a
// mesma regra que já existe em Fichas técnicas, copiada igual de
// propósito pra não haver duas verdades no sistema.
// ---------------------------------------------------------------------------
const SUB_UNIDADE = { kg: "g", l: "ml" };
function limpo(n) { return Math.round((Number(n) || 0) * 1e6) / 1e6; }
function unidadeDigitada(un) { return SUB_UNIDADE[un] || un || "un"; }
// O campo de quantidade aceita fração: "1/12" é uma lata de uma caixa de
// doze. Isso existe porque o erro mais comum deste cadastro é insumo com
// preço de EMBALAGEM e ficha gastando 1 — foi o que fez cada X-Tudo
// consumir uma caixa de ovos. Com a fração, o preço do insumo continua
// sendo o da caixa (que é o que a nota traz, e por isso "segue a nota"
// continua funcionando) e a ficha gasta a parte certa dela.
function numeroOuFracao(t) {
  const txt = String(t ?? "").trim().replace(",", ".");
  if (!txt) return 0;
  const f = txt.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (f) {
    const baixo = parseFloat(f[2]);
    return baixo > 0 ? parseFloat(f[1]) / baixo : 0;
  }
  const n = parseFloat(txt);
  return isNaN(n) ? 0 : n;
}
function paraBase(valorDigitado, unidadeInsumo) {
  const v = numeroOuFracao(valorDigitado);
  return SUB_UNIDADE[unidadeInsumo] ? limpo(v / 1000) : limpo(v);
}
function paraTela(quantidadeBase, unidadeInsumo) {
  const q = Number(quantidadeBase) || 0;
  return SUB_UNIDADE[unidadeInsumo] ? limpo(q * 1000) : limpo(q);
}

// preço a partir da margem, e margem a partir do preço — as duas pontas
// da mesma fórmula
function precoPelaMargem(custo, margemPct) {
  const m = Number(margemPct) / 100;
  if (!(custo > 0) || !(m < 1)) return 0;
  return custo / (1 - m);
}
function margemPeloPreco(custo, preco) {
  if (!(preco > 0)) return null;
  return ((preco - custo) / preco) * 100;
}

// Preço nos aplicativos (migração 176). Mesma regra da margem: os dois
// percentuais valem sobre o preço FINAL no app, então a conta divide em vez
// de multiplicar. 20% de margem sobre R$ 10,00 dá R$ 12,50, não R$ 12,00.
//
//     preço no app = preço / (1 − margem − entrega)
//
// Adicional não soma entrega: ninguém paga entrega por um adicional de
// R$ 1,99, ele vem junto com o lanche.
const CANAIS_APP = [
  { chave: "ifood", label: "iFood" },
  { chave: "keeta", label: "Keeta" },
];
// Só até a 176 rodar. Depois disso os valores vêm de `precos_canais`.
const CANAIS_PADRAO = {
  ifood: { margem_pct: 20, entrega_pct: 0 },
  keeta: { margem_pct: 20, entrega_pct: 0 },
};
const LIMITE_CANAL = 90;
function ehAdicional(nome) { return /\badicional\b/.test(semAcento(nome)); }
function precoNoApp(preco, canal, nome) {
  const total = (Number(canal?.margem_pct) || 0)
    + (ehAdicional(nome) ? 0 : Number(canal?.entrega_pct) || 0);
  if (!(preco > 0) || !(total < 100)) return 0;
  return preco / (1 - total / 100);
}
function rotuloCanal(label, canal) {
  const entrega = Number(canal?.entrega_pct) || 0;
  const margem = pct(Number(canal?.margem_pct) || 0);
  return entrega > 0 ? `${label} (${margem} + ${pct(entrega)} entrega)` : `${label} (${margem})`;
}

// Array vazio ESTÁVEL. Com `fichas[p.id] || []` o JS cria uma lista nova a
// cada render, o useEffect do FichaEditor vê "mudou" todo render e chama
// setItens pra sempre — tela travada em prato sem ficha. É o tipo de laço
// que só aparece no produto que ainda não tem receita, justo o que mais
// vai ser aberto aqui.
const SEM_FICHA = [];

// ---------------------------------------------------------------------------
// Busca uma tabela inteira, em páginas.
//
// O PostgREST devolve no máximo o "Max rows" do projeto (1000 no Supabase,
// por padrão) e .limit() NÃO passa por cima disso — ele só consegue pedir
// menos. Com ~241 pratos e uma dezena de ingredientes em cada,
// prato_insumos passa de duas mil linhas: a consulta trazia o começo e
// calava o resto, sem erro nenhum. Os pratos que sobravam apareciam "custo
// sem ficha", entravam no lucro com custo zero e inflavam a margem.
//
// Esse é o pior tipo de erro que existe num painel: não dá mensagem, dá
// número. Por isso aqui se pagina até a página vir incompleta.
// ---------------------------------------------------------------------------
const PAGINA = 1000;
async function tabelaInteira(tabela, colunas, ordenarPor) {
  let de = 0;
  let tudo = [];
  for (;;) {
    let q = supabase.from(tabela).select(colunas).range(de, de + PAGINA - 1);
    if (ordenarPor) q = q.order(ordenarPor);
    const { data, error } = await q;
    if (error) return { data: null, error };
    tudo = tudo.concat(data || []);
    if (!data || data.length < PAGINA) break;
    de += PAGINA;
    if (de > 200000) break;          // trava de segurança
  }
  return { data: tudo, error: null };
}

// Filtros da aba Preços. "Sem margem" e "sem preço" são coisas
// diferentes e vale não confundir: sem margem é prato sem ficha (não se
// sabe o custo); sem preço é prato que não tem preço de venda cadastrado
// (vende por quanto?). Os dois somem de qualquer conta de lucro, mas por
// motivos opostos.
const FILTROS_MARGEM = [
  { chave: "todos",      label: "Todos os pratos" },
  { chave: "maior",      label: "Margem maior ou igual a" },
  { chave: "menor",      label: "Margem menor ou igual a" },
  { chave: "semmargem",  label: "Sem margem (falta ficha)" },
  { chave: "sempreco",   label: "Sem preço de venda" },
];

const ABAS = [
  { chave: "venda",   label: "Preço de venda" },
  { chave: "precos",  label: "Preços" },
  { chave: "tabela",  label: "Tabela de preços" },
  { chave: "apps",    label: "Preço nos apps" },
  { chave: "insumos", label: "Preço dos insumos" },
];

export default function FormacaoPrecos({ abaInicial, onAba }) {
  // Volta do CardápioWeb depois de autorizar (login novo, 16/12/2026).
  // Lido uma vez só, antes de tudo, e o endereço é limpo na hora.
  const [retornoCW] = useState(() => lerRetornoCardapioWeb());
  const [aba, setAba] = useState(
    retornoCW ? "tabela" : ABAS.some((a) => a.chave === abaInicial) ? abaInicial : "venda");
  useEffect(() => {
    if (retornoCW && onAba) onAba("tabela");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [pratos, setPratos] = useState([]);
  // A lista COMPLETA, inclusive os escondidos. Só a importação usa: para
  // decidir se um item do cardápio já existe aqui, prato desativado conta
  // tanto quanto ativo — senão a importação recria o que você escondeu.
  const [todosOsPratos, setTodosOsPratos] = useState([]);
  const [insumos, setInsumos] = useState([]);
  const [fichas, setFichas] = useState({});   // prato_id -> [{ insumo_id, quantidade }]
  const [mix, setMix] = useState({});         // chaveNome -> { qtd, valor }
  const [compras, setCompras] = useState({}); // insumo_id -> última compra
  // Mora AQUI, e não na AbaInsumos, porque gravar dispara um recarregar() —
  // e enquanto ele roda, a tela devolve "Carregando…", desmontando a aba
  // inteira. Qualquer memória guardada lá dentro morre junto. Foi o que
  // fez a linha salva continuar aparecendo.
  const [resolvidos, setResolvidos] = useState([]);
  const [verResolvidos, setVerResolvidos] = useState(false);
  const [semFuncaoCompras, setSemFuncaoCompras] = useState(false);
  const [carregando, setCarregando] = useState(true);
  // Recarregar depois de gravar NÃO pode apagar a tela.
  //
  // Enquanto o carregar() punha a tela toda em "Carregando…", a aba era
  // desmontada a cada gravação — e junto iam o prato que estava aberto, a
  // ficha em edição e a posição da rolagem. Quem precisava mexer em três
  // coisas no mesmo produto era devolvido ao topo da lista depois da
  // primeira. A tela cheia agora só aparece na PRIMEIRA carga; da segunda
  // em diante é um aviso discreto no canto.
  const [recarregando, setRecarregando] = useState(false);
  const jaCarregou = React.useRef(false);
  const [erro, setErro] = useState("");
  const [recado, setRecado] = useState("");
  // Insumo novo entra direto na lista, sem recarregar a tela inteira:
  // recarregar apagaria o que ainda não foi salvo na ficha aberta.
  const incluirInsumo = useCallback((novo) => {
    setInsumos((atual) => [...atual, novo].sort((a, b) => a.nome.localeCompare(b.nome)));
  }, []);
  const [canais, setCanais] = useState(CANAIS_PADRAO);
  // Muda quando os valores chegam do banco, pra refazer os campos digitáveis.
  const [canaisVersao, setCanaisVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    (async () => {
      // Sem a 176 a consulta falha e a tela fica com os valores padrão.
      const { data, error } = await supabase.from("precos_canais").select("canal, margem_pct, entrega_pct");
      if (!vivo || error || !data?.length) return;
      setCanais((atual) => {
        const novo = { ...atual };
        for (const c of data) novo[c.canal] = { margem_pct: Number(c.margem_pct) || 0, entrega_pct: Number(c.entrega_pct) || 0 };
        return novo;
      });
      setCanaisVersao((v) => v + 1);
    })();
    return () => { vivo = false; };
  }, []);

  const hoje = new Date();
  const inicioMes = ymd(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const fimHoje = ymd(hoje);

  const carregar = useCallback(async () => {
    if (jaCarregou.current) setRecarregando(true); else setCarregando(true);
    setErro("");
    const base = new Date();
    const mesAnt = new Date(base.getFullYear(), base.getMonth() - 1, 1);
    const [rPratos, rItens, rInsumos, rProd, rCompras] = await Promise.all([
      tabelaInteira("pratos", "id, nome, preco_venda, linha_produto, ativo, revenda, cardapioweb_item_id", "nome"),
      tabelaInteira("prato_insumos", "prato_id, insumo_id, quantidade"),
      tabelaInteira("insumos", "id, nome, unidade, custo_medio_atual, composto, origem_custo, custo_manual", "nome"),
      supabase.rpc("desempenho_produtos", {
        p_inicio: inicioMes, p_fim: fimHoje,
        p_inicio_ant: ymd(mesAnt),
        p_fim_ant: ymd(new Date(base.getFullYear(), base.getMonth() - 1, base.getDate())),
      }),
      supabase.rpc("compras_dos_insumos"),
    ]);
    const falha = rPratos.error || rItens.error || rInsumos.error;
    if (falha) { setErro(falha.message); setCarregando(false); setRecarregando(false); return; }

    // A ligação com as compras é opcional de propósito: se a migração 147
    // ainda não rodou, a tela continua funcionando sem a coluna em vez de
    // morrer inteira por causa de uma função que falta.
    const naoInstalada = rCompras.error
      && /does not exist|schema cache|Could not find/i.test(rCompras.error.message || "");
    setSemFuncaoCompras(!!naoInstalada);
    const mapaCompras = {};
    if (!rCompras.error) {
      (rCompras.data || []).forEach((c) => { mapaCompras[c.insumo_id] = c; });
    } else if (!naoInstalada) {
      setErro(rCompras.error.message);
    }
    setCompras(mapaCompras);

    const listaInsumos = rInsumos.data || [];
    setInsumos(listaInsumos);
    const porId = {};
    listaInsumos.forEach((i) => { porId[i.id] = i; });

    // ficha de cada prato + custo somado na mesma passada
    const porPrato = {};
    (rItens.data || []).forEach((li) => {
      if (!porPrato[li.prato_id]) porPrato[li.prato_id] = [];
      porPrato[li.prato_id].push({ insumo_id: li.insumo_id, quantidade: Number(li.quantidade) || 0 });
    });
    setFichas(porPrato);

    const custoDe = (pratoId) => (porPrato[pratoId] || []).reduce(
      (s, l) => s + l.quantidade * (Number(porId[l.insumo_id]?.custo_medio_atual) || 0), 0);

    const vendido = {};
    (rProd?.data || []).forEach((l) => {
      const k = chaveNome(l.produto);
      if (!vendido[k]) vendido[k] = { qtd: 0, valor: 0 };
      vendido[k].qtd += Number(l.qtd_atual) || 0;
      vendido[k].valor += Number(l.valor_atual) || 0;
    });
    setMix(vendido);

    setTodosOsPratos(rPratos.data || []);
    setPratos((rPratos.data || [])
      .filter((p) => p.ativo !== false)
      .map((p) => ({
        ...p,
        custo: custoDe(p.id),
        temFicha: (porPrato[p.id] || []).length > 0,
        vendidos: vendido[chaveNome(p.nome)]?.qtd || 0,
        faturado: vendido[chaveNome(p.nome)]?.valor || 0,
      })));
    setCarregando(false);
    setRecarregando(false);
    jaCarregou.current = true;
  }, [inicioMes, fimHoje]);

  useEffect(() => { carregar(); }, [carregar]);

  const usoPorInsumo = useMemo(() => {
    const c = {};
    Object.values(fichas).forEach((linhas) => linhas.forEach((l) => { c[l.insumo_id] = (c[l.insumo_id] || 0) + 1; }));
    return c;
  }, [fichas]);

  // quais insumos aparecem em alguma ficha — serve pra encurtar a lista
  const insumosUsados = useMemo(() => {
    const s = new Set();
    Object.values(fichas).forEach((linhas) => linhas.forEach((l) => s.add(l.insumo_id)));
    return s;
  }, [fichas]);

  if (carregando) {
    return <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#8A8778" }}>
      <Loader2 size={16} /> Carregando fichas, insumos e vendas do mês…
    </div>;
  }

  return (
    <div>
      {erro && <div style={aviso}><AlertTriangle size={16} /> {erro}</div>}
      {recado && <div style={{ ...aviso, background: "#F7FBF2", borderColor: "#C4DBA6", color: "#27500A" }}>
        <Check size={16} /> {recado}
      </div>}

      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {ABAS.map((a) => (
          <button key={a.chave} onClick={() => { setAba(a.chave); setRecado(""); if (onAba) onAba(a.chave); }}
            style={a.chave === aba ? abaAtiva : abaInativa}>{a.label}</button>
        ))}
        <button onClick={carregar} disabled={recarregando}
          style={{ ...btnSec, marginLeft: "auto", display: "flex", alignItems: "center", gap: 6,
                   opacity: recarregando ? 0.6 : 1 }}>
          <RefreshCw size={14} /> {recarregando ? "Atualizando…" : "Atualizar"}
        </button>
      </div>

      {aba === "venda" && (
        <PrecosPlataformas pratos={pratos} onErro={setErro} onRecado={setRecado} />
      )}
      {aba === "precos" && (
        <AbaPrecos pratos={pratos} insumos={insumos} fichas={fichas} compras={compras}
          usoPorInsumo={usoPorInsumo} canais={canais} onInsumoCriado={incluirInsumo}
          onErro={setErro} onRecado={setRecado} recarregar={carregar} />
      )}
      {aba === "tabela" && (
        <AbaTabela pratos={pratos} todosOsPratos={todosOsPratos} retornoCW={retornoCW}
          canais={canais} canaisVersao={canaisVersao}
          onMudarCanal={(chave, valores) => setCanais((atual) => ({ ...atual, [chave]: valores }))}
          onErro={setErro} onRecado={setRecado} recarregar={carregar} />
      )}
      {aba === "apps" && (
        <AbaApps pratos={pratos} />
      )}
      {aba === "insumos" && (
        <AbaInsumos insumos={insumos} usados={insumosUsados} pratos={pratos} fichas={fichas}
          compras={compras} semFuncao={semFuncaoCompras} onInsumoCriado={incluirInsumo}
          resolvidos={resolvidos}
          onResolvido={(id) => setResolvidos((prev) => (prev.includes(id) ? prev : [...prev, id]))}
          verResolvidos={verResolvidos} onVerResolvidos={setVerResolvidos}
          onErro={setErro} onRecado={setRecado} recarregar={carregar} />
      )}
    </div>
  );
}

// ===========================================================================
// ABA — Preço nos apps
//
// O preço que o cliente PAGOU em cada aplicativo, lido dos pedidos dos
// últimos 30 dias (migração 255: o preço que mais vendeu), ao lado do preço
// do balcão. Embaixo de cada preço, quanto sobra:
//
//     sobra = preço no app × (1 − parte do app) − custo da ficha
//
// A parte do app é a comissão do contrato + a promoção que a LOJA bancou,
// em % dos itens — os mesmos números da aba Financeiro → Aplicativos
// (migração 249). Promoção bancada pelo app não entra: não sai do caixa.
//
// Keeta e 99 não mandam o código do item, só o nome, e cada app escreve o
// nome de um jeito ("Combo Kong Uacari | Lanche + Batata + Bebida"). O
// casamento é pelo nome antes do "|", sem acento, maiúscula, espaço ou
// pontuação. Dois pratos com a mesma chave não casam com nenhum: chutar
// aqui é mostrar a margem do prato errado.
//
// Nada é gravado: o preço no app só muda no portal de cada um.
// ===========================================================================
const APPS = [
  { chave: "keeta",  label: "Keeta" },
  { chave: "ifood",  label: "iFood" },
  { chave: "food99", label: "99Food" },
];
const DIAS_APPS = 30;
const MARGEM_BAIXA_APP = 40;
function chaveApp(nome) {
  return semAcento(String(nome || "").split("|")[0]).replace(/[^a-z0-9]+/g, "");
}
function mesTexto(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function corMargem(m) {
  if (m == null) return "#B4AE9C";
  if (m >= 50) return "#27500A";
  if (m >= MARGEM_BAIXA_APP) return "#854F0B";
  return "#8E2420";
}
const FILTROS_APPS = [
  { chave: "todos",   label: "Mais vendidos nos apps" },
  { chave: "barato",  label: "Só os mais baratos no app" },
  { chave: "baixa",   label: `Margem no app abaixo de ${MARGEM_BAIXA_APP}%` },
];

function AbaApps({ pratos }) {
  const [lendo, setLendo] = useState(true);
  const [erro, setErro] = useState("");
  const [vendas, setVendas] = useState([]);     // linhas de precos_nos_apps
  const [partes, setPartes] = useState({});     // app -> { comissao, promocao, mes }
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [verSemPar, setVerSemPar] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLendo(true); setErro("");
      const hoje = new Date();
      const mesAtual = mesTexto(hoje);
      const mesAnterior = mesTexto(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));
      const [rPrecos, rAtual, rAnterior] = await Promise.all([
        supabase.rpc("precos_nos_apps", { p_dias: DIAS_APPS }),
        supabase.rpc("aplicativos_mes", { p_mes: mesAtual }),
        supabase.rpc("aplicativos_mes", { p_mes: mesAnterior }),
      ]);
      if (!vivo) return;
      if (rPrecos.error) {
        setErro(/precos_nos_apps/.test(rPrecos.error.message || "")
          ? "Falta rodar a migração 255 no Supabase." : rPrecos.error.message);
        setLendo(false);
        return;
      }
      if (rAtual.error) {
        setErro(/aplicativos_mes/.test(rAtual.error.message || "")
          ? "Falta rodar a migração 249 no Supabase." : rAtual.error.message);
        setLendo(false);
        return;
      }
      // A promoção é a do mês corrente. No começo do mês, app que ainda não
      // vendeu nada usa o mês anterior, senão apareceria com promoção zero.
      const novo = {};
      for (const a of APPS) {
        const atual = (rAtual.data || []).find((l) => l.aplicativo === a.chave);
        const anterior = (rAnterior.data || []).find((l) => l.aplicativo === a.chave);
        const base = Number(atual?.itens) > 0 ? atual : Number(anterior?.itens) > 0 ? anterior : atual;
        const itens = Number(base?.itens) || 0;
        novo[a.chave] = {
          comissao: Number(base?.comissao_pct ?? atual?.comissao_pct) || 0,
          promocao: itens > 0 ? (Number(base?.desconto_loja) || 0) / itens * 100 : 0,
          mes: base === atual ? "deste mês" : "do mês passado",
        };
      }
      setPartes(novo);
      setVendas(rPrecos.data || []);
      setLendo(false);
    })();
    return () => { vivo = false; };
  }, []);

  // prato do painel por chave; chave repetida não casa com ninguém
  const pratoPorChave = useMemo(() => {
    const m = new Map();
    for (const p of pratos) {
      const k = chaveApp(p.nome);
      if (!k) continue;
      m.set(k, m.has(k) ? null : p);
    }
    return m;
  }, [pratos]);

  const { linhas, semPar } = useMemo(() => {
    const porPrato = new Map();   // prato.id -> { prato, apps: { canal: { preco, vendidos, total } } }
    const sem = new Map();        // nome -> vendidos
    for (const v of vendas) {
      const prato = pratoPorChave.get(chaveApp(v.nome));
      const total = Number(v.total_vendidos) || 0;
      if (!prato) {
        const k = v.nome;
        sem.set(k, (sem.get(k) || 0) + total);
        continue;
      }
      if (!porPrato.has(prato.id)) porPrato.set(prato.id, { prato, apps: {} });
      const r = porPrato.get(prato.id);
      const antes = r.apps[v.canal];
      // dois nomes do mesmo app caindo no mesmo prato: soma a venda e fica
      // com o preço de quem vendeu mais
      if (!antes) {
        r.apps[v.canal] = { preco: Number(v.preco) || 0, vendidos: Number(v.vendidos) || 0, total };
      } else {
        const ganha = (Number(v.vendidos) || 0) > antes.vendidos;
        r.apps[v.canal] = {
          preco: ganha ? Number(v.preco) || 0 : antes.preco,
          vendidos: ganha ? Number(v.vendidos) || 0 : antes.vendidos,
          total: antes.total + total,
        };
      }
    }
    const lista = Array.from(porPrato.values()).map((r) => {
      const p = r.prato;
      const balcao = Number(p.preco_venda) || 0;
      const temCusto = p.temFicha && p.custo > 0;
      const celulas = {};
      let totalApps = 0, maisBarato = false, margemBaixa = false, perdaBarato = 0;
      for (const a of APPS) {
        const x = r.apps[a.chave];
        if (!x) continue;
        totalApps += x.total;
        const parte = (partes[a.chave]?.comissao || 0) + (partes[a.chave]?.promocao || 0);
        const chega = x.preco * (1 - parte / 100);
        const sobra = temCusto ? chega - p.custo : null;
        const margem = temCusto && x.preco > 0 ? (sobra / x.preco) * 100 : null;
        const diferenca = x.preco - balcao;   // negativo = app mais barato
        if (balcao > 0 && diferenca < -0.005) { maisBarato = true; perdaBarato += -diferenca * x.total; }
        if (margem != null && margem < MARGEM_BAIXA_APP) margemBaixa = true;
        celulas[a.chave] = { ...x, chega, sobra, margem, diferenca };
      }
      return {
        prato: p, balcao, temCusto, celulas, totalApps, maisBarato, margemBaixa, perdaBarato,
        sobraBalcao: temCusto ? balcao - p.custo : null,
        margemBalcao: temCusto && balcao > 0 ? ((balcao - p.custo) / balcao) * 100 : null,
      };
    }).sort((a, b) => b.totalApps - a.totalApps || a.prato.nome.localeCompare(b.prato.nome));
    const semLista = Array.from(sem.entries()).sort((a, b) => b[1] - a[1]);
    return { linhas: lista, semPar: semLista };
  }, [vendas, pratoPorChave, partes]);

  if (lendo) {
    return <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#8A8778" }}>
      <Loader2 size={16} /> Lendo os pedidos dos aplicativos…
    </div>;
  }
  if (erro) return <div style={aviso}><AlertTriangle size={16} /> {erro}</div>;

  const totalItens = linhas.reduce((s, l) => s + l.totalApps, 0)
    + semPar.reduce((s, [, q]) => s + q, 0);
  const baratos = linhas.filter((l) => l.maisBarato);
  const pior = baratos.slice().sort((a, b) => b.perdaBarato - a.perdaBarato)[0];
  const piorApp = pior && APPS
    .filter((a) => pior.celulas[a.chave] && pior.celulas[a.chave].diferenca < -0.005)
    .sort((a, b) => pior.celulas[b.chave].total - pior.celulas[a.chave].total)[0];

  const k = chaveNome(busca);
  const visiveis = linhas.filter((l) =>
    (!k || chaveNome(l.prato.nome).includes(k))
    && (filtro === "todos" || (filtro === "barato" && l.maisBarato) || (filtro === "baixa" && l.margemBaixa)));

  const chip = (on) => ({ ...btnSec, borderRadius: 16, padding: "6px 12px", fontSize: 12,
    ...(on ? { background: "#FBF7EC", borderColor: "#C9A227", fontWeight: 700 } : { fontWeight: 500 }) });

  return (
    <div>
      {/* quanto cada app leva */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginBottom: 8 }}>
        {APPS.map((a) => {
          const x = partes[a.chave] || { comissao: 0, promocao: 0, mes: "" };
          const total = x.comissao + x.promocao;
          return (
            <div key={a.chave} style={card}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#22231F", marginBottom: 4 }}>{a.label}</div>
              <div style={numero}>{pct(total)}</div>
              <div style={{ height: 8, background: "#F0EBDD", borderRadius: 4, overflow: "hidden", display: "flex", margin: "8px 0 5px" }}>
                <div style={{ width: `${Math.min(x.comissao, 100)}%`, background: "#B5523B" }} />
                <div style={{ width: `${Math.min(x.promocao, 100 - Math.min(x.comissao, 100))}%`, background: "#E0A05A" }} />
              </div>
              <div style={{ fontSize: 11.5, color: "#8A8778", lineHeight: 1.5 }}>
                comissão {pct(x.comissao)} + promoção que você bancou {pct(x.promocao)} ({x.mes})
                <br />De R$ 100 no app, chegam <b style={{ color: "#22231F" }}>{brl(100 - total)}</b>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 12 }}>
        Os percentuais vêm da aba Financeiro → Aplicativos (comissão do contrato + promoção do mês).
        Mudou a comissão lá, muda aqui.
      </div>

      <div style={{ ...card, background: "#FBF7EC", marginBottom: 12, fontSize: 13, lineHeight: 1.6, color: "#55534A" }}>
        Nos últimos {DIAS_APPS} dias saíram <b style={{ color: "#22231F" }}>{Math.round(totalItens)} itens</b> pelos apps.{" "}
        {baratos.length === 0 ? (
          <>Nenhum prato está mais barato no app do que no balcão.</>
        ) : (
          <>
            Em <b style={{ color: "#22231F" }}>{baratos.length} {baratos.length === 1 ? "prato" : "pratos"}</b> o preço no app está{" "}
            <b style={{ color: "#8E2420" }}>mais barato que no balcão</b>
            {pior && piorApp && (
              <> — o que mais pesa é {pior.prato.nome} no {piorApp.label}: {brl(pior.celulas[piorApp.chave].preco)} lá
                contra {brl(pior.balcao)} aqui, e foram {Math.round(pior.celulas[piorApp.chave].total)} vendidos</>
            )}.
          </>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 170 }}>
          <Search size={15} color="#8A8778" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar prato…"
            style={{ ...input, paddingLeft: 33, width: "100%" }} />
        </div>
        {FILTROS_APPS.map((f) => (
          <button key={f.chave} onClick={() => setFiltro(f.chave)} style={chip(filtro === f.chave)}>{f.label}</button>
        ))}
      </div>

      <div style={{ ...card, padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", minWidth: 720, borderCollapse: "collapse", fontSize: 12.5 }}>
          <thead>
            <tr>
              <th style={{ ...th, width: "24%" }}>Prato</th>
              <th style={{ ...th, textAlign: "right", background: "#F5F0E2" }}>Balcão / cardápio</th>
              {APPS.map((a) => <th key={a.chave} style={{ ...th, textAlign: "right" }}>{a.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l) => (
              <tr key={l.prato.id} style={{ borderTop: "1px solid #F0EBDD" }}>
                <td style={{ ...td, verticalAlign: "top", color: "#22231F" }}>
                  <b>{l.prato.nome}</b>
                  <div style={rotuloMini}>
                    {l.temCusto ? `custo ${brl(l.prato.custo)}` : "sem ficha técnica"} · {Math.round(l.totalApps)} nos apps
                  </div>
                </td>
                <td style={{ ...td, verticalAlign: "top", textAlign: "right", background: "#FCFAF4" }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5 }}>{l.balcao > 0 ? brl(l.balcao) : "—"}</div>
                  <div style={{ fontSize: 11.5, marginTop: 2, color: corMargem(l.margemBalcao) }}>
                    {l.margemBalcao == null ? "margem —" : `sobra ${brl(l.sobraBalcao)} · ${pct(l.margemBalcao)}`}
                  </div>
                </td>
                {APPS.map((a) => {
                  const c = l.celulas[a.chave];
                  if (!c) return <td key={a.chave} style={{ ...td, verticalAlign: "top", textAlign: "right", color: "#B4AE9C" }}>não vendeu</td>;
                  const igual = l.balcao > 0 && Math.abs(c.diferenca) <= 0.005;
                  const barato = l.balcao > 0 && c.diferenca < -0.005;
                  return (
                    <td key={a.chave} style={{ ...td, verticalAlign: "top", textAlign: "right" }}>
                      <div style={{ fontWeight: 800, fontSize: 13.5 }}>{brl(c.preco)}</div>
                      <div style={rotuloMini}>{Math.round(c.total)} {Math.round(c.total) === 1 ? "vendido" : "vendidos"}</div>
                      <div style={{ fontSize: 11.5, marginTop: 2, color: corMargem(c.margem) }}>
                        {c.margem == null ? `chegam ${brl(c.chega)}` : `sobra ${brl(c.sobra)} · ${pct(c.margem)}`}
                      </div>
                      {barato && (
                        <span style={{ display: "inline-block", fontSize: 10, fontWeight: 700, background: "#FBE3DE",
                                       color: "#8E2420", borderRadius: 6, padding: "1px 5px", marginTop: 3 }}>
                          {brl(-c.diferenca)} abaixo do balcão
                        </span>
                      )}
                      {igual && (
                        <span style={{ display: "inline-block", fontSize: 10, fontWeight: 700, background: "#F0EBDD",
                                       color: "#55534A", borderRadius: 6, padding: "1px 5px", marginTop: 3 }}>
                          mesmo preço do balcão
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {visiveis.length === 0 && (
              <tr><td colSpan={2 + APPS.length} style={{ ...td, color: "#8A8778" }}>Nenhum prato com esse filtro.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {semPar.length > 0 && (
        <div style={{ fontSize: 12, color: "#55534A", marginTop: 10 }}>
          <button onClick={() => setVerSemPar((v) => !v)}
            style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer", color: "#854F0B",
                     fontWeight: 700, fontFamily: "inherit", fontSize: 12 }}>
            {semPar.length} {semPar.length === 1 ? "item dos apps não achou" : "itens dos apps não acharam"} prato no painel
            {verSemPar ? " ▴" : " ▾"}
          </button>
          {verSemPar && (
            <div style={{ marginTop: 5, lineHeight: 1.6 }}>
              {semPar.map(([nome, q]) => `${nome} (${Math.round(q)})`).join(" · ")}
              <div style={{ color: "#8A8778" }}>
                O nome no app é diferente do nome no painel. Fica de fora até os dois baterem.
              </div>
            </div>
          )}
        </div>
      )}

      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
        <b>Como se lê:</b> "preço" é o que o cliente pagou no app pelo item, tirado dos pedidos do CardápioWeb dos
        últimos {DIAS_APPS} dias (o preço que mais vendeu). "Sobra" é o que fica depois de o app levar a parte dele
        e de pagar o custo da ficha: preço × (1 − % do app) − custo. A margem é sobre o preço do app. Prato sem ficha
        técnica mostra só quanto chega, porque o custo dele é desconhecido. Nada aqui é gravado: o preço no app só
        muda quando você muda lá, no portal de cada um. As colunas iFood e Keeta calculadas da aba "Tabela de preços"
        continuam lá, como sugestão.
      </div>
    </div>
  );
}

// ===========================================================================
// ABA 1 — Preços, produto a produto
// ===========================================================================
function AbaPrecos({ pratos, insumos, fichas, compras, usoPorInsumo, canais, onInsumoCriado, onErro, onRecado, recarregar }) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [corte, setCorte] = useState("65");
  const [aberto, setAberto] = useState(null);
  const [salvando, setSalvando] = useState(null);
  const [sim, setSim] = useState({});   // { [id]: { margem, preco } }

  const precoSimulado = (p) => {
    const s = sim[p.id];
    if (s && s.preco !== undefined && s.preco !== "") {
      const n = paraNumero(s.preco);
      if (n !== null) return n;
    }
    return Number(p.preco_venda) || 0;
  };

  // ---------------------------------------------------------------------
  // A margem é PONDERADA pelo que vendeu, não é a média das margens:
  //
  //     margem = Σ (qtd × (preço − custo)) ÷ Σ (qtd × preço)
  //
  // Um refrigerante de 49% com 601 vendas pesa duzentas vezes mais que um
  // chocolate de 90% com 3. Média simples das margens diria 70% quando a
  // casa está fazendo 55%, e é por isso que ela não é usada aqui.
  //
  // E tem o faturamento, que tem dois valores diferentes:
  //
  //   faturado  — o que o cliente pagou de verdade (vem do pedido)
  //   a tabela  — quantidade × preço cadastrado
  //
  // A diferença entre os dois é desconto, combo, promoção e preço de
  // aplicativo. O lucro honesto usa o que entrou no caixa, não o que o
  // cardápio diz: lucro = faturado − custo do que saiu.
  // ---------------------------------------------------------------------
  const resumo = useMemo(() => {
    let fatTabela = 0, fatReal = 0, custoVendido = 0, extraSim = 0, semFicha = 0;
    pratos.forEach((p) => {
      const q = p.vendidos;
      if (!q) return;
      const atual = Number(p.preco_venda) || 0;
      fatTabela += q * atual;
      fatReal   += Number(p.faturado) || 0;
      extraSim  += q * (precoSimulado(p) - atual);
      if (p.temFicha && p.custo > 0) custoVendido += q * p.custo;
      else semFicha += Number(p.faturado) || q * atual;
    });
    // Sem o desempenho por produto (migração 079 ausente), fatReal vem
    // zero — aí a tabela é o melhor que existe, e é melhor que nada.
    const base = fatReal > 0 ? fatReal : fatTabela;
    const lucroAtual = base - custoVendido;
    return {
      fatAtual: base, fatTabela, fatReal, custoVendido, lucroAtual,
      lucroSim: lucroAtual + extraSim,
      desconto: fatReal > 0 ? fatTabela - fatReal : 0,
      semFicha,
    };
  }, [pratos, sim]); // eslint-disable-line react-hooks/exhaustive-deps

  const aplicarPreco = async (p, novoPreco) => {
    setSalvando(p.id);
    onErro(""); onRecado("");
    const { error } = await supabase.from("pratos")
      .update({ preco_venda: novoPreco }).eq("id", p.id);
    setSalvando(null);
    if (error) { onErro(error.message); return; }
    setSim((prev) => ({ ...prev, [p.id]: { margem: "", preco: "" } }));
    onRecado(`${p.nome}: preço gravado em ${brl(novoPreco)}. O cardápio no CardápioWeb continua com o preço antigo até você mudar lá também.`);
    recarregar();
  };

  const margemDe = (p) => (p.temFicha && p.custo > 0)
    ? margemPeloPreco(p.custo, Number(p.preco_venda) || 0)
    : null;
  const n = paraNumero(corte);
  const passaFiltro = (p) => {
    const m = margemDe(p);
    if (filtro === "maior")     return m != null && n != null && m >= n;
    if (filtro === "menor")     return m != null && n != null && m <= n;
    if (filtro === "semmargem") return m == null;
    if (filtro === "sempreco")  return !(Number(p.preco_venda) > 0);
    return true;
  };

  const visiveis = pratos
    .filter((p) => chaveNome(p.nome).includes(chaveNome(busca)))
    .filter(passaFiltro)
    .sort((a, b) => {
      // Filtrando por margem, o que interessa é a ponta: no "menor" os
      // piores primeiro, no "maior" os melhores. Sem filtro, manda o
      // faturamento — o que mais pesa no caixa aparece em cima.
      if (filtro === "menor" || filtro === "maior") {
        const ma = margemDe(a), mb = margemDe(b);
        if (ma != null && mb != null && ma !== mb) return filtro === "menor" ? ma - mb : mb - ma;
      }
      return b.faturado - a.faturado || a.nome.localeCompare(b.nome);
    });

  // Quanto do seu mês está dentro do filtro — é isso que diz se a lista
  // que você está olhando importa ou é um canto do cardápio.
  const doFiltro = visiveis.reduce((acc, p) => ({
    qtd: acc.qtd + (p.vendidos || 0),
    faturado: acc.faturado + (p.faturado || 0),
  }), { qtd: 0, faturado: 0 });

  const difLucro = resumo.lucroSim - resumo.lucroAtual;

  return (
    <div>
      <div style={{ ...card, marginBottom: 12 }}>
        <div style={rotulo}>Mês até hoje · {resumo.fatAtual > 0 ? "com o que foi vendido" : "sem venda no período"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 6 }}>
          <div>
            <div style={rotuloMini}>Faturamento</div>
            <div style={numero}>{brl(resumo.fatAtual)}</div>
            {Math.abs(resumo.desconto) > 1 && (
              <div style={rotuloMini}>
                a preço de tabela seria {brl(resumo.fatTabela)}
              </div>
            )}
          </div>
          <div>
            <div style={rotuloMini}>Custo do que saiu</div>
            <div style={{ ...numero, color: "#8E2420" }}>{brl(resumo.custoVendido)}</div>
            <div style={rotuloMini}>
              {resumo.fatAtual > 0 ? pct((resumo.custoVendido / resumo.fatAtual) * 100) + " do faturamento" : ""}
            </div>
          </div>
          <div>
            <div style={rotuloMini}>Lucro nos preços de hoje</div>
            <div style={{ ...numero, color: "#27500A" }}>{brl(resumo.lucroAtual)}</div>
            <div style={rotuloMini}>
              {resumo.fatAtual > 0 ? pct((resumo.lucroAtual / resumo.fatAtual) * 100) + " do faturamento" : ""}
            </div>
          </div>
          <div>
            <div style={rotuloMini}>Lucro com os preços simulados</div>
            <div style={{ ...numero, color: difLucro >= 0 ? "#27500A" : "#8E2420" }}>{brl(resumo.lucroSim)}</div>
            <div style={{ ...rotuloMini, color: difLucro >= 0 ? "#27500A" : "#8E2420", fontWeight: 700 }}>
              {difLucro >= 0 ? "+" : "−"}{brl(Math.abs(difLucro))} no mês
            </div>
          </div>
        </div>
        <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
          O lucro aqui é <b>faturamento menos o custo dos ingredientes</b> — não desconta pessoal,
          aluguel, cartão nem imposto. É margem de contribuição, a mesma conta do DRE.
          A margem é <b>ponderada pelo que vendeu</b>, não é a média das margens: um item só pesa na
          proporção em que sai pela porta.
          {Math.abs(resumo.desconto) > 1 && (
            <> O faturamento acima é o que <b>entrou no caixa</b>; a preço de tabela teria sido
            {" "}<b>{brl(resumo.fatTabela)}</b>, e a diferença de <b>{brl(Math.abs(resumo.desconto))}</b>
            {" "}{resumo.desconto > 0 ? "são descontos, combos e promoções" : "veio de venda acima da tabela"}.</>
          )}
          {resumo.semFicha > 0 && (
            <> <b>{brl(resumo.semFicha)}</b> do que foi vendido não tem ficha técnica e entra com
            custo zero, então o lucro real é menor que esse.</>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 170 }}>
          <Search size={15} color="#8A8778" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar prato…"
            style={{ ...input, paddingLeft: 33, width: "100%" }} />
        </div>
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ ...input, minWidth: 210 }}>
          {FILTROS_MARGEM.map((f) => <option key={f.chave} value={f.chave}>{f.label}</option>)}
        </select>
        {(filtro === "maior" || filtro === "menor") && (
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <input value={corte} inputMode="decimal" onFocus={(e) => e.target.select()}
              onChange={(e) => setCorte(e.target.value)}
              style={{ ...input, width: 72, textAlign: "right" }} />
            <span style={{ fontSize: 13, color: "#8A8778" }}>%</span>
          </div>
        )}
      </div>

      {filtro !== "todos" && (
        <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 10, lineHeight: 1.6 }}>
          <b style={{ color: "#22231F" }}>{visiveis.length}</b> {visiveis.length === 1 ? "prato" : "pratos"}
          {doFiltro.qtd > 0 && <> · {doFiltro.qtd} vendidos no mês · <b style={{ color: "#22231F" }}>{brl(doFiltro.faturado)}</b> de faturamento</>}
          {filtro === "semmargem" && <> — sem ficha técnica, entram no lucro com custo zero</>}
          {filtro === "sempreco" && <> — sem preço de venda cadastrado</>}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {visiveis.map((p) => {
          const s = sim[p.id] || {};
          const margemAtual = margemPeloPreco(p.custo, Number(p.preco_venda) || 0);
          const novoPreco = precoSimulado(p);
          const margemNova = margemPeloPreco(p.custo, novoPreco);
          const mudou = Math.abs(novoPreco - (Number(p.preco_venda) || 0)) > 0.005;
          const estaAberto = aberto === p.id;
          return (
            <div key={p.id} style={{ ...card, padding: 0, overflow: "hidden" }}>
              <button onClick={() => setAberto(estaAberto ? null : p.id)}
                style={{ display: "flex", width: "100%", gap: 10, alignItems: "center", justifyContent: "space-between",
                         background: "none", border: "none", padding: "11px 13px", cursor: "pointer", textAlign: "left" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#22231F" }}>{p.nome}</div>
                  <div style={{ fontSize: 11.5, color: "#8A8778" }}>
                    {p.temFicha ? <>custo {brl(p.custo)}</>
                                : <span style={{ color: "#8E2420" }}>sem ficha — toque para montar</span>}
                    {" · "}preço {brl(p.preco_venda)}
                    {p.vendidos > 0 && <> · {p.vendidos} vendidos no mês</>}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 15, fontWeight: 800,
                                  color: margemAtual == null || !p.temFicha ? "#8A8778" : margemAtual < 50 ? "#8E2420" : "#27500A" }}>
                      {p.temFicha ? pct(margemAtual) : "—"}
                    </div>
                    <div style={rotuloMini}>margem</div>
                  </div>
                  <ChevronDown size={16} color="#8A8778"
                    style={{ transform: estaAberto ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
                </div>
              </button>

              {estaAberto && (
                <div style={{ padding: "0 13px 13px", borderTop: "1px solid #F0EBDD" }}>
                  {p.temFicha && p.custo > 0 && (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
                        <div>
                          <label style={rotuloMini}>Quero esta margem</label>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <input value={s.margem ?? ""} inputMode="decimal" placeholder={margemAtual ? margemAtual.toFixed(0) : "65"}
                              onChange={(e) => {
                                const m = paraNumero(e.target.value);
                                const preco = m === null ? "" : precoPelaMargem(p.custo, m).toFixed(2).replace(".", ",");
                                setSim((prev) => ({ ...prev, [p.id]: { margem: e.target.value, preco } }));
                              }}
                              style={{ ...input, width: 80, textAlign: "right" }} />
                            <span style={{ fontSize: 13, color: "#8A8778" }}>%</span>
                          </div>
                        </div>
                        <div>
                          <label style={rotuloMini}>Ou este preço</label>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{ fontSize: 13, color: "#8A8778" }}>R$</span>
                            <input value={s.preco ?? ""} inputMode="decimal" placeholder={(Number(p.preco_venda) || 0).toFixed(2).replace(".", ",")}
                              onChange={(e) => {
                                const v = paraNumero(e.target.value);
                                const m = v === null ? "" : (margemPeloPreco(p.custo, v) ?? 0).toFixed(1).replace(".", ",");
                                setSim((prev) => ({ ...prev, [p.id]: { margem: m, preco: e.target.value } }));
                              }}
                              style={{ ...input, width: 100, textAlign: "right" }} />
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8,
                                    marginTop: 12, padding: "10px 12px", borderRadius: 10,
                                    background: mudou ? "#FBF7EC" : "#F6F1E7", flexWrap: "wrap" }}>
                        <div style={{ fontSize: 12.5, color: "#55534A" }}>
                          Preço {mudou ? "simulado" : "atual"}: <b style={{ color: "#22231F" }}>{brl(novoPreco)}</b>
                          {" · "}margem <b>{pct(margemNova)}</b>
                          <div style={{ fontSize: 11, color: "#8A8778", marginTop: 2 }}>
                            sobra {brl(novoPreco - p.custo)} por unidade
                            {p.vendidos > 0 && <> · {brl((novoPreco - p.custo) * p.vendidos)} no mês, nas {p.vendidos} vendidas</>}
                          </div>
                        </div>
                        {mudou && (
                          <button onClick={() => aplicarPreco(p, Number(novoPreco.toFixed(2)))}
                            disabled={salvando === p.id}
                            style={{ ...btnPri, alignSelf: "center" }}>
                            {salvando === p.id ? "Gravando…" : "Aplicar preço"}
                          </button>
                        )}
                      </div>

                      {/* A planilha também trabalha com o combo e os apps em
                          cima do mesmo custo — fica à vista pra não ter que
                          refazer a conta num papel do lado. A conta dos apps
                          é a mesma da Tabela de preços. */}
                      <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 10, lineHeight: 1.7 }}>
                        Combo (+R$ 19,99): <b style={{ color: "#22231F" }}>{brl(novoPreco + 19.99)}</b>
                        {" · "}{rotuloCanal("iFood", canais.ifood)}: <b style={{ color: "#22231F" }}>{brl(precoNoApp(novoPreco, canais.ifood, p.nome))}</b>
                        {" · "}iFood com combo: <b style={{ color: "#22231F" }}>{brl(precoNoApp(novoPreco, canais.ifood, p.nome) + 19.99)}</b>
                        {" · "}{rotuloCanal("Keeta", canais.keeta)}: <b style={{ color: "#22231F" }}>{brl(precoNoApp(novoPreco, canais.keeta, p.nome))}</b>
                      </div>
                    </>
                  )}

                  <FichaEditor prato={p} linhas={fichas[p.id] || SEM_FICHA} insumos={insumos}
                    compras={compras} usoPorInsumo={usoPorInsumo}
                    pratos={pratos} fichas={fichas} onInsumoCriado={onInsumoCriado}
                    onErro={onErro} onRecado={onRecado} recarregar={recarregar} />
                </div>
              )}
            </div>
          );
        })}
        {visiveis.length === 0 && (
          <div style={{ ...card, fontSize: 13, color: "#8A8778" }}>
            {filtro === "todos" ? "Nenhum prato com esse nome." : "Nenhum prato nesse filtro."}
          </div>
        )}
      </div>
    </div>
  );
}

// ===========================================================================
// Ficha técnica, editável aqui mesmo
//
// Grava do jeito que o resto do sistema já grava: apaga a ficha inteira e
// insere de novo. Não é elegante, mas é o que Fichas técnicas faz, e duas
// formas diferentes de gravar a mesma tabela é como aparece divergência.
//
// A quantidade é digitada em g/ml/un e guardada em kg/l/un — a conversão
// acontece no paraBase/paraTela, nunca no meio da tela.
// ===========================================================================
function FichaEditor({ prato, linhas, insumos, compras, usoPorInsumo, pratos, fichas, onInsumoCriado, onErro, onRecado, recarregar }) {
  const porId = useMemo(() => {
    const m = {};
    insumos.forEach((i) => { m[i.id] = i; });
    return m;
  }, [insumos]);

  const daBase = useCallback(() => linhas.map((l) => ({
    insumo_id: l.insumo_id,
    valor: String(paraTela(l.quantidade, porId[l.insumo_id]?.unidade)).replace(".", ","),
  })), [linhas, porId]);

  const [itens, setItens] = useState(daBase);
  const [buscaInsumo, setBuscaInsumo] = useState("");
  const [criandoInsumo, setCriandoInsumo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [aviso1, setAviso1] = useState("");
  const [copiando, setCopiando] = useState(false);
  const [buscaPrato, setBuscaPrato] = useState("");
  const [dividindo, setDividindo] = useState(null);   // insumo_id com a caixa aberta
  const [naCaixa, setNaCaixa] = useState("");
  const [editandoPreco, setEditandoPreco] = useState(null);
  const [precoTexto, setPrecoTexto] = useState("");
  const [unidadeTexto, setUnidadeTexto] = useState("un");
  const [salvandoPreco, setSalvandoPreco] = useState(false);

  // Grava o preço do INSUMO (não a quantidade da ficha).
  //
  // É a correção certa quando o insumo está cadastrado pelo preço da
  // embalagem: o balde de Heineken leva 5 garrafas, então o "5" da ficha
  // está certo — errado é a garrafa custar R$ 24,00, que é o fardo. Mexer
  // na quantidade pra compensar preço errado conserta um prato e deixa
  // todos os outros quebrados.
  const gravarPrecoInsumo = async (ins, valor, unidade) => {
    if (!(valor > 0)) { onErro("O preço precisa ser maior que zero."); return; }
    setSalvandoPreco(true);
    onErro(""); onRecado("");
    const trocouUnidade = unidade && unidade !== ins.unidade;
    if (trocouUnidade) {
      const { error: eUn } = await supabase.from("insumos")
        .update({ unidade, atualizado_em: new Date().toISOString() })
        .eq("id", ins.id);
      if (eUn) { setSalvandoPreco(false); onErro(`${ins.nome}: ${eUn.message}`); return; }
      // A quantidade digitada era na unidade ANTIGA. Guardá-la seria
      // mentir com cara de verdade: 100 em "un" vira 100.000 g em kg.
      // Melhor apagar e pedir de novo, agora na unidade certa.
      setItens((prev) => prev.map((x) => (x.insumo_id === ins.id ? { ...x, valor: "" } : x)));
    }
    const { error } = await supabase.rpc("definir_custo_insumo", {
      p_insumo: ins.id, p_origem: "manual", p_valor: valor,
    });
    setSalvandoPreco(false);
    if (error) {
      onErro(/sem_acesso/.test(error.message || "")
        ? "Seu acesso não permite mudar o custo dos insumos."
        : `${ins.nome}: ${error.message}`);
      return;
    }
    const n = usoPorInsumo?.[ins.id] || 0;
    const un = unidade || ins.unidade;
    setDividindo(null); setEditandoPreco(null); setNaCaixa("");
    onRecado(`${ins.nome}: ${brl(valor)} por ${un}, travado em manual.`
      + (trocouUnidade ? ` A unidade mudou de ${ins.unidade} para ${un} — digite de novo quanto vai no prato.` : "")
      + (n > 1 ? ` ${n} pratos usam este insumo.` : ""));
    recarregar();
  };

  // Volta ao salvo só quando a FICHA mudou no banco. A lista de insumos também
  // muda daBase, mas criar um insumo não pode apagar o que está sendo digitado.
  const linhasVistas = React.useRef(linhas);
  useEffect(() => {
    if (linhasVistas.current === linhas) return;
    linhasVistas.current = linhas;
    setItens(daBase());
    setAviso1("");
  }, [linhas, daBase]);

  // Copiar a ficha de outro prato SOMA ao que já está aqui, em vez de
  // substituir — é o caso do combo, que é o lanche mais a batata mais a
  // bebida. Ingrediente que já existe nesta ficha não entra de novo: a
  // quantidade que vale é a que você já tinha escolhido.
  const pratosComFicha = useMemo(() => (pratos || [])
    .filter((x) => x.id !== prato.id && (fichas?.[x.id] || []).length > 0)
    .map((x) => ({ ...x, nLinhas: (fichas[x.id] || []).length }))
    .sort((a, b) => b.faturado - a.faturado || a.nome.localeCompare(b.nome)),
    [pratos, fichas, prato.id]);

  const candidatosPrato = buscaPrato.trim().length < 2 ? [] : pratosComFicha
    .filter((x) => chaveNome(x.nome).includes(chaveNome(buscaPrato)))
    .slice(0, 8);

  const copiarDe = (origem) => {
    const vindas = (fichas[origem.id] || []).map((l) => ({
      insumo_id: l.insumo_id,
      valor: String(paraTela(l.quantidade, porId[l.insumo_id]?.unidade)).replace(".", ","),
    }));
    // A contagem é feita AQUI, com o estado atual — não dentro do
    // setItens. O atualizador do React roda depois, e quando rodava lá o
    // aviso saía sempre "0 ingredientes vieram", porque as variáveis
    // ainda valiam zero na hora de montar a frase.
    const tem = new Set(itens.map((x) => x.insumo_id));
    const add = vindas.filter((v) => !tem.has(v.insumo_id));
    const novos = add.length;
    const repetidos = vindas.length - novos;
    setItens((prev) => {
      const jaTem = new Set(prev.map((x) => x.insumo_id));
      return [...prev, ...vindas.filter((v) => !jaTem.has(v.insumo_id))];
    });
    setCopiando(false); setBuscaPrato("");
    setAviso1(`${novos} ${novos === 1 ? "ingrediente veio" : "ingredientes vieram"} de "${origem.nome}"`
      + (repetidos > 0 ? `; ${repetidos} já estava${repetidos === 1 ? "" : "m"} aqui e não ${repetidos === 1 ? "foi" : "foram"} repetido${repetidos === 1 ? "" : "s"}` : "")
      + ". Confira as quantidades e salve.");
  };

  const custoDaLinha = (it) => {
    const ins = porId[it.insumo_id];
    if (!ins) return 0;
    return paraBase(it.valor, ins.unidade) * (Number(ins.custo_medio_atual) || 0);
  };
  const custoTotal = itens.reduce((s, it) => s + custoDaLinha(it), 0);
  const vazias = itens
    .filter((it) => !(paraBase(it.valor, porId[it.insumo_id]?.unidade) > 0))
    .map((it) => porId[it.insumo_id]?.nome || "(insumo apagado)");
  // Salvar com TODAS as linhas em branco deixaria a ficha vazia de novo —
  // e de fora parece que a gravação não funcionou, quando na verdade
  // funcionou e apagou tudo. Nesse caso o botão trava. Já descartar UMA
  // linha entre várias continua permitido: aí é escolha, não acidente.
  const nenhumaValida = itens.length > 0 && vazias.length === itens.length;
  const mudou = JSON.stringify(itens) !== JSON.stringify(daBase());

  const candidatos = buscaInsumo.trim().length < 2 ? [] : insumos
    .filter((i) => semAcento(i.nome).includes(semAcento(buscaInsumo)))
    .filter((i) => !itens.some((it) => it.insumo_id === i.id))
    .slice(0, 8);
  const buscaLimpa = buscaInsumo.trim();
  const podeCriarInsumo = buscaLimpa.length >= 2 && !insumos.some((i) => chaveNome(i.nome) === chaveNome(buscaLimpa));

  const salvar = async () => {
    setSalvando(true);
    onErro(""); onRecado(""); setAviso1("");
    const validos = itens.filter((it) => porId[it.insumo_id] && paraBase(it.valor, porId[it.insumo_id].unidade) > 0);
    if (validos.length !== itens.length) {
      setAviso1("Tem linha com quantidade zerada — ela não vai ser gravada.");
    }
    const { error: eDel } = await supabase.from("prato_insumos").delete().eq("prato_id", prato.id);
    if (eDel) { setSalvando(false); onErro(eDel.message); return; }
    if (validos.length > 0) {
      const { error } = await supabase.from("prato_insumos").insert(
        validos.map((it) => ({
          prato_id: prato.id,
          insumo_id: it.insumo_id,
          quantidade: paraBase(it.valor, porId[it.insumo_id].unidade),
        }))
      );
      if (error) { setSalvando(false); onErro(error.message); return; }
    }
    setSalvando(false);
    onRecado(`Ficha técnica de ${prato.nome} gravada: custo ${brl(custoTotal)}.`);
    recarregar();
  };

  return (
    <div style={{ marginTop: 14, borderTop: "1px solid #F0EBDD", paddingTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={rotulo}>Ficha técnica</div>
        <div style={{ fontSize: 12, color: "#8A8778" }}>
          custo <b style={{ color: "#22231F" }}>{brl(custoTotal)}</b>
        </div>
      </div>

      {itens.length === 0 && (
        <div style={{ fontSize: 12, color: "#8A8778", marginTop: 8 }}>
          Este prato não tem ingredientes cadastrados — por isso ele aparece sem margem.
          Busque os insumos abaixo e monte a ficha.
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
        {itens.map((it, idx) => {
          const ins = porId[it.insumo_id];
          return (
            <React.Fragment key={it.insumo_id}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "#22231F" }}>
                {ins?.nome || "(insumo apagado)"}
                <div style={rotuloMini}>
                  {ins ? (
                    <button onClick={() => { setEditandoPreco(it.insumo_id); setPrecoTexto(String(ins.custo_medio_atual ?? "").replace(".", ",")); setUnidadeTexto(ins.unidade || "un"); setDividindo(null); }}
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer",
                               fontSize: 10.5, color: "#7A6A1E", textDecoration: "underline", fontFamily: "inherit" }}>
                      {brl(ins.custo_medio_atual)} / {ins.unidade} · editar
                    </button>
                  ) : "sem cadastro"}
                  {String(it.valor).includes("/") && paraBase(it.valor, ins?.unidade) > 0 && (
                    <span> · {String(paraTela(paraBase(it.valor, ins?.unidade), ins?.unidade)).replace(".", ",")} {unidadeDigitada(ins?.unidade)}</span>
                  )}
                  {(() => {
                    // Só avisa quando a nota discorda do que está cadastrado.
                    // Insumo composto tem custo calculado, não comprado.
                    const c = compras?.[it.insumo_id];
                    if (!ins || !c || ins.composto) return null;
                    if (Math.abs(Number(c.ultimo_preco) - (Number(ins.custo_medio_atual) || 0)) <= 0.005) return null;
                    return <span style={{ color: "#8E2420" }}> · última nota {brl(c.ultimo_preco)}</span>;
                  })()}
                </div>
              </div>
              <input value={it.valor} inputMode="text" placeholder="150 ou 1/12"
                onChange={(e) => setItens((prev) => prev.map((x, i) => (i === idx ? { ...x, valor: e.target.value } : x)))}
                style={{ ...input, width: 86, textAlign: "right" }} />
              <span style={{ fontSize: 12, color: "#8A8778", width: 26 }}>
                {unidadeDigitada(ins?.unidade)}
              </span>
              <button onClick={() => { setDividindo(dividindo === it.insumo_id ? null : it.insumo_id); setNaCaixa(""); setEditandoPreco(null); }}
                title="O preço deste insumo é de uma embalagem? Divida."
                style={{ ...btnSec, padding: "4px 7px", fontSize: 12, lineHeight: 1 }}>÷</button>
              <span style={{ fontSize: 12, color: "#55534A", width: 72, textAlign: "right",
                             fontVariantNumeric: "tabular-nums" }}>{brl(custoDaLinha(it))}</span>
              <button onClick={() => setItens((prev) => prev.filter((_, i) => i !== idx))}
                title="Tirar da ficha"
                style={{ background: "none", border: "none", cursor: "pointer", color: "#8E2420", padding: 2, lineHeight: 0 }}>
                <X size={15} />
              </button>
            </div>
            {editandoPreco === it.insumo_id && ins && (
              <div style={{ ...caixaAuxiliar, flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                  <span>R$</span>
                  <input value={precoTexto} inputMode="decimal" autoFocus
                    onChange={(e) => setPrecoTexto(e.target.value)}
                    style={{ ...input, width: 92, textAlign: "right", padding: "5px 7px" }} />
                  <span>por</span>
                  <select value={unidadeTexto} onChange={(e) => setUnidadeTexto(e.target.value)}
                    style={{ ...input, padding: "5px 6px", fontSize: 12, width: 68,
                             color: unidadeTexto !== ins.unidade ? "#8E2420" : "#55534A",
                             fontWeight: unidadeTexto !== ins.unidade ? 700 : 400 }}>
                    {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                  <button disabled={salvandoPreco || !(num(precoTexto) > 0)}
                    onClick={() => gravarPrecoInsumo(ins, num(precoTexto), unidadeTexto)}
                    style={{ ...btnPri, padding: "5px 10px", fontSize: 12 }}>
                    {salvandoPreco ? "Gravando…" : "Gravar"}
                  </button>
                  <button onClick={() => setEditandoPreco(null)} style={{ ...btnSec, padding: "5px 10px", fontSize: 12 }}>
                    Cancelar
                  </button>
                  {(usoPorInsumo?.[it.insumo_id] || 0) > 1 && (
                    <span style={{ color: "#8E2420" }}>
                      muda o custo de {usoPorInsumo[it.insumo_id]} pratos
                    </span>
                  )}
                </div>
                {unidadeTexto !== ins.unidade && (
                  <div style={{ fontSize: 11.5, color: "#8E2420", lineHeight: 1.6 }}>
                    Trocando de <b>{ins.unidade}</b> para <b>{unidadeTexto}</b>: a quantidade que você
                    digitou na ficha era na unidade antiga, então ela vai ser apagada e você digita de
                    novo — em {unidadeDigitada(unidadeTexto)}. Guardá-la seria virar 100 un em
                    100.000 g sem ninguém perceber.
                  </div>
                )}
              </div>
            )}

            {dividindo === it.insumo_id && ins && (
              <div style={caixaAuxiliar}>
                <span>O preço de {brl(ins.custo_medio_atual)} é de uma embalagem com</span>
                <input value={naCaixa} inputMode="decimal" placeholder="12" autoFocus
                  onChange={(e) => setNaCaixa(e.target.value)}
                  style={{ ...input, width: 64, textAlign: "right", padding: "5px 7px" }} />
                <span>{ins.unidade}?</span>
                {num(naCaixa) > 0 && (
                  <>
                    <button
                      disabled={salvandoPreco}
                      onClick={() => gravarPrecoInsumo(ins, (Number(ins.custo_medio_atual) || 0) / num(naCaixa), ins.unidade)}
                      style={{ ...btnPri, padding: "5px 10px", fontSize: 12 }}>
                      {salvandoPreco ? "Gravando…"
                        : `Corrigir para ${brl((Number(ins.custo_medio_atual) || 0) / num(naCaixa))} por ${ins.unidade}`}
                    </button>
                    {(usoPorInsumo?.[it.insumo_id] || 0) > 1 && (
                      <span style={{ color: "#8E2420" }}>
                        muda o custo de {usoPorInsumo[it.insumo_id]} pratos
                      </span>
                    )}
                    <button
                      onClick={() => {
                        setItens((prev) => prev.map((x, i) => (i === idx ? { ...x, valor: `1/${num(naCaixa)}` } : x)));
                        setDividindo(null); setNaCaixa("");
                      }}
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer",
                               fontSize: 11.5, color: "#7A6A1E", textDecoration: "underline", fontFamily: "inherit" }}>
                      ou usar 1/{num(naCaixa)} só nesta ficha
                    </button>
                  </>
                )}
              </div>
            )}
          </React.Fragment>
          );
        })}
      </div>

      <div style={{ marginTop: 10 }}>
        {!copiando ? (
          <button onClick={() => { setCopiando(true); setBuscaPrato(""); }}
            style={{ ...btnSec, display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
            <Plus size={13} /> Copiar a ficha de outro prato
          </button>
        ) : (
          <div style={{ ...caixaAuxiliar, flexDirection: "column", alignItems: "stretch", gap: 7 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
              <input value={buscaPrato} onChange={(e) => setBuscaPrato(e.target.value)} autoFocus
                placeholder="De qual prato? — digite 2 letras…"
                style={{ ...input, flex: 1, minWidth: 180, padding: "6px 9px" }} />
              <button onClick={() => { setCopiando(false); setBuscaPrato(""); }}
                style={{ ...btnSec, padding: "5px 10px", fontSize: 12 }}>Cancelar</button>
            </div>
            {candidatosPrato.map((x) => (
              <button key={x.id} onClick={() => copiarDe(x)}
                style={{ display: "flex", alignItems: "center", gap: 8, background: "#FFFFFF",
                         border: "1px solid #E8E2D2", borderRadius: 8, padding: "7px 10px",
                         cursor: "pointer", fontSize: 12.5, color: "#22231F", textAlign: "left",
                         fontFamily: "inherit" }}>
                {x.nome}
                <span style={{ marginLeft: "auto", color: "#8A8778", fontSize: 11.5 }}>
                  {x.nLinhas} {x.nLinhas === 1 ? "ingrediente" : "ingredientes"} · custo {brl(x.custo)}
                </span>
              </button>
            ))}
            {buscaPrato.trim().length >= 2 && candidatosPrato.length === 0 && (
              <span style={{ fontSize: 11.5, color: "#8A8778" }}>Nenhum prato com ficha e esse nome.</span>
            )}
            <span style={{ fontSize: 11, color: "#8A8778", lineHeight: 1.6 }}>
              Os ingredientes vêm <b>somando</b> ao que já está nesta ficha — é o caso do combo, que é o
              lanche mais a batata mais a bebida. O que já estiver aqui não é repetido.
            </span>
          </div>
        )}
      </div>

      <div style={{ marginTop: 10, position: "relative" }}>
        <input value={buscaInsumo} onChange={(e) => { setBuscaInsumo(e.target.value); setCriandoInsumo(false); }}
          placeholder="Adicionar ingrediente — digite 2 letras…"
          style={{ ...input, width: "100%" }} />
        {candidatos.length > 0 && (
          <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
            {candidatos.map((i) => (
              <button key={i.id}
                onClick={() => {
                  // Insumo contado por UNIDADE entra com 1: é o caso da
                  // revenda, que é a maioria do que falta no cardápio —
                  // compra a embalagem pronta e vende a embalagem pronta.
                  // Em kg/l fica vazio de propósito: ali ninguém adivinha
                  // quantos gramas vão na receita, e um "1" sorrateiro
                  // viraria 1 quilo na conta.
                  setItens((prev) => [...prev, { insumo_id: i.id, valor: i.unidade === "un" ? "1" : "" }]);
                  setBuscaInsumo("");
                }}
                style={{ display: "flex", alignItems: "center", gap: 6, background: "#F6F1E7",
                         border: "1px solid #E8E2D2", borderRadius: 8, padding: "7px 10px",
                         cursor: "pointer", fontSize: 12.5, color: "#22231F", textAlign: "left",
                         fontFamily: "inherit" }}>
                <Plus size={13} /> {i.nome}
                <span style={{ marginLeft: "auto", color: "#8A8778", fontSize: 11.5 }}>
                  {brl(i.custo_medio_atual)} / {i.unidade}
                </span>
              </button>
            ))}
          </div>
        )}
        {podeCriarInsumo && !criandoInsumo && (
          <div style={{ marginTop: 6 }}>
            {candidatos.length === 0 && (
              <div style={{ fontSize: 12.5, color: "#8A8778", marginBottom: 6 }}>Nenhum insumo com esse nome.</div>
            )}
            <button onClick={() => setCriandoInsumo(true)}
              style={{ ...btnSec, display: "flex", alignItems: "center", gap: 6 }}>
              <Plus size={13} /> Criar insumo "{buscaLimpa}"
            </button>
          </div>
        )}
        {criandoInsumo && (
          <div style={{ marginTop: 6 }}>
            <NovoInsumo nomeInicial={buscaLimpa} insumos={insumos} textoBotao="Criar e colocar na ficha"
              onCancelar={() => setCriandoInsumo(false)}
              onCriado={(novo, aviso) => {
                onInsumoCriado(novo);
                // Mesma regra da busca: un entra com 1; kg e l ficam vazios.
                setItens((prev) => [...prev, { insumo_id: novo.id, valor: novo.unidade === "un" ? "1" : "" }]);
                setBuscaInsumo("");
                setCriandoInsumo(false);
                if (aviso) onErro(aviso);
                else onRecado(`${novo.nome} criado. Digite quanto vai no prato e salve a ficha.`);
              }} />
          </div>
        )}
      </div>

      {/* O aviso de linha zerada aparece ANTES de salvar, não depois.
          Salvar uma ficha com quantidade em branco apaga o ingrediente —
          e quem está com o campo vazio quase nunca quis isso: quis
          recalcular e ainda não digitou o número novo. */}
      {vazias.length > 0 && (
        <div style={{ ...aviso, background: "#FBEFEC", borderColor: "#E8B5A8", color: "#8E2420",
                      marginTop: 10, marginBottom: 0 }}>
          <AlertTriangle size={15} />
          <span>
            {nenhumaValida ? (
              <>Falta dizer <b>quanto</b> {vazias.length === 1 ? <>de <b>{vazias[0]}</b> vai</> : "vai"} no prato.
              Digite a quantidade no campo da direita — em gramas, mililitros ou unidades, conforme o insumo.
              Enquanto estiver em branco, não dá pra gravar: salvar assim esvaziaria a ficha.</>
            ) : (
              <>{vazias.length === 1 ? "A linha" : "As linhas"} <b>{vazias.join(", ")}</b> {vazias.length === 1 ? "está" : "estão"} sem
              quantidade. Salvando assim, {vazias.length === 1 ? "ela sai" : "elas saem"} da ficha e o custo do prato cai para zero.</>
            )}
          </span>
        </div>
      )}
      {aviso1 && <div style={{ ...aviso, marginTop: 10, marginBottom: 0 }}><AlertTriangle size={15} /> {aviso1}</div>}

      {mudou && (
        <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button onClick={salvar} disabled={salvando || nenhumaValida}
            title={nenhumaValida ? "Digite quanto vai no prato" : undefined}
            style={{ ...btnPri, display: "flex", alignItems: "center", gap: 6,
                     background: nenhumaValida ? "#B4AE9C" : vazias.length > 0 ? "#8E2420" : "#22231F",
                     cursor: nenhumaValida ? "not-allowed" : "pointer" }}>
            <Save size={14} /> {salvando ? "Gravando…"
              : nenhumaValida ? "Digite a quantidade primeiro"
              : vazias.length > 0 ? `Salvar mesmo assim (perde ${vazias.length})` : "Salvar ficha"}
          </button>
          <button onClick={() => setItens(daBase())} style={btnSec}>Desfazer</button>
          <span style={{ fontSize: 11.5, color: "#8A8778" }}>
            custo passa a {brl(custoTotal)} · margem no preço de hoje {pct(margemPeloPreco(custoTotal, Number(prato.preco_venda) || 0))}
          </span>
        </div>
      )}

      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
        A quantidade é a da receita: {unidadeDigitada("kg")} para peso, {unidadeDigitada("l")} para volume,
        un para unidade — e é a quantidade que o prato consome de verdade: o balde de Heineken leva
        <b> 5</b>, não 1/12. Quando o insumo está cadastrado pelo preço da <b>embalagem</b>, o conserto é
        no preço, não na quantidade: use o <b>÷</b> ou o <b>editar</b> ao lado do preço. Insumo novo se
        cadastra em Supply Chain → Insumos; aqui só se monta a receita.
      </div>
    </div>
  );
}

// ===========================================================================
// ABA 2 — Tabela de preços: o cardápio inteiro numa grade só
//
// Serve pra fechar preço de tudo de uma vez. Digita no preço OU na margem
// (uma recalcula a outra) e grava só o que mudou, num update por prato —
// o painel não tem upsert de preço em lote, e inventar um aqui seria
// arriscar sobrescrever campo que esta tela nem lê.
//
// Os pratos vêm separados por linha, e cada linha abre com um clique. Tudo
// começa fechado: são 241 produtos. A busca abre sozinha as linhas onde
// achou algo, senão o prato encontrado ficaria escondido.
// ===========================================================================
function AbaTabela({ pratos, todosOsPratos, retornoCW, canais, canaisVersao, onMudarCanal, onErro, onRecado, recarregar }) {
  const [edit, setEdit] = useState({});   // id -> texto do preço
  const [busca, setBusca] = useState("");
  const [abertas, setAbertas] = useState(() => new Set());
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState("");

  const buscando = chaveNome(busca) !== "";
  const visiveis = pratos
    .filter((p) => chaveNome(p.nome).includes(chaveNome(busca)))
    .sort((a, b) => a.nome.localeCompare(b.nome));

  // "Sem linha" vai por último: é o que falta classificar, não uma linha.
  const grupos = useMemo(() => {
    const porLinha = new Map();
    for (const p of visiveis) {
      const l = p.linha_produto || "Sem linha";
      if (!porLinha.has(l)) porLinha.set(l, []);
      porLinha.get(l).push(p);
    }
    return Array.from(porLinha.entries())
      .sort(([a], [b]) => (a === "Sem linha") - (b === "Sem linha") || a.localeCompare(b));
  }, [visiveis]);

  const alternar = (l) => setAbertas((atual) => {
    const nova = new Set(atual);
    if (nova.has(l)) nova.delete(l); else nova.add(l);
    return nova;
  });

  const precoDe = (p) => {
    const t = edit[p.id];
    if (t === undefined || t === "") return Number(p.preco_venda) || 0;
    return paraNumero(t) ?? (Number(p.preco_venda) || 0);
  };
  const mudouP = (p) => Math.abs(precoDe(p) - (Number(p.preco_venda) || 0)) > 0.005;
  const alterados = pratos.filter(mudouP);

  const salvarTudo = async () => {
    setSalvando(true); onErro(""); onRecado("");
    let feitos = 0;
    for (const p of alterados) {
      setProgresso(`${feitos + 1} de ${alterados.length}…`);
      const { error } = await supabase.from("pratos")
        .update({ preco_venda: Number(precoDe(p).toFixed(2)) }).eq("id", p.id);
      if (error) { setSalvando(false); setProgresso(""); onErro(`${p.nome}: ${error.message}`); return; }
      feitos += 1;
    }
    setSalvando(false); setProgresso(""); setEdit({});
    onRecado(`${feitos} ${feitos === 1 ? "preço gravado" : "preços gravados"}. O cardápio no CardápioWeb continua com os preços antigos até você mudar lá também.`);
    recarregar();
  };

  return (
    <div>
      <ConexaoCardapioWeb retorno={retornoCW} onErro={onErro} onRecado={onRecado} />

      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 170 }}>
          <Search size={15} color="#8A8778" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar prato…"
            style={{ ...input, paddingLeft: 33, width: "100%" }} />
        </div>
      </div>

      <QuadroCanais key={canaisVersao} canais={canais} onMudar={onMudarCanal} />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 10 }}>
        <ImportarCardapio pratos={todosOsPratos || pratos}
          onPronto={(msg) => { onRecado(msg); recarregar(); }} />
        <PuxarPrecos pratos={pratos}
          onPronto={(msg, ids) => {
            // O preço aplicado vale mais que o digitado e ainda não gravado.
            setEdit((atual) => {
              const novo = { ...atual };
              ids.forEach((id) => { delete novo[id]; });
              return novo;
            });
            onRecado(msg);
            recarregar();
          }} />
      </div>

      {alterados.length > 0 && (
        <div style={{ ...card, marginBottom: 10, display: "flex", justifyContent: "space-between",
                      alignItems: "center", gap: 10, flexWrap: "wrap", background: "#FBF7EC" }}>
          <div style={{ fontSize: 12.5, color: "#55534A" }}>
            <b style={{ color: "#22231F" }}>{alterados.length}</b> {alterados.length === 1 ? "preço alterado" : "preços alterados"} e ainda não gravado{alterados.length === 1 ? "" : "s"}.
            {progresso && <> Gravando {progresso}</>}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setEdit({})} style={btnSec}>Desfazer tudo</button>
            <button onClick={salvarTudo} disabled={salvando} style={{ ...btnPri, display: "flex", alignItems: "center", gap: 6 }}>
              <Save size={14} /> {salvando ? "Gravando…" : "Salvar todos"}
            </button>
          </div>
        </div>
      )}

      {grupos.map(([nomeLinha, itens]) => {
        const aberta = buscando || abertas.has(nomeLinha);
        const alteradosLinha = itens.filter(mudouP).length;
        return (
          <div key={nomeLinha} style={{ ...card, padding: 0, overflow: "hidden", marginBottom: 8 }}>
            <button onClick={() => alternar(nomeLinha)} aria-expanded={aberta} disabled={buscando}
              style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8,
                       padding: "12px 14px", border: "none", background: "transparent", textAlign: "left",
                       cursor: buscando ? "default" : "pointer", fontFamily: "inherit", color: "#22231F" }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>
                {nomeLinha}
                <span style={{ fontSize: 12, fontWeight: 400, color: "#8A8778", marginLeft: 6 }}>
                  {itens.length} {itens.length === 1 ? "item" : "itens"}
                </span>
                {alteradosLinha > 0 && (
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#854F0B", marginLeft: 8 }}>
                    {alteradosLinha} não {alteradosLinha === 1 ? "gravado" : "gravados"}
                  </span>
                )}
              </span>
              <ChevronDown size={16} color="#8A8778"
                style={{ transform: aberta ? "rotate(180deg)" : "none", flexShrink: 0 }} />
            </button>
            {aberta && (
              <div style={{ overflowX: "auto", borderTop: "1px solid #F0EBDD" }}>
                <table style={{ width: "100%", minWidth: 640, tableLayout: "fixed", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      <th style={{ ...th, width: "32%" }}>Prato</th>
                      <th style={{ ...th, textAlign: "right" }}>Custo</th>
                      <th style={{ ...th, textAlign: "right" }}>Preço</th>
                      <th style={{ ...th, textAlign: "right" }}>Margem</th>
                      {CANAIS_APP.map((c) => <th key={c.chave} style={{ ...th, textAlign: "right" }}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((p) => {
                      const preco = precoDe(p);
                      const m = p.temFicha && p.custo > 0 ? margemPeloPreco(p.custo, preco) : null;
                      const alterado = mudouP(p);
                      return (
                        <tr key={p.id} style={{ borderTop: "1px solid #F0EBDD", background: alterado ? "#FBF7EC" : "transparent" }}>
                          <td style={{ ...td, color: "#22231F" }}>
                            {p.nome}
                            {p.vendidos > 0 && <div style={rotuloMini}>{p.vendidos} no mês</div>}
                          </td>
                          <td style={{ ...td, textAlign: "right", color: p.temFicha ? "#55534A" : "#B4AE9C" }}>
                            {p.temFicha ? brl(p.custo) : "sem ficha"}
                          </td>
                          <td style={{ ...td, textAlign: "right" }}>
                            <input value={edit[p.id] ?? (Number(p.preco_venda) || 0).toFixed(2).replace(".", ",")}
                              inputMode="decimal" onFocus={(e) => e.target.select()}
                              onChange={(e) => setEdit((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              style={{ ...input, width: 76, textAlign: "right", padding: "6px 8px" }} />
                          </td>
                          <td style={{ ...td, textAlign: "right", fontWeight: 700,
                                       color: m == null ? "#B4AE9C" : m < 50 ? "#8E2420" : "#27500A" }}>
                            {m == null ? "—" : pct(m)}
                            {p.temFicha && p.custo > 0 && (
                              <div style={{ ...rotuloMini, fontWeight: 400 }}>
                                65% = {brl(precoPelaMargem(p.custo, 65))}
                              </div>
                            )}
                          </td>
                          {CANAIS_APP.map((c) => {
                            const valor = precoNoApp(preco, canais[c.chave], p.nome);
                            return (
                              <td key={c.chave} style={{ ...td, textAlign: "right", fontWeight: 700, color: valor > 0 ? "#22231F" : "#B4AE9C" }}>
                                {valor > 0 ? brl(valor) : "—"}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
      {visiveis.length === 0 && (
        <div style={{ ...card, fontSize: 13, color: "#8A8778" }}>Nenhum prato com esse filtro.</div>
      )}

      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
        A coluna da direita mostra a margem que o preço digitado dá, e embaixo quanto o prato
        custaria a 65% — a margem que a sua planilha usa como referência. Prato sem ficha técnica
        não tem margem: o custo dele é desconhecido, não é zero. iFood e Keeta são calculados a
        partir do preço e não são gravados: nos aplicativos o preço só muda quando você muda lá.
      </div>
    </div>
  );
}

// Cadastra um insumo aqui mesmo, sem ir ao Supply Chain. Sem preço ele entra
// com custo zero, e "Preço dos insumos" já aponta quem falta completar. Com
// preço, passa pela mesma função de quem corrige preço nesta tela: fica
// travado em manual, senão a próxima nota trocaria o que acabou de ser digitado.
function NovoInsumo({ nomeInicial = "", insumos, textoBotao, onCriado, onCancelar }) {
  const [nome, setNome] = useState(nomeInicial);
  const [unidade, setUnidade] = useState("kg");
  const [preco, setPreco] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const criar = async () => {
    const limpo = nome.trim();
    if (!limpo) { setErro("Dê um nome ao insumo."); return; }
    if (insumos.some((i) => chaveNome(i.nome) === chaveNome(limpo))) {
      setErro("Já existe um insumo com esse nome. Procure por ele na busca.");
      return;
    }
    const valor = preco.trim() === "" ? 0 : paraNumero(preco);
    if (valor === null || valor < 0) { setErro("Digite o preço só com números, como 49,90."); return; }

    setSalvando(true); setErro("");
    const colunas = "id, nome, unidade, custo_medio_atual, composto, origem_custo, custo_manual";
    const { data, error } = await supabase.from("insumos")
      .insert({ nome: limpo, unidade }).select(colunas).single();
    if (error) {
      setSalvando(false);
      setErro(/duplicate key|23505/i.test(error.message || "")
        ? "Já existe um insumo com esse nome. Procure por ele na busca."
        : error.message);
      return;
    }
    let novo = data;
    let aviso = "";
    if (valor > 0) {
      const { error: ePreco } = await supabase.rpc("definir_custo_insumo", {
        p_insumo: data.id, p_origem: "manual", p_valor: valor,
      });
      if (ePreco) {
        aviso = `${limpo} foi criado, mas o preço não foi gravado: ${
          /sem_acesso/.test(ePreco.message || "") ? "seu acesso não permite mudar o custo dos insumos." : ePreco.message}`;
      } else {
        const { data: lido } = await supabase.from("insumos").select(colunas).eq("id", data.id).maybeSingle();
        novo = lido || { ...data, custo_medio_atual: valor };
      }
    }
    setSalvando(false);
    onCriado(novo, aviso);
  };

  return (
    <div style={{ ...card, background: "#FBF7EC" }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#22231F", marginBottom: 8 }}>Novo insumo</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
        <label style={{ fontSize: 11.5, color: "#8A8778" }}>
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} autoFocus
            style={{ ...input, width: "100%", marginTop: 3, display: "block" }} />
        </label>
        <label style={{ fontSize: 11.5, color: "#8A8778" }}>
          Comprado em
          <select value={unidade} onChange={(e) => setUnidade(e.target.value)}
            style={{ ...input, width: "100%", marginTop: 3, display: "block" }}>
            {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 11.5, color: "#8A8778" }}>
          Preço por {unidade} (R$)
          <input value={preco} onChange={(e) => setPreco(e.target.value)} inputMode="decimal" placeholder="opcional"
            style={{ ...input, width: "100%", textAlign: "right", marginTop: 3, display: "block" }} />
        </label>
      </div>
      <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 7 }}>
        Sem preço, o insumo entra com custo zero e fica em "Preço dos insumos" para completar.
      </div>
      {erro && <div style={{ fontSize: 12, color: "#8E2420", marginTop: 7 }}>{erro}</div>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 9 }}>
        <button onClick={onCancelar} style={btnSec}>Cancelar</button>
        <button onClick={criar} disabled={salvando} style={btnPri}>{salvando ? "Criando…" : textoBotao}</button>
      </div>
    </div>
  );
}

// Traz para o painel o preço do CardápioWeb, lido dos PEDIDOS (migração 179):
// o catálogo exige uma chave de parceiro que não temos. O casamento é o mesmo
// de "Conferir preços", em Fichas técnicas: primeiro o código (nome muda,
// código não), depois o nome. Dois itens com o mesmo nome não escolhem nenhum:
// chutar aqui é trocar o preço do prato errado.
//
// O pedido não diz se o preço era de promoção, então a tela olha o que vendeu.
// Preço que dividiu as vendas ou com pouca venda vem desmarcado, senão uma
// oferta da semana vira o preço normal do prato, e a margem junto com ele.
// Preço simbólico, como o lanche de funcionário a R$ 0,01, nunca é proposto.
const DIAS_PRECOS = 30;
const PARTE_MINIMA_DO_PRECO = 0.8;
const VENDAS_MINIMAS_DO_PRECO = 3;
const PRECO_SIMBOLICO = 0.05;
function PuxarPrecos({ pratos, onPronto }) {
  const [lendo, setLendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [erro, setErro] = useState("");
  const [res, setRes] = useState(null);       // { mudam, semPar, iguais, codigos }
  const [marcados, setMarcados] = useState({});
  const [verSemPar, setVerSemPar] = useState(false);

  const ler = async () => {
    setLendo(true); setErro(""); setRes(null); setVerSemPar(false);
    const { data, error } = await supabase.rpc("precos_mais_vendidos", { p_dias: DIAS_PRECOS });
    setLendo(false);
    if (error) {
      setErro(/precos_mais_vendidos/.test(error.message || "") ? "Falta rodar a migração 179 no Supabase." : error.message);
      return;
    }

    const porId = new Map();
    const porNome = new Map();
    (data || []).forEach((it) => {
      if (it.item_id != null) porId.set(String(it.item_id), it);
      const k = chaveNome(it.nome);
      if (!k) return;
      if (!porNome.has(k)) porNome.set(k, []);
      porNome.get(k).push(it);
    });

    const mudam = [], semPar = [], codigos = [];
    let iguais = 0;
    pratos.forEach((p) => {
      let item = p.cardapioweb_item_id != null ? porId.get(String(p.cardapioweb_item_id)) : null;
      if (!item) {
        const candidatos = porNome.get(chaveNome(p.nome)) || [];
        if (candidatos.length > 1) { semPar.push({ prato: p, motivo: `${candidatos.length} itens com esse nome` }); return; }
        if (candidatos.length === 0) { semPar.push({ prato: p, motivo: `sem venda em ${DIAS_PRECOS} dias` }); return; }
        item = candidatos[0];
        if (item.item_id != null) codigos.push({ pratoId: p.id, itemId: Number(item.item_id) });
      }
      const para = Number(item.preco) || 0;
      const de = Number(p.preco_venda) || 0;
      if (Math.abs(para - de) <= 0.005) { iguais += 1; return; }
      if (para < PRECO_SIMBOLICO) { semPar.push({ prato: p, motivo: `preço simbólico de ${brl(para)} nos pedidos` }); return; }
      const total = Number(item.total_vendidos) || 0;
      const outros = (item.outros_precos || []).map((o) => brl(o.preco)).join(", ");
      const dividido = total > 0 && Number(item.vendidos) / total < PARTE_MINIMA_DO_PRECO;
      const poucas = total < VENDAS_MINIMAS_DO_PRECO;
      const aviso = dividido
        ? `Preço variou, pode ser promoção. Também vendeu a ${outros}. ${Number(item.vendidos)} de ${total} a ${brl(para)}.`
        : poucas ? `Só ${total} ${total === 1 ? "venda" : "vendas"} em ${DIAS_PRECOS} dias.` : "";
      mudam.push({ prato: p, de, para, aviso });
    });
    mudam.sort((a, b) => a.prato.nome.localeCompare(b.prato.nome));
    semPar.sort((a, b) => a.prato.nome.localeCompare(b.prato.nome));
    setMarcados(Object.fromEntries(mudam.map((d) => [d.prato.id, !d.aviso])));
    setRes({ mudam, semPar, iguais, codigos });
  };

  const escolhidos = res ? res.mudam.filter((d) => marcados[d.prato.id]) : [];

  const aplicar = async () => {
    setAplicando(true); setErro("");
    // O código fica gravado mesmo sem mudar o preço: da próxima vez esse
    // prato entra pelo caminho seguro, sem depender do nome.
    for (const c of res.codigos) {
      await supabase.from("pratos").update({ cardapioweb_item_id: c.itemId }).eq("id", c.pratoId);
    }
    for (const d of escolhidos) {
      const { error } = await supabase.from("pratos").update({ preco_venda: d.para }).eq("id", d.prato.id);
      if (error) { setAplicando(false); setErro(`${d.prato.nome}: ${error.message}`); return; }
    }
    setAplicando(false);
    const n = escolhidos.length;
    const ids = escolhidos.map((d) => d.prato.id);
    setRes(null);
    onPronto(n === 0 ? "Nenhum preço alterado." : `${n} ${n === 1 ? "preço atualizado" : "preços atualizados"} a partir do CardápioWeb.`, ids);
  };

  return (
    <>
      <button onClick={ler} disabled={lendo} style={{ ...btnSec, display: "flex", alignItems: "center", gap: 6 }}>
        <RefreshCw size={14} /> {lendo ? "Lendo os pedidos…" : "Puxar preços do CardápioWeb"}
      </button>
      {erro && (
        <div style={{ width: "100%", fontSize: 12, color: "#8E2420", display: "flex", gap: 6, alignItems: "center" }}>
          <AlertTriangle size={14} style={{ flexShrink: 0 }} /> {erro}
        </div>
      )}
      {res && (
        <div style={{ ...card, width: "100%" }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#22231F" }}>
            {res.mudam.length === 0 ? "Nenhum preço diferente nos pedidos"
              : `${res.mudam.length} ${res.mudam.length === 1 ? "preço diferente" : "preços diferentes"} nos pedidos`}
          </div>
          <div style={{ fontSize: 12, color: "#8A8778", margin: "2px 0 8px" }}>
            Preço mais vendido no cardápio próprio, últimos {DIAS_PRECOS} dias · {res.iguais} já {res.iguais === 1 ? "igual" : "iguais"} · nada muda até você aplicar
          </div>
          {res.mudam.map((d) => (
            <label key={d.prato.id} style={{ display: "grid", gridTemplateColumns: "22px minmax(0, 1fr) auto", gap: 8, alignItems: "center",
                                             padding: "7px 0", borderTop: "1px solid #F0EBDD", fontSize: 12.5, cursor: "pointer" }}>
              <input type="checkbox" checked={!!marcados[d.prato.id]}
                onChange={(e) => setMarcados((m) => ({ ...m, [d.prato.id]: e.target.checked }))} />
              <span style={{ color: "#22231F", minWidth: 0 }}>
                {d.prato.nome}
                {d.aviso && <div style={rotuloMini}>{d.aviso}</div>}
              </span>
              <span style={{ whiteSpace: "nowrap" }}>{brl(d.de)} → <b>{brl(d.para)}</b></span>
            </label>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap",
                        borderTop: "1px solid #F0EBDD", paddingTop: 10 }}>
            <span style={{ fontSize: 11.5, color: "#8A8778" }}>
              {res.mudam.length > 0 ? `${escolhidos.length} ${escolhidos.length === 1 ? "selecionado" : "selecionados"}. iFood e Keeta recalculam sozinhos.` : ""}
            </span>
            <span style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setRes(null)} style={btnSec}>{res.mudam.length === 0 ? "Fechar" : "Cancelar"}</button>
              {escolhidos.length > 0 && (
                <button onClick={aplicar} disabled={aplicando} style={btnPri}>
                  {aplicando ? "Aplicando…" : `Aplicar ${escolhidos.length} ${escolhidos.length === 1 ? "preço" : "preços"}`}
                </button>
              )}
            </span>
          </div>
          {res.semPar.length > 0 && (
            <div style={{ marginTop: 10, borderTop: "1px solid #F0EBDD", paddingTop: 8 }}>
              <button onClick={() => setVerSemPar((v) => !v)} aria-expanded={verSemPar}
                style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, border: "none",
                         background: "transparent", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, color: "#22231F" }}>
                {res.semPar.length} {res.semPar.length === 1 ? "prato não alterado" : "pratos não alterados"}
                <ChevronDown size={15} color="#8A8778" style={{ transform: verSemPar ? "rotate(180deg)" : "none" }} />
              </button>
              {verSemPar && res.semPar.map((x) => (
                <div key={x.prato.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, padding: "5px 0" }}>
                  <span style={{ color: "#22231F" }}>{x.prato.nome}</span>
                  <span style={{ color: "#8A8778", whiteSpace: "nowrap" }}>{x.motivo}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// Margem e entrega de cada aplicativo. A tabela recalcula enquanto digita;
// grava ao sair do campo. Valor inválido não chega à conta nem ao banco.
function QuadroCanais({ canais, onMudar }) {
  const paraTexto = (v) => String(Number(v) || 0).replace(".", ",");
  const [textos, setTextos] = useState(() => Object.fromEntries(CANAIS_APP.map((c) => [c.chave, {
    margem_pct: paraTexto(canais[c.chave]?.margem_pct),
    entrega_pct: paraTexto(canais[c.chave]?.entrega_pct),
  }])));
  const [erro, setErro] = useState("");
  const [gravado, setGravado] = useState(false);

  const validar = (t) => {
    const margem = paraNumero(t.margem_pct);
    const entrega = paraNumero(t.entrega_pct);
    if (margem === null || entrega === null || margem < 0 || entrega < 0 || margem + entrega > LIMITE_CANAL) return null;
    return { margem_pct: margem, entrega_pct: entrega };
  };
  const digitar = (chave, campo, valor) => {
    const novo = { ...textos[chave], [campo]: valor };
    setTextos((atual) => ({ ...atual, [chave]: novo }));
    setGravado(false);
    const valores = validar(novo);
    if (!valores) { setErro(`Margem mais entrega precisa ficar entre 0 e ${LIMITE_CANAL}%.`); return; }
    setErro("");
    onMudar(chave, valores);
  };
  const gravar = async (chave) => {
    const valores = validar(textos[chave]);
    if (!valores) return;
    const { error } = await supabase.from("precos_canais")
      .upsert({ canal: chave, ...valores, atualizado_em: new Date().toISOString() }, { onConflict: "canal" });
    if (error) {
      setErro(/precos_canais/.test(error.message || "")
        ? "Falta rodar a migração 176 no Supabase. A conta funciona, mas estes percentuais não ficam guardados."
        : error.message);
      return;
    }
    setGravado(true);
  };

  return (
    <div style={{ ...card, marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#22231F" }}>Preço nos aplicativos</div>
        {gravado && <div style={{ fontSize: 11.5, color: "#27500A" }}>Gravado</div>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
        {CANAIS_APP.flatMap((c) => [
          { campo: "margem_pct", rotulo: "margem %" },
          { campo: "entrega_pct", rotulo: "entrega %" },
        ].map((f) => (
          <label key={`${c.chave}-${f.campo}`} style={{ fontSize: 11.5, color: "#8A8778" }}>
            {c.label} · {f.rotulo}
            <input value={textos[c.chave][f.campo]} inputMode="decimal" onFocus={(e) => e.target.select()}
              onChange={(e) => digitar(c.chave, f.campo, e.target.value)}
              onBlur={() => gravar(c.chave)}
              style={{ ...input, width: "100%", textAlign: "right", marginTop: 3, display: "block" }} />
          </label>
        )))}
      </div>
      {erro && <div style={{ fontSize: 12, color: "#8E2420", marginTop: 7 }}>{erro}</div>}
      <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 8, lineHeight: 1.55 }}>
        Preço no app = preço ÷ (1 − margem − entrega). Item com "adicional" no nome não soma entrega.
      </div>
    </div>
  );
}

// ===========================================================================
// Importar produtos novos do CardápioWeb
//
// O "Importar pratos" de Fichas técnicas descobre o cardápio a partir dos
// PEDIDOS dos últimos 90 dias — então produto novo que ainda não vendeu
// não existe pra ele. O espetinho que entrou ontem no cardápio só
// apareceria aqui depois da primeira venda.
//
// Esta importação lê o CATÁLOGO (a mesma chamada que já confere preços),
// onde o produto existe desde que foi cadastrado lá.
//
// A trava que importa: nada é criado sem casar antes. Primeiro pelo
// código do CardápioWeb, depois pelo nome sem acento e sem pontuação, e
// incluindo prato escondido. Foi cadastro duplicado que nos custou a
// semana passada — "Rei da Selva" e "Rei da Selva (X-Tudo)" com a venda
// num e a ficha no outro. Importar sem conferir faria trinta deles.
// ===========================================================================
function chaveForte(t) {
  return semAcento(t).replace(/[^a-z0-9]/g, "");
}

// ===========================================================================
// CONECTAR CARDÁPIOWEB — login novo (OAuth), 16/12/2026
//
// O CardápioWeb parou de emitir a chave da integradora: para o painel ler o
// cardápio, o proprietário da loja autoriza o app "Painel Mr Kong" uma vez,
// na tela deles. Quem faz a troca e guarda o acesso é a função
// cardapioweb-oauth; o navegador nunca vê o acesso, só o resumo
// (cardapioweb_conexao, migração 236).
//
// A volta do CardápioWeb cai nesta tela com ?code=...&state=... — antes do
// # (forma certa) ou depois dele (se eles colarem no fim do endereço). Os
// dois jeitos são lidos aqui, e o endereço é limpo na hora, pra um F5 não
// tentar usar o mesmo código de novo.
// ===========================================================================
let retornoCardapioWebLido = undefined;   // lido uma vez por carga da página
function lerRetornoCardapioWeb() {
  if (retornoCardapioWebLido !== undefined) return retornoCardapioWebLido;
  retornoCardapioWebLido = null;
  try {
    const busca = new URLSearchParams(window.location.search);
    const hash = window.location.hash || "";
    const i = hash.indexOf("?");
    const doHash = new URLSearchParams(i >= 0 ? hash.slice(i + 1) : "");
    const pega = (k) => busca.get(k) || doHash.get(k);
    const code = pega("code");
    const state = pega("state");
    const erro = pega("error");
    if (!state || (!code && !erro)) return null;
    retornoCardapioWebLido = { code, state, erro, descricao: pega("error_description") };
    window.history.replaceState(null, "", window.location.pathname + "#financeiro/precos/tabela");
  } catch { /* sem retorno */ }
  return retornoCardapioWebLido;
}

function ConexaoCardapioWeb({ retorno, onErro, onRecado }) {
  const [conexao, setConexao] = useState(null);     // linha de cardapioweb_conexao, ou null
  const [carregado, setCarregado] = useState(false);
  const [semTabela, setSemTabela] = useState(false);
  const [ehAdmin, setEhAdmin] = useState(false);
  const [ocupado, setOcupado] = useState("");       // "conectar" | "concluir" | "testar" | "desconectar"
  const [teste, setTeste] = useState(null);
  const concluiu = React.useRef(false);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("cardapioweb_conexao");
    if (error) { setSemTabela(true); setCarregado(true); return; }
    setConexao((data || [])[0] || null);
    setCarregado(true);
  }, []);

  useEffect(() => {
    carregar();
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u?.user) return;
      const { data: p } = await supabase.from("perfis").select("is_admin").eq("id", u.user.id).maybeSingle();
      setEhAdmin(p?.is_admin === true);
    })();
  }, [carregar]);

  // Voltou do CardápioWeb: troca o código pelo acesso (uma vez só).
  useEffect(() => {
    if (!retorno || concluiu.current) return;
    concluiu.current = true;
    if (retorno.erro) {
      onErro(retorno.erro === "access_denied"
        ? "O CardápioWeb não autorizou. Só o usuário PROPRIETÁRIO da loja pode autorizar o painel."
        : `O CardápioWeb devolveu um erro: ${retorno.descricao || retorno.erro}`);
      return;
    }
    (async () => {
      setOcupado("concluir");
      const { data, error } = await supabase.functions.invoke("cardapioweb-oauth", {
        body: { acao: "concluir", code: retorno.code, state: retorno.state },
      });
      setOcupado("");
      if (error) { onErro(await extrairErroFuncao(error)); return; }
      if (data?.error) { onErro(data.error); return; }
      onRecado(data?.ambiente === "sandbox"
        ? "CardápioWeb conectado à LOJA DE TESTES. Use \"Testar leitura do cardápio\" para conferir."
        : "CardápioWeb conectado. O painel já consegue ler o cardápio.");
      carregar();
    })();
  }, [retorno, onErro, onRecado, carregar]);

  const conectar = async () => {
    setOcupado("conectar"); onErro("");
    const { data, error } = await supabase.functions.invoke("cardapioweb-oauth", { body: { acao: "iniciar" } });
    if (error) { setOcupado(""); onErro(await extrairErroFuncao(error)); return; }
    if (data?.error || !data?.url) { setOcupado(""); onErro(data?.error || "Não veio o endereço do CardápioWeb."); return; }
    window.location.href = data.url;   // vai para a tela de autorização deles
  };

  const testar = async () => {
    setOcupado("testar"); setTeste(null); onErro("");
    const { data, error } = await supabase.functions.invoke("cardapioweb-oauth", { body: { acao: "testar" } });
    setOcupado("");
    if (error) { onErro(await extrairErroFuncao(error)); return; }
    if (data?.error) { onErro(data.error); return; }
    setTeste(data);
    carregar();
  };

  const desconectar = async () => {
    if (!window.confirm("Desconectar o painel do CardápioWeb? Vendas e faturamento continuam chegando; "
                      + "só a leitura do cardápio para até conectar de novo.")) return;
    setOcupado("desconectar"); onErro("");
    const { data, error } = await supabase.functions.invoke("cardapioweb-oauth", { body: { acao: "desconectar" } });
    setOcupado("");
    if (error) { onErro(await extrairErroFuncao(error)); return; }
    if (data?.error) { onErro(data.error); return; }
    setTeste(null);
    onRecado("CardápioWeb desconectado.");
    carregar();
  };

  if (!carregado) return null;
  // Sem a migração 236 a faixa some, em vez de mostrar erro.
  if (semTabela) return null;

  const conectado = conexao?.status === "conectado";
  const caiu = conexao?.status === "precisa_autorizar";
  const testes = conexao?.ambiente === "sandbox";
  const selo = conectado
    ? { txt: testes ? "conectado · loja de testes" : "conectado", bg: "#E3F4E8", cor: "#1F7A3D" }
    : caiu
    ? { txt: "precisa autorizar de novo", bg: "#FFF4D6", cor: "#8A5A00" }
    : { txt: "não conectado", bg: "#F1EDE4", cor: "#6D6455" };
  const btnRoxo = { ...btnPri, background: "#6B2FBF" };
  const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "");

  return (
    <div style={{ ...card, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: "#6B2FBF", color: "#FFF",
                      fontWeight: 800, fontSize: 12, display: "grid", placeItems: "center", flex: "none" }}>CW</div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            Cardápio do CardápioWeb
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 9px", borderRadius: 999,
                           fontSize: 11.5, fontWeight: 700, background: selo.bg, color: selo.cor }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: selo.cor }} />{selo.txt}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: "#6D6455", marginTop: 3 }}>
            {ocupado === "concluir"
              ? "Concluindo a conexão com o CardápioWeb…"
              : conectado
              ? `${conexao.loja_nome ? `Loja ${conexao.loja_nome} · ` : ""}autorizado em ${dataBR(conexao.autorizado_em)} · o acesso se renova sozinho a cada 2 horas`
              : caiu
              ? "O CardápioWeb cancelou o acesso (app desinstalado ou permissões trocadas). Vendas e faturamento continuam chegando normalmente; só o cardápio para de atualizar."
              : "Conecte uma vez para o painel ler o cardápio e os preços de venda direto de lá. Só leitura: o painel não muda nada no CardápioWeb."}
          </div>
        </div>

        {!conectado && ehAdmin && (
          <button onClick={conectar} disabled={!!ocupado} style={{ ...btnRoxo, opacity: ocupado ? 0.6 : 1 }}>
            {ocupado === "conectar" ? "Abrindo o CardápioWeb…" : caiu ? "Autorizar de novo" : "Conectar CardápioWeb"}
          </button>
        )}
        {conectado && testes && (
          <button onClick={testar} disabled={!!ocupado} style={{ ...btnSec, opacity: ocupado ? 0.6 : 1 }}>
            {ocupado === "testar" ? "Lendo…" : "Testar leitura do cardápio"}
          </button>
        )}
        {(conectado || caiu) && ehAdmin && (
          <button onClick={desconectar} disabled={!!ocupado} style={{ ...btnSec, color: "#A33", opacity: ocupado ? 0.6 : 1 }}>
            Desconectar
          </button>
        )}
      </div>

      {!conectado && !ehAdmin && (
        <div style={{ fontSize: 12, color: "#8A8778", marginTop: 8 }}>Só um administrador pode conectar.</div>
      )}
      {teste && (
        <div style={{ ...caixaAuxiliar, marginTop: 10, display: "block" }}>
          Leu <b>{teste.itens_na_pagina}</b> {teste.itens_na_pagina === 1 ? "item" : "itens"} da {testes ? "loja de testes" : "loja"}
          {teste.total_paginas > 1 ? ` (primeira de ${teste.total_paginas} páginas)` : ""}.
          {teste.exemplos?.length > 0 && (
            <> Exemplos: {teste.exemplos.map((e) => `${e.nome} (${brl(Number(e.preco) || 0)})`).join(", ")}.</>
          )}
        </div>
      )}
    </div>
  );
}

function ImportarCardapio({ pratos, onPronto }) {
  const [aberto, setAberto] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState("");
  const [res, setRes] = useState(null);      // { novos, existentes, semPreco }
  const [marcados, setMarcados] = useState({});

  const ler = async () => {
    setLendo(true); setErro(""); setRes(null);
    const { data, error } = await supabase.functions.invoke("cardapioweb-proxy", {
      body: { acao: "catalogo_precos" },
    });
    setLendo(false);
    if (error) {
      setErro(await extrairErroFuncao(error));
      return;
    }
    if (data?.error) { setErro(data.error); return; }

    const porCodigo = new Set(pratos.map((p) => p.cardapioweb_item_id).filter((x) => x != null));
    const porNome = new Set(pratos.map((p) => chaveForte(p.nome)));
    const novos = [], existentes = [];
    (data.itens || []).forEach((it) => {
      const jaTem = (it.id != null && porCodigo.has(it.id)) || porNome.has(chaveForte(it.nome));
      (jaTem ? existentes : novos).push(it);
    });
    const marca = {};
    novos.forEach((it) => { marca[it.id ?? it.nome] = true; });
    setMarcados(marca);
    setRes({ novos, existentes: existentes.length, total: (data.itens || []).length });
  };

  const criar = async () => {
    if (!res) return;
    const escolhidos = res.novos.filter((it) => marcados[it.id ?? it.nome]);
    if (escolhidos.length === 0) return;
    setCriando(true); setErro("");
    const linhas = escolhidos.map((it) => ({
      nome: String(it.nome || "").trim(),
      preco_venda: Number(it.preco_efetivo) || 0,
      cardapioweb_item_id: it.id ?? null,
      ativo: true,
    }));
    const { error } = await supabase.from("pratos").insert(linhas);
    setCriando(false);
    if (error) { setErro(error.message); return; }
    setRes(null); setAberto(false);
    onPronto(`${linhas.length} ${linhas.length === 1 ? "prato criado" : "pratos criados"} do cardápio. `
           + "Eles entram sem ficha técnica — monte a receita de cada um na aba Preços.");
  };

  if (!aberto) {
    return (
      <button onClick={() => { setAberto(true); ler(); }} style={{ ...btnSec, display: "flex", alignItems: "center", gap: 6 }}>
        <Plus size={14} /> Importar do CardápioWeb
      </button>
    );
  }

  const escolhidos = res ? res.novos.filter((it) => marcados[it.id ?? it.nome]).length : 0;

  return (
    <div style={{ ...card, marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={rotulo}>Importar do CardápioWeb</div>
        <button onClick={() => { setAberto(false); setRes(null); setErro(""); }}
          style={{ ...btnSec, marginLeft: "auto", padding: "5px 10px", fontSize: 12 }}>Fechar</button>
      </div>

      {lendo && <div style={{ fontSize: 12.5, color: "#8A8778" }}>Lendo o cardápio…</div>}
      {erro && <div style={aviso}><AlertTriangle size={15} /> {erro}</div>}

      {res && (
        <>
          <div style={{ fontSize: 12.5, color: "#55534A", marginBottom: 8 }}>
            {res.total} itens no cardápio · <b>{res.existentes}</b> já estão no painel ·{" "}
            <b style={{ color: res.novos.length > 0 ? "#8E2420" : "#27500A" }}>{res.novos.length}</b>{" "}
            {res.novos.length === 1 ? "novo" : "novos"}
          </div>

          {res.novos.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "#8A8778" }}>
              Nada novo — todo item do cardápio já tem prato no painel.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 10,
                            maxHeight: 280, overflowY: "auto" }}>
                {res.novos.map((it) => {
                  const k = it.id ?? it.nome;
                  return (
                    <label key={k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5,
                                            color: "#22231F", cursor: "pointer", padding: "4px 2px" }}>
                      <input type="checkbox" checked={!!marcados[k]}
                        onChange={(e) => setMarcados((prev) => ({ ...prev, [k]: e.target.checked }))} />
                      {it.nome}
                      <span style={{ marginLeft: "auto", color: "#8A8778" }}>
                        {Number(it.preco_efetivo) > 0 ? brl(it.preco_efetivo) : "sem preço no cardápio"}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button onClick={criar} disabled={criando || escolhidos === 0}
                  style={{ ...btnPri, display: "flex", alignItems: "center", gap: 6 }}>
                  <Check size={14} /> {criando ? "Criando…" : `Criar ${escolhidos} ${escolhidos === 1 ? "prato" : "pratos"}`}
                </button>
                <button onClick={() => setMarcados({})} style={btnSec}>Desmarcar todos</button>
              </div>
            </>
          )}

          <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
            Só entra o que não casou com nenhum prato existente — nem pelo código do CardápioWeb, nem
            pelo nome. Desmarque o que for repetido com outro nome: <b>cadastro duplicado divide a
            venda entre dois produtos</b> e estraga qualquer relatório. Prato criado nasce sem ficha
            técnica e entra no lucro com custo zero até você montar a receita.
          </div>
        </>
      )}
    </div>
  );
}

// ===========================================================================
// ABA 3 — Preço dos insumos, com origem declarada
//
// Antes, o custo do insumo era um campo só e quem escrevesse por último
// ganhava: a nota passava por cima do que você digitou, e você digitava
// por cima da nota. Os 26 divergentes nasceram daí — ninguém estava
// errado, o campo é que não sabia a quem obedecer.
//
// Agora cada insumo diz de onde vem o custo dele, e a regra mora no banco
// (migração 152), não aqui: venha a compra da tela de notas ou de um
// lançamento manual de estoque, ela respeita a origem do mesmo jeito.
//
//   Segue a nota   — a compra confirmada atualiza sozinha. É o padrão.
//   Média 90 dias  — acompanha a média do trimestre, e assim a compra
//                    cara de emergência não vira preço de trabalho.
//   Manual         — você digita e a nota não encosta. É o lugar do ovo
//                    cadastrado pelo preço da caixa, da embalagem
//                    rateada, de tudo que a nota descreve numa unidade e
//                    a ficha usa em outra.
//   Receita        — insumo composto: custo calculado, não comprado.
// ===========================================================================
const ORIGENS = [
  { chave: "ultima_compra", label: "Segue a nota" },
  { chave: "media_90d",     label: "Média 90 dias" },
  { chave: "manual",        label: "Manual" },
];
// As três unidades que o sistema conhece. Mudar a unidade de um insumo é
// mais perigoso do que mudar o preço: a quantidade das fichas NÃO é
// convertida — 0,15 era 150 g e, virando "un", passa a ser 0,15 unidade.
// O número fica igual e o significado muda. Por isso a tela conta quantas
// fichas dependem daquilo antes de deixar salvar.
const UNIDADES = ["kg", "l", "un"];

const ROTULO_ORIGEM = {
  ultima_compra: "Segue a nota",
  media_90d: "Média 90 dias",
  manual: "Manual",
  receita: "Receita",
};
// "Precisa de atenção" é o filtro de entrada, e a definição importa: um
// insumo em MANUAL com preço diferente da nota não é pendência — é uma
// decisão sua. Foi assim que a Batata frita virou caso resolvido mesmo
// continuando a R$ 15,60 contra uma nota de R$ 0,07. Sem essa regra, tudo
// que você conserta continua na lista pra sempre.
const SITUACOES = [
  { chave: "atencao",    label: "Precisa de atenção" },
  { chave: "todos",      label: "Todos" },
  { chave: "divergente", label: "Preço diferente da nota" },
  { chave: "manual",     label: "Travados em manual" },
  { chave: "nunca",      label: "Nunca comprados" },
  { chave: "sempreco",   label: "Sem preço" },
];

function diasDesde(quando) {
  if (!quando) return null;
  const d = new Date(quando);
  if (isNaN(d)) return null;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}
function dataCurta(quando) {
  const d = new Date(quando);
  if (isNaN(d)) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
// O preço da nota pode ter 4 casas (um item rateado por embalagem dá
// 0,8333). Mostrar "0,83" no campo e gravar 0,83 perderia dinheiro de
// propósito; mostrar "41,5" em vez de "41,50" só fica feio. Então: duas
// casas quando duas bastam, quatro quando não bastam.
function textoPreco(v) {
  const n = Number(v) || 0;
  const cabeEmDuas = Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
  return (cabeEmDuas ? n.toFixed(2) : n.toFixed(4)).replace(".", ",");
}

// A tela é uma fila de pendências: linha arrumada que continua ali é linha
// que você vai reler amanhã pra lembrar que já tinha arrumado. Por isso o
// insumo salvo sai da lista na hora — sai da vista, não do banco.
function AbaInsumos({ insumos, usados, pratos, fichas, compras, semFuncao, onInsumoCriado,
                      resolvidos, onResolvido, verResolvidos, onVerResolvidos,
                      onErro, onRecado, recarregar }) {
  // edit[id] = { origem?, valor?, unidade?, forcar? }
  const [edit, setEdit] = useState({});
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState("atencao");
  const [soUsados, setSoUsados] = useState(true);
  const [criandoInsumo, setCriandoInsumo] = useState(false);
  const [renomeando, setRenomeando] = useState(null);   // { id, nome }
  const [excluindo, setExcluindo] = useState(null);     // id com a confirmação aberta
  const [gravandoLinha, setGravandoLinha] = useState(false);
  const [erroLinha, setErroLinha] = useState("");

  const abrirRenomear = (i) => { setRenomeando({ id: i.id, nome: i.nome }); setExcluindo(null); setErroLinha(""); };
  const abrirExcluir = (i) => { setExcluindo(i.id); setRenomeando(null); setErroLinha(""); };

  const salvarNome = async (i) => {
    const nome = renomeando.nome.trim();
    if (!nome) { setErroLinha("Dê um nome ao insumo."); return; }
    if (nome === i.nome) { setRenomeando(null); return; }
    if (insumos.some((x) => x.id !== i.id && chaveNome(x.nome) === chaveNome(nome))) {
      setErroLinha("Já existe um insumo com esse nome.");
      return;
    }
    setGravandoLinha(true); setErroLinha("");
    const { error } = await supabase.from("insumos")
      .update({ nome, atualizado_em: new Date().toISOString() }).eq("id", i.id);
    setGravandoLinha(false);
    if (error) {
      setErroLinha(/duplicate key|23505/i.test(error.message || "") ? "Já existe um insumo com esse nome." : error.message);
      return;
    }
    setRenomeando(null);
    // A busca podia estar no nome antigo; sem isto o insumo sumiria da lista.
    if (busca.trim()) setBusca(nome);
    onRecado(`Nome alterado para ${nome}.`);
    recarregar();
  };

  // Os pratos que usam o insumo, para o bloqueio dizer onde ele está.
  const pratosDoInsumo = (id) => pratos
    .filter((p) => (fichas[p.id] || []).some((l) => l.insumo_id === id))
    .map((p) => p.nome);

  // A exclusão segura do Supply Chain: recusa quem está em ficha ou tem
  // movimento de estoque. Um delete direto apagaria esse histórico junto.
  const confirmarExclusao = async (i) => {
    const usam = pratosDoInsumo(i.id);
    if (usam.length > 0) {
      const lista = usam.slice(0, 5).join(", ") + (usam.length > 5 ? ` e mais ${usam.length - 5}` : "");
      setErroLinha(`"${i.nome}" está em ${usam.length} ${usam.length === 1 ? "prato" : "pratos"}: ${lista}. Tire das fichas antes de excluir.`);
      return;
    }
    setGravandoLinha(true); setErroLinha("");
    const { data, error } = await supabase.rpc("excluir_insumos", { p_ids: [i.id] });
    setGravandoLinha(false);
    if (error) { setErroLinha(error.message); return; }
    const r = (data || [])[0];
    if (!r?.excluido) { setErroLinha(r?.motivo || "O banco não confirmou a exclusão. O insumo continua cadastrado."); return; }
    setExcluindo(null);
    onRecado(`${i.nome} excluído.`);
    recarregar();
  };
  const [abrindo, setAbrindo] = useState(null);   // id com o painel aberto sem ter mudado nada
  const [calc, setCalc] = useState({});           // id -> { pago, qtd, unidade }
  const [salvando, setSalvando] = useState(null);

  const porIdInsumo = useMemo(() => {
    const m = {};
    insumos.forEach((x) => { m[x.id] = x; });
    return m;
  }, [insumos]);

  const quantosPratos = useMemo(() => {
    const c = {};
    Object.values(fichas).forEach((linhas) => linhas.forEach((l) => { c[l.insumo_id] = (c[l.insumo_id] || 0) + 1; }));
    return c;
  }, [fichas]);

  const origemDe  = (i) => edit[i.id]?.origem ?? i.origem_custo ?? "ultima_compra";
  const unidadeDe = (i) => edit[i.id]?.unidade ?? i.unidade ?? "un";
  const ehComposto = (i) => !!i.composto || (i.origem_custo === "receita");
  const valorManualDe = (i) => {
    const t = edit[i.id]?.valor;
    if (t === undefined || t === "") return Number(i.custo_medio_atual) || 0;
    return paraNumero(t) ?? (Number(i.custo_medio_atual) || 0);
  };

  const compraDe = (i) => (ehComposto(i) ? null : compras?.[i.id]) || null;
  const divergencia = (i) => {
    const c = compraDe(i);
    if (!c) return null;
    const atual = Number(i.custo_medio_atual) || 0;
    const nota = Number(c.ultimo_preco) || 0;
    if (!(nota > 0) || Math.abs(nota - atual) <= 0.005) return null;
    return { nota, atual, pct: atual > 0 ? ((nota - atual) / atual) * 100 : null };
  };
  const reaplicavel = (i) => !!divergencia(i) && ["ultima_compra", "media_90d"].includes(origemDe(i));

  // ---------------------------------------------------------------------
  // Quanto o custo VAI ficar, segundo o que está escolhido na linha.
  // É a mesma regra da função custo_pela_origem no banco (migração 152) —
  // aqui ela só é repetida pra conseguir mostrar o resultado ANTES de
  // gravar. Se as duas discordarem um dia, a do banco é a que vale.
  // ---------------------------------------------------------------------
  const custoPrevisto = (i) => {
    const atual = Number(i.custo_medio_atual) || 0;
    const origem = origemDe(i);
    if (ehComposto(i)) return atual;
    if (origem === "manual") return valorManualDe(i);
    const c = compras?.[i.id];
    if (!c) return atual;
    if (origem === "ultima_compra") return Number(c.ultimo_preco) || atual;
    if (origem === "media_90d")     return Number(c.preco_medio_90d) || atual;
    return atual;
  };

  const mudouI = (i) => {
    if (edit[i.id]?.forcar) return true;
    if (unidadeDe(i) !== (i.unidade ?? "un")) return true;
    if (origemDe(i) !== (i.origem_custo ?? "ultima_compra")) return true;
    if (origemDe(i) === "manual"
        && Math.abs(valorManualDe(i) - (Number(i.custo_medio_atual) || 0)) > 0.000001) return true;
    return false;
  };

  // ---------------------------------------------------------------------
  // O impacto: quais pratos usam este insumo e o que acontece com cada um.
  // ---------------------------------------------------------------------
  const custoDoPrato = (p, trocaId, trocaValor) =>
    (fichas[p.id] || SEM_FICHA).reduce((soma, l) => {
      const preco = l.insumo_id === trocaId
        ? trocaValor
        : (Number(porIdInsumo[l.insumo_id]?.custo_medio_atual) || 0);
      return soma + (Number(l.quantidade) || 0) * preco;
    }, 0);

  const impacto = (i) => {
    const antes = Number(i.custo_medio_atual) || 0;
    const depois = custoPrevisto(i);
    const afetados = pratos
      .filter((p) => (fichas[p.id] || SEM_FICHA).some((l) => l.insumo_id === i.id))
      .map((p) => {
        const cAntes = custoDoPrato(p, i.id, antes);
        const cDepois = custoDoPrato(p, i.id, depois);
        const preco = Number(p.preco_venda) || 0;
        return {
          id: p.id, nome: p.nome, preco, vendidos: p.vendidos || 0,
          cAntes, cDepois,
          mAntes: preco > 0 ? ((preco - cAntes) / preco) * 100 : null,
          mDepois: preco > 0 ? ((preco - cDepois) / preco) * 100 : null,
          noMes: (cDepois - cAntes) * (p.vendidos || 0),
        };
      })
      .sort((a, b) => Math.abs(b.cDepois - b.cAntes) - Math.abs(a.cDepois - a.cAntes) || a.nome.localeCompare(b.nome));
    const noMes = afetados.reduce((s, x) => s + x.noMes, 0);
    return { antes, depois, afetados, noMes };
  };

  const alterados = insumos.filter(mudouI);
  const trocaramUnidade = insumos.filter((i) => unidadeDe(i) !== (i.unidade ?? "un"));
  const divergentes = insumos.filter((i) => divergencia(i));
  const pendentes = insumos.filter(reaplicavel);

  // O teste de "precisa de atenção" olha o que está GRAVADO, não o que
  // está sendo digitado. Com origemDe() aqui, trocar a origem pra Manual
  // tirava a linha do filtro no mesmo instante — ela sumia da tela com o
  // painel e os botões junto, no meio da edição. O filtro tem que
  // descrever o banco; o rascunho é outro assunto.
  const automaticoSalvo = (i) => ["ultima_compra", "media_90d"].includes(i.origem_custo ?? "ultima_compra");
  const precisaAtencao = (i) => {
    if (ehComposto(i)) return false;
    if (!(Number(i.custo_medio_atual) > 0)) return true;          // sem preço: zera o custo de quem usa
    if (!automaticoSalvo(i)) return false;                         // manual é decisão sua
    if (divergencia(i)) return true;                               // segue a nota e está atrasado
    if (!compraDe(i) && usados.has(i.id)) return true;             // palpite que nunca vai se corrigir
    return false;
  };

  const passaSituacao = (i) => {
    if (situacao === "atencao") return precisaAtencao(i);
    if (situacao === "divergente") return !!divergencia(i);
    if (situacao === "manual") return origemDe(i) === "manual";
    if (situacao === "nunca") return !compraDe(i) && !ehComposto(i);
    if (situacao === "sempreco") return !(Number(i.custo_medio_atual) > 0);
    return true;
  };

  const visiveis = insumos
    .filter((i) => semAcento(i.nome).includes(semAcento(busca)))
    .filter((i) => !soUsados || usados.has(i.id))
    .filter((i) => verResolvidos || !resolvidos.includes(i.id))
    // Linha com edição pendente ou painel aberto nunca sai da tela, seja
    // qual for o filtro: sumir no meio do trabalho perde o que foi digitado.
    .filter((i) => mudouI(i) || abrindo === i.id || passaSituacao(i))
    .sort((a, b) => (quantosPratos[b.id] || 0) - (quantosPratos[a.id] || 0) || a.nome.localeCompare(b.nome));

  const mudarOrigem = (i, origem) => setEdit((prev) => ({
    ...prev,
    [i.id]: { ...(prev[i.id] || {}), origem, forcar: false,
              valor: origem === "manual"
                ? (prev[i.id]?.valor ?? textoPreco(i.custo_medio_atual))
                : prev[i.id]?.valor },
  }));
  const travarNaNota = (i) => {
    const c = compraDe(i);
    if (!c) return;
    setEdit((prev) => ({ ...prev, [i.id]: { ...(prev[i.id] || {}), origem: "manual", valor: textoPreco(c.ultimo_preco), forcar: false } }));
  };
  const reaplicar = (i) => {
    setEdit((prev) => ({ ...prev, [i.id]: { ...(prev[i.id] || {}), forcar: true } }));
  };
  const desfazerLinha = (id) => {
    setEdit((prev) => { const c = { ...prev }; delete c[id]; return c; });
    setCalc((prev) => { const c = { ...prev }; delete c[id]; return c; });
    setAbrindo(null);
  };

  // Grava UM insumo. De propósito não existe "salvar todos" aqui: mudar o
  // preço de um insumo mexe na margem de dezenas de pratos, e um botão que
  // faz isso vinte vezes de uma vez é um botão que ninguém confere.
  const salvarUm = async (i) => {
    setSalvando(i.id); onErro(""); onRecado("");
    if (unidadeDe(i) !== (i.unidade ?? "un")) {
      const { error: eUn } = await supabase.from("insumos")
        .update({ unidade: unidadeDe(i), atualizado_em: new Date().toISOString() })
        .eq("id", i.id);
      if (eUn) { setSalvando(null); onErro(`${i.nome}: ${eUn.message}`); return; }
    }
    const origem = origemDe(i);
    const { error } = await supabase.rpc("definir_custo_insumo", {
      p_insumo: i.id, p_origem: origem,
      p_valor: origem === "manual" ? valorManualDe(i) : null,
    });
    setSalvando(null);
    if (error) {
      onErro(/sem_acesso/.test(error.message || "")
        ? "Seu acesso não permite mudar o custo dos insumos."
        : `${i.nome}: ${error.message}`);
      return;
    }
    const n = quantosPratos[i.id] || 0;
    desfazerLinha(i.id);
    onResolvido(i.id);
    onRecado(`${i.nome}: gravado. ${n > 0 ? `${n} ${n === 1 ? "prato teve" : "pratos tiveram"} o custo recalculado.` : ""}`);
    recarregar();
  };

  return (
    <div>
      <div style={{ ...card, marginBottom: 10, fontSize: 11.5, color: "#8A8778", lineHeight: 1.6 }}>
        O preço aqui é <b>por kg / l / un</b>, do jeito que você compra: um saco de 5 kg
        por R$ 160 é R$ 32,00 no kg. É deste número que sai o custo de todo prato que usa o
        insumo — e, por consequência, a margem de todos eles.
        {semFuncao ? (
          <> <b style={{ color: "#8E2420" }}>A coluna das compras está desligada</b> porque a migração 147
          ainda não foi rodada no banco.</>
        ) : (
          <> <b>Para corrigir, digite na coluna Custo e clique em Salvar na própria linha.</b> A tela
          mostra antes de gravar o que acontece com cada prato que usa o insumo. A origem vira
          <b> Manual</b> sozinha, que é o jeito de dizer "este valor é meu, não mexam"; em
          <i> Segue a nota</i>, a compra confirmada atualiza o custo sozinha.</>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1, minWidth: 170 }}>
          <Search size={15} color="#8A8778" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar insumo…"
            style={{ ...input, paddingLeft: 33, width: "100%" }} />
        </div>
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)} style={{ ...input, minWidth: 190 }}>
          {SITUACOES.map((o) => (
            <option key={o.chave} value={o.chave}>
              {o.label}
              {o.chave === "atencao" ? ` (${insumos.filter(precisaAtencao).length})` : ""}
              {o.chave === "divergente" && divergentes.length > 0 ? ` (${divergentes.length})` : ""}
            </option>
          ))}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#55534A", cursor: "pointer" }}>
          <input type="checkbox" checked={soUsados} onChange={(e) => setSoUsados(e.target.checked)} />
          Só os que estão em alguma ficha
        </label>
        <button onClick={() => setCriandoInsumo((v) => !v)} style={{ ...btnPri, display: "flex", alignItems: "center", gap: 6 }}>
          <Plus size={14} /> Novo insumo
        </button>
      </div>

      {criandoInsumo && (
        <div style={{ marginBottom: 10 }}>
          <NovoInsumo nomeInicial={busca.trim()} insumos={insumos} textoBotao="Criar insumo"
            onCancelar={() => setCriandoInsumo(false)}
            onCriado={(novo, avisoPreco) => {
              onInsumoCriado(novo);
              setCriandoInsumo(false);
              // Insumo novo não está em ficha nenhuma: com os filtros de antes
              // ele seria criado e não apareceria, parecendo que não funcionou.
              setBusca(novo.nome);
              setSituacao("todos");
              setSoUsados(false);
              if (avisoPreco) onErro(avisoPreco);
              else onRecado(`${novo.nome} criado.`);
            }} />
        </div>
      )}

      {pendentes.length > 0 && (
        <div style={{ ...aviso }}>
          <AlertTriangle size={15} />
          <span>
            <b>{pendentes.length}</b> {pendentes.length === 1 ? "insumo está" : "insumos estão"} em
            "segue a nota" com o valor antigo. Use o <b>trazer</b> na linha de cada um — e confira
            antes: se a nota descreve a caixa e a ficha gasta a unidade, o preço da nota também está
            errado, e aí é caso de digitar o valor certo à mão.
          </span>
        </div>
      )}

      {trocaramUnidade.length > 0 && (
        <div style={{ ...aviso, background: "#FBEFEC", borderColor: "#E8B5A8", color: "#8E2420",
                      alignItems: "flex-start", flexDirection: "column", gap: 4 }}>
          <div style={{ fontWeight: 700 }}>
            <AlertTriangle size={15} /> {trocaramUnidade.length === 1 ? "Um insumo mudou de unidade" : `${trocaramUnidade.length} insumos mudaram de unidade`}.
          </div>
          <div style={{ fontSize: 11.5, lineHeight: 1.6 }}>
            A quantidade das fichas <b>não é convertida</b>: o número fica igual e o significado muda.
            Um insumo em kg com 0,15 na ficha quer dizer 150 g; virando "un", aquele mesmo 0,15 passa
            a ser 0,15 unidade.{" "}
            {trocaramUnidade.map((i) => `${i.nome} (${quantosPratos[i.id] || 0} ${(quantosPratos[i.id] || 0) === 1 ? "prato" : "pratos"})`).join(" · ")}
            {" "}— confira a ficha desses depois de salvar.
          </div>
        </div>
      )}

      {resolvidos.length > 0 && (
        <div style={{ fontSize: 11.5, color: "#27500A", marginBottom: 8, display: "flex",
                      alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Check size={14} />
          {resolvidos.length} {resolvidos.length === 1 ? "insumo resolvido" : "insumos resolvidos"} agora
          {verResolvidos ? " (aparecendo na lista)" : " e fora da lista"}.
          <button onClick={() => onVerResolvidos(!verResolvidos)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer",
                     fontSize: 11.5, color: "#27500A", textDecoration: "underline", fontFamily: "inherit" }}>
            {verResolvidos ? "esconder de novo" : "mostrar"}
          </button>
        </div>
      )}

      {alterados.length > 1 && (
        <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 8 }}>
          {alterados.length} linhas com alteração pendente. Cada uma é salva na própria linha.
        </div>
      )}

      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={th}>Insumo</th>
                <th style={{ ...th, textAlign: "center" }}>Un.</th>
                <th style={th}>Origem</th>
                <th style={{ ...th, textAlign: "right" }}>Custo</th>
                <th style={{ ...th, textAlign: "right" }}>Última compra</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((i) => {
                const alterado = mudouI(i);
                const n = quantosPratos[i.id] || 0;
                const semPreco = !(Number(i.custo_medio_atual) > 0);
                const c = compraDe(i);
                const dv = divergencia(i);
                const dias = c ? diasDesde(c.ultima_data) : null;
                const composto = ehComposto(i);
                const origem = origemDe(i);
                // O painel abre SOZINHO assim que a linha muda. Antes havia um
                // botão "Salvar" na última coluna — e numa tabela larga essa
                // coluna fica fora da tela, então o botão existia sem existir.
                const painelAberto = alterado || abrindo === i.id;
                return (
                  <React.Fragment key={i.id}>
                  <tr style={{ borderTop: "1px solid #F0EBDD",
                        background: alterado ? "#FBF7EC" : dv ? "#FDFBF4" : "transparent" }}>
                    <td style={{ ...td, color: "#22231F" }}>
                      {i.nome}
                      <button onClick={() => abrirRenomear(i)} aria-label={`Editar o nome de ${i.nome}`} title="Editar nome"
                        style={{ background: "none", border: "none", padding: "2px 4px", cursor: "pointer", color: "#8A8778", verticalAlign: "middle" }}>
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => abrirExcluir(i)} aria-label={`Excluir ${i.nome}`} title="Excluir insumo"
                        style={{ background: "none", border: "none", padding: "2px 4px", cursor: "pointer", color: "#C4432B", verticalAlign: "middle" }}>
                        <Trash2 size={13} />
                      </button>
                      <div style={rotuloMini}>
                        {n === 0 ? "não está em nenhuma ficha" : `em ${n} ${n === 1 ? "prato" : "pratos"}`}
                      </div>
                      {semPreco && !composto && <div style={{ ...rotuloMini, color: "#8E2420" }}>sem preço — zera o custo de quem usa</div>}
                    </td>
                    <td style={{ ...td, textAlign: "center" }}>
                      <select value={unidadeDe(i)}
                        onChange={(e) => setEdit((prev) => ({
                          ...prev, [i.id]: { ...(prev[i.id] || {}), unidade: e.target.value },
                        }))}
                        style={{ ...input, padding: "5px 4px", fontSize: 12, width: 62,
                                 color: unidadeDe(i) !== (i.unidade ?? "un") ? "#8E2420" : "#55534A",
                                 fontWeight: unidadeDe(i) !== (i.unidade ?? "un") ? 700 : 400 }}>
                        {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                      {unidadeDe(i) !== (i.unidade ?? "un") && (
                        <div style={{ ...rotuloMini, color: "#8E2420" }}>era {i.unidade}</div>
                      )}
                    </td>
                    <td style={td}>
                      {composto ? (
                        <span style={{ color: "#8A8778" }}>Receita</span>
                      ) : (
                        <select value={origem} onChange={(e) => mudarOrigem(i, e.target.value)}
                          style={{ ...input, padding: "5px 6px", fontSize: 12, minWidth: 132 }}>
                          {ORIGENS.map((o) => <option key={o.chave} value={o.chave}>{o.label}</option>)}
                        </select>
                      )}
                      {edit[i.id]?.forcar && (
                        <div style={{ ...rotuloMini, color: "#7A6A1E" }}>vai trazer da nota</div>
                      )}
                    </td>
                    <td style={{ ...td, textAlign: "right" }}>
                      {composto ? (
                        <>
                          <div style={{ color: "#22231F" }}>{brl(i.custo_medio_atual)}</div>
                          <div style={rotuloMini}>calculado</div>
                        </>
                      ) : (
                        <>
                          {/* O campo CONTÉM o valor atual, não o mostra como
                              placeholder. Com placeholder o número aparece em
                              cinza, a pessoa clica, o cursor pisca — e o
                              backspace não apaga nada, porque por dentro o
                              campo está vazio. Parece travado sem estar. */}
                          <input value={edit[i.id]?.valor ?? textoPreco(i.custo_medio_atual)} inputMode="decimal"
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setEdit((prev) => ({
                              ...prev,
                              [i.id]: { ...(prev[i.id] || {}), origem: "manual", valor: e.target.value, forcar: false },
                            }))}
                            style={{ ...input, width: 92, textAlign: "right", padding: "6px 8px" }} />
                          <div style={rotuloMini}>{ROTULO_ORIGEM[origem]?.toLowerCase()}</div>
                          {!painelAberto && (
                            <button onClick={() => setAbrindo(i.id)}
                              style={{ background: "none", border: "none", padding: 0, cursor: "pointer",
                                       fontSize: 11, color: "#7A6A1E", textDecoration: "underline",
                                       fontFamily: "inherit" }}>
                              editar
                            </button>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {!c ? (
                        <span style={{ color: "#B4AE9C" }}>{composto ? "—" : "nunca comprado"}</span>
                      ) : (
                        <>
                          <div style={{ color: dv ? "#8E2420" : "#27500A", fontWeight: dv ? 700 : 400 }}>
                            {brl(c.ultimo_preco)}
                            {dv && dv.pct != null && (
                              <span style={{ fontSize: 11 }}> ({dv.pct > 0 ? "+" : ""}{dv.pct.toFixed(0)}%)</span>
                            )}
                          </div>
                          <div style={rotuloMini}>
                            {dataCurta(c.ultima_data)}
                            {dias != null && dias > 60 && <> · há {dias} dias</>}
                            {c.ultimo_fornecedor ? ` · ${c.ultimo_fornecedor}` : ""}
                          </div>
                          {c.compras_90d > 1 && (
                            <div style={rotuloMini}>
                              {c.compras_90d} compras em 90d · {brl(c.preco_min_90d)} a {brl(c.preco_max_90d)}
                            </div>
                          )}
                          {dv && !painelAberto && (
                            <div style={{ display: "flex", gap: 5, justifyContent: "flex-end", marginTop: 3, flexWrap: "wrap" }}>
                              {reaplicavel(i) && (
                                <button onClick={() => reaplicar(i)}
                                  style={{ ...btnSec, padding: "3px 8px", fontSize: 11 }}>trazer</button>
                              )}
                              <button onClick={() => travarNaNota(i)}
                                style={{ ...btnSec, padding: "3px 8px", fontSize: 11 }}>
                                {origem === "manual" ? "usar este valor" : "travar neste preço"}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </td>
                  </tr>

                  {renomeando?.id === i.id && (
                    <tr style={{ background: "#FBF7EC" }}>
                      <td colSpan={5} style={{ padding: "10px 13px" }}>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <input value={renomeando.nome} autoFocus aria-label="Nome do insumo"
                            onChange={(e) => { setRenomeando({ id: i.id, nome: e.target.value }); setErroLinha(""); }}
                            onKeyDown={(e) => { if (e.key === "Enter") salvarNome(i); if (e.key === "Escape") setRenomeando(null); }}
                            style={{ ...input, flex: 1, minWidth: 180 }} />
                          <button onClick={() => setRenomeando(null)} style={btnSec}>Cancelar</button>
                          <button onClick={() => salvarNome(i)} disabled={gravandoLinha} style={btnPri}>
                            {gravandoLinha ? "Salvando…" : "Salvar nome"}
                          </button>
                        </div>
                        {erroLinha && <div style={{ fontSize: 12, color: "#8E2420", marginTop: 6 }}>{erroLinha}</div>}
                      </td>
                    </tr>
                  )}

                  {excluindo === i.id && (
                    <tr style={{ background: "#FBF7EC" }}>
                      <td colSpan={5} style={{ padding: "10px 13px" }}>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ fontSize: 13, color: "#22231F" }}>Excluir "{i.nome}"? Não dá para desfazer.</span>
                          <span style={{ display: "flex", gap: 8 }}>
                            <button onClick={() => setExcluindo(null)} style={btnSec}>Cancelar</button>
                            <button onClick={() => confirmarExclusao(i)} disabled={gravandoLinha}
                              style={{ ...btnSec, color: "#8E2420", borderColor: "#E3B4AB" }}>
                              {gravandoLinha ? "Excluindo…" : "Excluir insumo"}
                            </button>
                          </span>
                        </div>
                        {erroLinha && <div style={{ fontSize: 12, color: "#8E2420", marginTop: 6 }}>{erroLinha}</div>}
                      </td>
                    </tr>
                  )}

                  {painelAberto && (
                    <tr style={{ background: "#FBF7EC" }}>
                      <td colSpan={5} style={{ padding: "12px 13px", borderTop: "1px solid #E8D48A" }}>
                        <Calculadora
                          insumo={i} unidade={unidadeDe(i)}
                          estado={calc[i.id] || {}}
                          onEstado={(v) => setCalc((prev) => ({ ...prev, [i.id]: { ...(prev[i.id] || {}), ...v } }))}
                          onUsar={(preco, un) => {
                            setEdit((prev) => ({ ...prev, [i.id]: {
                              ...(prev[i.id] || {}), origem: "manual",
                              valor: textoPreco(preco), unidade: un, forcar: false } }));
                            setCalc((prev) => { const c = { ...prev }; delete c[i.id]; return c; });
                          }} />
                        <Confirmacao insumo={i} dados={impacto(i)}
                          unidadeNova={unidadeDe(i)} origemNova={origemDe(i)}
                          alterado={alterado}
                          salvando={salvando === i.id}
                          onCancelar={() => alterado ? desfazerLinha(i.id) : setAbrindo(null)}
                          onConfirmar={() => salvarUm(i)} />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {visiveis.length === 0 && (
          <div style={{ padding: 14, fontSize: 13, color: "#8A8778" }}>Nenhum insumo nesse filtro.</div>
        )}
      </div>

      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.6 }}>
        <b>Travar neste preço</b> põe o insumo em Manual já com o valor da nota dentro: serve pro preço
        que está certo hoje e que você não quer que mude sozinho amanhã. <b>Trazer</b> só reaplica o que
        a origem já manda, pros que ficaram com valor velho. E <b>nunca comprado</b> quer dizer que
        nenhuma nota confirmada passou por ali — o preço é palpite, e a margem de quem usa herda o palpite.
      </div>
    </div>
  );
}

// ===========================================================================
// Calculadora de preço unitário
//
// Ninguém compra "o quilo"; compra o saco de 5 kg por R$ 160, o fardo de
// 24 latas por R$ 77,80, a caixa de 360 ovos por R$ 179,81. Até aqui era
// a pessoa quem tinha que fazer a divisão de cabeça antes de digitar — e
// quando ela não fazia, nascia o ovo a R$ 179,81 e a caixa de Heineken
// dentro de cada garrafa.
//
// Aqui ela diz o que pagou e por quanta coisa. A divisão é da máquina.
// ===========================================================================
function Calculadora({ insumo, unidade, estado, onEstado, onUsar }) {
  const pago = paraNumero(estado.pago) ?? 0;
  const qtd  = paraNumero(estado.qtd) ?? 0;
  const un   = estado.unidade || unidade || "un";
  // Rendimento: o que entra não é o que sai. Um saco de 20 kg de laranja
  // vira 8 litros de suco; 1 kg de carne crua vira 700 g depois de
  // grelhar. Quando isso é preenchido, o preço passa a ser POR UNIDADE DO
  // QUE SAI — que é o que a ficha do prato realmente gasta — e a unidade
  // do insumo vira a do rendimento.
  const rende    = paraNumero(estado.rende) ?? 0;
  const unRende  = estado.unRende || un;
  const temRendimento = rende > 0;
  const base     = temRendimento ? rende : qtd;
  const unFinal  = temRendimento ? unRende : un;
  const porUnidade = base > 0 ? pago / base : 0;

  return (
    <div style={{ background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10,
                  padding: "10px 12px", marginBottom: 10 }}>
      <div style={{ ...rotulo, marginBottom: 6 }}>Calcular pelo que você pagou</div>
      <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontSize: 12.5, color: "#55534A" }}>
        Paguei R$
        <input value={estado.pago ?? ""} inputMode="decimal" placeholder="160,00"
          onChange={(e) => onEstado({ pago: e.target.value })}
          style={{ ...input, width: 92, textAlign: "right", padding: "6px 8px" }} />
        por
        <input value={estado.qtd ?? ""} inputMode="decimal" placeholder="5"
          onChange={(e) => onEstado({ qtd: e.target.value })}
          style={{ ...input, width: 76, textAlign: "right", padding: "6px 8px" }} />
        <select value={un} onChange={(e) => onEstado({ unidade: e.target.value })}
          style={{ ...input, padding: "6px 6px", fontSize: 12.5, width: 68 }}>
          {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap",
                    fontSize: 12.5, color: "#55534A", marginTop: 8 }}>
        <span style={{ color: "#8A8778" }}>e isso rende</span>
        <input value={estado.rende ?? ""} inputMode="decimal" placeholder="opcional"
          onChange={(e) => onEstado({ rende: e.target.value })}
          style={{ ...input, width: 86, textAlign: "right", padding: "6px 8px" }} />
        <select value={unRende} onChange={(e) => onEstado({ unRende: e.target.value })}
          style={{ ...input, padding: "6px 6px", fontSize: 12.5, width: 68 }}>
          {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        <span style={{ color: "#8A8778" }}>de produto pronto</span>
      </div>

      {porUnidade > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10,
                      padding: "9px 11px", borderRadius: 9, background: "#F6F1E7" }}>
          <span style={{ fontSize: 12.5, color: "#55534A" }}>
            Fica <b style={{ color: "#22231F" }}>{brl(porUnidade)}</b> por {unFinal}
            {temRendimento && <> — o preço <b>do que sai</b>, não do que entra</>}
          </span>
          <button onClick={() => onUsar(porUnidade, unFinal)}
            style={{ ...btnPri, padding: "6px 11px", fontSize: 12, marginLeft: "auto" }}>
            Usar este preço
          </button>
        </div>
      )}

      <div style={{ fontSize: 11, color: "#8A8778", marginTop: 8, lineHeight: 1.6 }}>
        Um fardo de 24 latas por R$ 77,80 dá R$ 3,24 a lata. Uma caixa de 360 ovos por R$ 179,81 dá
        R$ 0,50 o ovo. <b>Quando o que sai é diferente do que entra</b>, preencha o rendimento: um saco
        de 20 kg de laranja que rende 8 litros de suco dá o preço <i>do litro de suco</i>, e aí a ficha
        do prato gasta 500 ml como manda a receita. A unidade do resultado passa a ser a do insumo.
      </div>
    </div>
  );
}

// ===========================================================================
// A confirmação: o que vai acontecer com cada prato, antes de gravar
//
// Mudar o preço de um insumo não é editar uma linha — é mexer na margem de
// todo prato que o usa. Então a tela mostra a conta feita, prato a prato,
// e só grava depois que você viu.
// ===========================================================================
const MOSTRA_ATE = 8;

function Confirmacao({ insumo, dados, unidadeNova, origemNova, alterado, salvando, onCancelar, onConfirmar }) {
  const { antes, depois, afetados, noMes } = dados;
  // Sem alteração nenhuma, o painel é só a resposta de "quem usa isto?".
  // Antes ele só aparecia depois que algo mudava, então abrir um insumo pra
  // conferir não mostrava nada — e a pergunta mais comum da tela ("quais
  // pratos dependem deste preço?") ficava sem resposta.
  const mudouPreco = alterado && Math.abs(depois - antes) > 0.000001;
  const mudouUnidade = alterado && unidadeNova !== (insumo.unidade ?? "un");
  const pct = antes > 0 ? ((depois - antes) / antes) * 100 : null;
  const [tudo, setTudo] = useState(false);
  const lista = tudo ? afetados : afetados.slice(0, MOSTRA_ATE);

  return (
    <div>
      {/* Os botões ficam AQUI, no topo. Embaixo da tabela eles sumiam da
          tela: um insumo em 30 pratos empurra o "Confirmar" uns três
          scrolls pra baixo, e botão que não se vê é botão que não
          existe — foi o que já aconteceu com o Salvar da última coluna. */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        {alterado && (
          <button onClick={onConfirmar} disabled={salvando}
            style={{ ...btnPri, display: "flex", alignItems: "center", gap: 6 }}>
            <Check size={14} /> {salvando ? "Gravando…" : "Confirmar e gravar"}
          </button>
        )}
        <button onClick={onCancelar} style={btnSec}>{alterado ? "Cancelar" : "Fechar"}</button>
        {alterado && afetados.length > 0 && (
          <span style={{ fontSize: 11.5, color: "#8A8778" }}>
            confira a lista abaixo antes de gravar
          </span>
        )}
      </div>

      <div style={{ fontSize: 13, color: "#22231F", marginBottom: 8 }}>
        <b>{insumo.nome}</b>
        {mudouPreco && (
          <> · de <b>{brl(antes)}</b> para <b style={{ color: depois > antes ? "#8E2420" : "#27500A" }}>{brl(depois)}</b>
          {pct != null && <span style={{ color: "#8A8778" }}> ({pct > 0 ? "+" : ""}{pct.toFixed(0)}%)</span>}</>
        )}
        {mudouUnidade && <> · unidade de <b>{insumo.unidade}</b> para <b style={{ color: "#8E2420" }}>{unidadeNova}</b></>}
        {!mudouPreco && !mudouUnidade && <> · {brl(antes)} por {insumo.unidade}</>}
        <> · origem <b>{ROTULO_ORIGEM[origemNova]}</b></>
      </div>

      {afetados.length === 0 ? (
        <div style={{ fontSize: 12.5, color: "#8A8778", marginBottom: 10 }}>
          Nenhuma ficha usa este insumo — nada muda de margem.
        </div>
      ) : (
        <>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase",
                        color: "#8A8778", marginBottom: 4 }}>
            {alterado
              ? `${afetados.length} ${afetados.length === 1 ? "prato muda" : "pratos mudam"}`
              : `${afetados.length} ${afetados.length === 1 ? "prato usa" : "pratos usam"} este insumo`}
          </div>
          <div style={{ overflowX: "auto", background: "#FFFFFF", border: "1px solid #E8E2D2",
                        borderRadius: 9, marginBottom: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ ...th, background: "#FFFFFF" }}>Prato</th>
                  <th style={{ ...th, background: "#FFFFFF", textAlign: "right" }}>Custo</th>
                  <th style={{ ...th, background: "#FFFFFF", textAlign: "right" }}>Margem</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.id} style={{ borderTop: "1px solid #F0EBDD" }}>
                    <td style={{ ...td, color: "#22231F" }}>
                      {x.nome}
                      <div style={rotuloMini}>
                        preço {brl(x.preco)}{x.vendidos > 0 ? ` · ${x.vendidos} no mês` : ""}
                      </div>
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {alterado ? (
                        <>
                          <span style={{ color: "#8A8778" }}>{brl(x.cAntes)}</span>
                          <span style={{ color: "#8A8778" }}> → </span>
                          <b style={{ color: x.cDepois > x.cAntes ? "#8E2420" : "#27500A" }}>{brl(x.cDepois)}</b>
                        </>
                      ) : <b style={{ color: "#22231F" }}>{brl(x.cAntes)}</b>}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {alterado ? (
                        <>
                          <span style={{ color: "#8A8778" }}>{pct2(x.mAntes)}</span>
                          <span style={{ color: "#8A8778" }}> → </span>
                          <b style={{ color: (x.mDepois ?? 0) < 50 ? "#8E2420" : "#27500A" }}>{pct2(x.mDepois)}</b>
                        </>
                      ) : <b style={{ color: (x.mAntes ?? 0) < 50 ? "#8E2420" : "#27500A" }}>{pct2(x.mAntes)}</b>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {afetados.length > MOSTRA_ATE && (
            <button onClick={() => setTudo(!tudo)} style={{ ...btnSec, fontSize: 11.5, padding: "5px 10px", marginBottom: 8 }}>
              {tudo ? "mostrar só os maiores" : `ver os outros ${afetados.length - MOSTRA_ATE}`}
            </button>
          )}
          {alterado && Math.abs(noMes) > 0.005 && (
            <div style={{ fontSize: 12.5, color: "#55534A", marginBottom: 10 }}>
              Pelo que foi vendido no mês, isso é{" "}
              <b style={{ color: noMes > 0 ? "#8E2420" : "#27500A" }}>
                {noMes > 0 ? "+" : "−"}{brl(Math.abs(noMes))}
              </b>{" "}
              de custo que a sua margem não estava contando.
            </div>
          )}
        </>
      )}

    </div>
  );
}

function pct2(v) {
  if (v === null || v === undefined || !isFinite(v)) return "—";
  return `${Number(v).toFixed(0)}%`;
}

const caixaAuxiliar = { display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap",
                        background: "#F6F1E7", border: "1px solid #E8E2D2", borderRadius: 9,
                        padding: "8px 10px", fontSize: 12, color: "#55534A" };
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const rotulo = { fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778" };
const rotuloMini = { fontSize: 10.5, color: "#8A8778" };
const numero = { fontSize: 20, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums" };
const input = { boxSizing: "border-box", padding: "8px 10px", borderRadius: 8, border: "1px solid #E8E2D2",
                fontSize: 13, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit" };
const btnPri = { background: "#22231F", color: "#F3EFE3", border: "none", borderRadius: 9,
                 padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const btnSec = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8,
                 padding: "8px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const abaAtiva = { ...btnSec, background: "#22231F", color: "#F3EFE3", border: "1px solid #22231F" };
const abaInativa = btnSec;
const aviso = { display: "flex", alignItems: "center", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
                color: "#7A6A1E", borderRadius: 10, padding: "11px 13px", fontSize: 12.5, marginBottom: 12 };
const th = { textAlign: "left", padding: "9px 12px", fontSize: 10.5, fontWeight: 800, letterSpacing: 0.4,
             textTransform: "uppercase", color: "#8A8778", background: "#FAF7EF", whiteSpace: "nowrap" };
const td = { padding: "8px 12px", verticalAlign: "middle" };

// ===== NotasFiscais.jsx =====
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft, Upload, Loader2, AlertTriangle, Pencil, Trash2, Check, FileText, Eye, Search, X, ExternalLink, RotateCcw, Plus,
} from "lucide-react";
import { supabase, extrairErroFuncao } from "../lib/supabaseClient";
import { useParecidos, AvisoParecidos, EscolherTipo, esquecerInsumos } from "./AvisoParecidos";
import { criarPonte } from "../lib/conferenciaNota";
import TriagemNotas from "./TriagemNotas";
const UNIDADES = ["un", "g", "kg", "ml", "l"];
function brl(v) { return (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function round2(n) { return Math.round((n || 0) * 100) / 100; }
function rotuloMes(ym) {
  if (!ym) return "";
  const NOMES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho",
                 "Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  const [ano, mes] = ym.split("-");
  const i = Number(mes) - 1;
  return NOMES[i] ? `${NOMES[i]} / ${ano}` : ym;
}

// Os 15 meses em volta de hoje. Chega e sobra pra qualquer nota atrasada,
// e evita o campo de data solto, onde da pra digitar 2019 sem perceber.
function mesesEscolhiveis(extra) {
  const hoje = new Date();
  const lista = [];
  for (let i = 12; i >= -2; i--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    lista.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  if (extra && !lista.includes(extra)) lista.push(extra);
  return lista.sort().reverse();
}

function fmtData(d) { if (!d) return ""; return new Date(d).toLocaleDateString("pt-BR"); }
// Data com hora: a entrada de nota acontece várias vezes no mesmo dia, e
// saber a ordem ajuda quando dois lançamentos parecem o mesmo.
function fmtDataHora(d) {
  if (!d) return "";
  const x = new Date(d);
  return `${x.toLocaleDateString("pt-BR")} ${x.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}
function round4(n) { return Math.round((n || 0) * 10000) / 10000; }
function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
// Tira acento e caixa alta pra comparar: "Açaí" e "ACAI" viram "acai".
// A faixa \u0300-\u036f é escrita em código escapado de propósito — o
// caractere acentuado cru se perde quando o arquivo passa por editor.
function semAcento(t) {
  return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const LIMITE_BUSCA = 50;

// Campo de busca de insumo.
//
// Substitui o <select> com centenas de nomes: digitando, ele filtra por
// pedaço do nome (não só pelo começo), ignorando acento, e aceita as
// palavras fora de ordem — "po leite" acha "Leite em pó".
//
// A lista é desenhada por portal, em position:fixed. O container da
// tabela de itens tem overflow:hidden pros cantos arredondados, e um
// dropdown absoluto ali dentro ficaria cortado nos últimos itens da nota.
function BuscaInsumo({ insumos, valor, onEscolher, onCriar, alerta = false }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState(-1);
  const [caixa, setCaixa] = useState(null);
  const inputRef = useRef(null);
  const fecharRef = useRef(null);

  const escolhido = insumos.find((i) => i.id === valor) || null;

  const achados = useMemo(() => {
    const termos = semAcento(busca).split(/\s+/).filter(Boolean);
    if (termos.length === 0) return insumos;
    const casam = insumos.filter((i) => {
      const plano = semAcento(i.nome);
      return termos.every((t) => plano.includes(t));
    });
    // Quem COMEÇA com o que foi digitado vem primeiro. Sem isso, quem
    // digita "leite" recebe "Adicional leite em pó" antes de "Leite em
    // pó", só porque a lista está em ordem alfabética. O sort do
    // JavaScript é estável, então dentro de cada grupo a ordem
    // alfabética continua valendo.
    const primeiro = termos[0];
    const peso = (nome) => {
      const plano = semAcento(nome);
      if (plano.startsWith(primeiro)) return 0;
      if (plano.split(/[^a-z0-9]+/).some((palavra) => palavra.startsWith(primeiro))) return 1;
      return 2;
    };
    return [...casam].sort((a, b) => peso(a.nome) - peso(b.nome));
  }, [insumos, busca]);

  const mostrados = achados.slice(0, LIMITE_BUSCA);
  const podeCriar = busca.trim().length > 0 && achados.length === 0;
  const podeLimpar = !!valor && busca.trim().length === 0;

  const posicionar = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const folgaAbaixo = window.innerHeight - r.bottom;
    const paraCima = folgaAbaixo < 180 && r.top > folgaAbaixo;
    setCaixa({
      left: r.left,
      width: r.width,
      top: paraCima ? null : r.bottom + 4,
      bottom: paraCima ? window.innerHeight - r.top + 4 : null,
      maxAltura: Math.max(120, (paraCima ? r.top : folgaAbaixo) - 14),
    });
  }, []);

  useEffect(() => {
    if (!aberto) return undefined;
    posicionar();
    const refazer = () => posicionar();
    window.addEventListener("scroll", refazer, true);
    window.addEventListener("resize", refazer);
    return () => {
      window.removeEventListener("scroll", refazer, true);
      window.removeEventListener("resize", refazer);
    };
  }, [aberto, posicionar]);

  useEffect(() => () => clearTimeout(fecharRef.current), []);

  const fechar = () => { setAberto(false); setBusca(""); setSel(-1); };

  const escolher = (insumo) => {
    onEscolher(insumo ? insumo.id : null);
    fechar();
    inputRef.current?.blur();
  };

  const aoTeclar = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAberto(true);
      setSel((v) => Math.min(v + 1, mostrados.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((v) => Math.max(v - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (podeCriar) { onCriar(busca.trim()); fechar(); return; }
      const alvo = mostrados[sel >= 0 ? sel : 0];
      if (alvo) escolher(alvo);
    } else if (e.key === "Escape") {
      e.preventDefault();
      fechar();
      inputRef.current?.blur();
    }
  };

  const borda = alerta ? "#E8D48A" : "#E8E2D2";

  return (
    <div style={{ flex: 1, minWidth: 150, position: "relative" }}>
      <input
        ref={inputRef}
        type="text"
        autoComplete="off"
        value={aberto ? busca : (escolhido?.nome || "")}
        placeholder={escolhido ? escolhido.nome : "Digite pra procurar…"}
        onFocus={() => { setBusca(""); setSel(-1); setAberto(true); }}
        onChange={(e) => { setBusca(e.target.value); setSel(-1); setAberto(true); }}
        onKeyDown={aoTeclar}
        onBlur={() => { fecharRef.current = setTimeout(fechar, 120); }}
        style={{
          width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6,
          fontSize: 12, fontFamily: "inherit", background: "#FFFFFF", color: "#22231F",
          border: `1px solid ${borda}`,
        }}
      />
      {aberto && caixa && createPortal(
        <div
          onMouseDown={(e) => e.preventDefault()}
          style={{
            position: "fixed", left: caixa.left, width: caixa.width,
            ...(caixa.top != null ? { top: caixa.top } : { bottom: caixa.bottom }),
            maxHeight: caixa.maxAltura, overflowY: "auto", zIndex: 60,
            background: "#FFFFFF", border: "1px solid #DDD5BF", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(34,35,31,.15)",
          }}
        >
          {podeLimpar && (
            <div onClick={() => escolher(null)} style={{ ...optStyle, color: "#8A8778" }}>— tirar o vínculo —</div>
          )}
          {achados.length === 0 && (
            <div style={{ ...optStyle, color: "#8A8778", cursor: "default" }}>Nenhum insumo com esse nome.</div>
          )}
          {podeCriar && (
            <div
              onClick={() => { onCriar(busca.trim()); fechar(); }}
              style={{ ...optStyle, color: "#0F6E56", fontWeight: 700, borderTop: "1px solid #F0EBDD" }}
            >
              + Criar “{busca.trim()}”
            </div>
          )}
          {mostrados.map((i, idx) => (
            <div
              key={i.id}
              onClick={() => escolher(i)}
              onMouseEnter={() => setSel(idx)}
              style={{
                ...optStyle,
                display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline",
                background: idx === sel ? "#F6F1E7" : "#FFFFFF",
                fontWeight: i.id === valor ? 700 : 400,
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.nome}</span>
              <span style={{ fontSize: 10, color: "#8A8778", flexShrink: 0 }}>{i.unidade}</span>
            </div>
          ))}
          {achados.length > mostrados.length && (
            <div style={{ padding: "6px 10px", fontSize: 10, color: "#8A8778", borderTop: "1px solid #F0EBDD", background: "#FCFAF3" }}>
              mostrando {mostrados.length} de {achados.length} — continue digitando pra afinar
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
// Abre o arquivo da nota numa aba nova.
//
// A aba é aberta ANTES do await, ainda dentro do clique. O Safari (e o
// Chrome) bloqueiam window.open que acontece depois de uma espera: pra
// eles, quem abriu foi o código, não a pessoa. Como o link assinado do
// Supabase leva um instante pra sair, abrimos a aba vazia na hora e só
// depois mandamos ela pro endereço.
async function abrirPreview(caminho) {
  const aba = window.open("", "_blank");
  const { data, error } = await supabase.storage.from("notas-fiscais").createSignedUrl(caminho, 3600);
  if (error || !data?.signedUrl) {
    if (aba) aba.close();
    alert("Não consegui abrir o arquivo: " + (error?.message || ""));
    return;
  }
  if (aba) { aba.location.href = data.signedUrl; return; }
  // bloqueador de pop-up derrubou a aba — vai na mesma janela
  window.location.href = data.signedUrl;
}
const STATUS_LABEL = {
  processando: "Lendo com IA",
  aguardando_confirmacao: "Aguardando conferência",
  confirmado: "Confirmada",
  erro: "Erro na leitura",
  email_pdf: "Só PDF (e-mail)",
  ignorado: "Ignorada",
};
const STATUS_ESTILO = {
  processando: { background: "#FAC77555", color: "#854F0B" },
  aguardando_confirmacao: { background: "#F0999522", color: "#A32D2D" },
  confirmado: { background: "#2F8F5B22", color: "#0F6E56" },
  erro: { background: "#F0999522", color: "#A32D2D" },
  email_pdf: { background: "#E7EEF9", color: "#1F4E8C" },
  ignorado: { background: "#F0EBDD", color: "#8A8778" },
};
// "2026-12-26" → "26/12". Sem passar por new Date(): data pura vira meia-
// noite UTC, que no Brasil ainda é o dia anterior.
function diaMes(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}` : "";
}
// Etiquetas da nota que chegou por e-mail (migração 258).
const tagEmail = { fontSize: 10, fontWeight: 700, borderRadius: 6, padding: "2px 6px", whiteSpace: "nowrap" };
function EtiquetasEmail({ d }) {
  if (d.origem !== "email") return null;
  const parcelas = Array.isArray(d.parcelas) ? d.parcelas : [];
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
      <span style={{ ...tagEmail, background: "#E7EEF9", color: "#1F4E8C" }}>e-mail</span>
      {d.chave_acesso
        ? <span style={{ ...tagEmail, background: "#EEF6E4", color: "#27500A" }}>XML{d.numero_nota ? ` · NF ${d.numero_nota}` : ""}</span>
        : <span style={{ ...tagEmail, background: "#F0EBDD", color: "#55534A" }}>só PDF, sem XML</span>}
      {parcelas.length > 0 && (
        <span style={{ ...tagEmail, background: "#FBF3D9", color: "#7A6A1E" }}>
          boleto {parcelas.map((p) => diaMes(p.vencimento)).join(" e ")}
        </span>
      )}
      {d.possivel_duplicada_de && (
        <span style={{ ...tagEmail, background: "#FBE3DE", color: "#8E2420" }}>talvez já lançada pela foto</span>
      )}
    </div>
  );
}
// Quem é administrador. A tela usa isso só pra decidir o que mostrar —
// quem barra de verdade é a função reverter_conferencia_nota() no banco,
// que recusa qualquer chamada de não-admin. Esconder botão não é controle
// de acesso.
function useIsAdmin() {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data?.user) return;
      const { data: perfil } = await supabase.from("perfis").select("is_admin").eq("id", data.user.id).maybeSingle();
      setIsAdmin(perfil?.is_admin || false);
    });
  }, []);
  return isAdmin;
}
export default function NotasFiscais() {
  const [tela, setTela] = useState("lista"); // lista | conferencia
  const [documentos, setDocumentos] = useState([]);
  // O mutirao: notas ja confirmadas cuja competencia ninguem carimbou.
  // Enquanto elas existirem, o mes delas no DRE esta apoiado numa data
  // que a IA leu do papel e ninguem conferiu.
  const [aConfirmar, setAConfirmar] = useState([]);
  const [marcados, setMarcados] = useState(() => new Set());
  const [mesLote, setMesLote] = useState("");
  const [salvandoLote, setSalvandoLote] = useState(false);
  const [abrirLote, setAbrirLote] = useState(false);
  const [resultadoLote, setResultadoLote] = useState("");
  // O segundo balde: conta lançada direto, sem nota fiscal atras — aluguel,
  // energia, internet. Medido em 01/09/2026: 28 lançamentos, R$ 17.050,48,
  // 42% de tudo que estava sem mes decidido. O painel das notas nunca ia
  // alcançar essas, porque ele procura por DOCUMENTO e elas nao tem um.
  const [contasSemNota, setContasSemNota] = useState([]);
  const [marcadasContas, setMarcadasContas] = useState(() => new Set());
  const [mesContas, setMesContas] = useState("");
  const [balde, setBalde] = useState("notas");
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [documentoAtual, setDocumentoAtual] = useState(null);
  const [busca, setBusca] = useState("");
  // Diário do e-mail do financeiro (migração 258). null = migração não rodou.
  const [emails, setEmails] = useState(null);
  const [boletos, setBoletos] = useState([]);   // boletos do e-mail (migração 274)
  // Mensalidades (migração 278): internet, ACIRV… o boleto já é a cobrança.
  const [mensalPendentes, setMensalPendentes] = useState([]);
  const [mensalLancadas, setMensalLancadas] = useState([]);
  const [verEmails, setVerEmails] = useState(false);
  const [mexendoEmail, setMexendoEmail] = useState(null);   // id da nota "só PDF" sendo lida/ignorada
  const [revertendo, setRevertendo] = useState(null); // id da nota sendo revertida
  const [notaConfirmada, setNotaConfirmada] = useState(null); // nota já com entrada, aberta pra ver/editar
  const isAdmin = useIsAdmin();
  const inputRef = useRef(null);
  // Onde a lista estava quando você abriu uma nota: ao voltar, a tela
  // volta para o mesmo lugar, e não para o topo.
  const rolagem = useRef(0);
  const abrirConferencia = (d) => {
    rolagem.current = window.scrollY || 0;
    setDocumentoAtual(d);
    setTela("conferencia");
    window.scrollTo(0, 0);
  };
  const voltarAoLugar = () => {
    const y = rolagem.current;
    // espera a lista desenhar (e a triagem, que pode demorar um pouco)
    [0, 150, 500, 1200].forEach((ms) => setTimeout(() => {
      if (Math.abs((window.scrollY || 0) - y) > 40) window.scrollTo(0, y);
    }, ms));
  };

  // "Carregando…" só na primeira vez. Depois recarrega por baixo, sem
  // trocar a lista: trocar fazia a tela encolher e pular para o topo a
  // cada correção.
  const jaCarregou = useRef(false);
  const carregar = useCallback(async () => {
    if (!jaCarregou.current) setCarregando(true);
    {
      // Sem a migracao 108 a funcao nao existe. Nao e erro pra mostrar:
      // o painel simplesmente nao aparece.
      const { data: fila, error: erroFila } = await supabase.rpc("documentos_sem_competencia", { p_dias: 60 });
      if (erroFila) {
        setAConfirmar([]);
      } else {
        const lista = fila || [];
        setAConfirmar(lista);
        // O mes ja vem escolhido: o mais sugerido da fila.
        const contagem = {};
        lista.forEach((l) => {
          const m = String(l.sugestao || "").slice(0, 7);
          if (m) contagem[m] = (contagem[m] || 0) + 1;
        });
        const maisComum = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0];
        const mes = maisComum ? maisComum[0] : "";
        setMesLote(mes);
        // E a selecao segue o mes, nao a lista inteira.
        //
        // Com seis notas todas de agosto, marcar tudo era seguro. Com 66,
        // vindas de dias diferentes, marcar tudo e escolher um mes joga as
        // de julho dentro de agosto — e ai o mutirao piora o que veio
        // consertar. Marcado por padrao e so quem o proprio banco sugeriu
        // pra aquele mes; o resto voce marca a mao se quiser.
        setMarcados(new Set(
          lista.filter((l) => String(l.sugestao || "").slice(0, 7) === mes)
               .map((l) => l.documento_id)
        ));
      }
    }
    {
      const { data: cSem, error: erroC } = await supabase.rpc("contas_sem_competencia", { p_dias: 180 });
      if (erroC) {
        setContasSemNota([]);
      } else {
        const lista = cSem || [];
        setContasSemNota(lista);
        const contagem = {};
        lista.forEach((l) => {
          const m = String(l.sugestao || "").slice(0, 7);
          if (m) contagem[m] = (contagem[m] || 0) + 1;
        });
        const maisComum = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0];
        const mes = maisComum ? maisComum[0] : "";
        setMesContas(mes);
        setMarcadasContas(new Set(
          lista.filter((l) => String(l.sugestao || "").slice(0, 7) === mes)
               .map((l) => l.conta_id)
        ));
      }
    }
    // Regra de 30/11/2026: Notas mostra só o que espera conferência (ou
    // ainda está sendo lido, ou deu erro). Confirmou, vai pra aba
    // "Histórico de pedidos" do Supply Chain.
    const { data, error } = await supabase.from("documentos_compra").select("*")
      .not("status", "in", "(confirmado,ignorado)")
      .order("criado_em", { ascending: false }).limit(60);
    if (error) setErro(error.message);
    // Boleto não é nota: fica numa lista própria e vai pra Contas a pagar.
    setDocumentos((data || []).filter((d) => d.status !== "email_boleto"));
    {
      // Remetentes marcados como mensalidade: o boleto vai direto pra Contas a pagar.
      const { data: dRem } = await supabase.from("email_remetentes").select("email").eq("destino", "mensalidade");
      const mensais = new Set((dRem || []).map((r) => String(r.email || "").toLowerCase()));
      const doEmail = (d) => {
        const m = String(d.email_de || "").match(/<([^>]+)>/);
        return (m ? m[1] : String(d.email_de || "").replace(/"/g, "")).trim().toLowerCase();
      };
      const todos = (data || []).filter((d) => d.status === "email_boleto");
      const ehMensal = (d) => mensais.has(doEmail(d)) && !d.lancado_como;
      setMensalPendentes(todos.filter(ehMensal));
      setBoletos(todos.filter((d) => !ehMensal(d)));
      const desde = new Date(Date.now() - 45 * 86400000).toISOString();
      const { data: dL } = await supabase.from("documentos_compra")
        .select("id, fornecedor, email_de, email_assunto, valor_total, parcelas, criado_em, anexos, arquivo_path")
        .eq("lancado_como", "mensalidade").eq("status", "confirmado").gte("criado_em", desde)
        .order("criado_em", { ascending: false }).limit(12);
      const lanc = dL || [];
      if (lanc.length) {
        const ids = lanc.map((d) => d.id);
        const [{ data: dC }, { data: dJ }] = await Promise.all([
          supabase.from("contas_pagar").select("documento_compra_id, valor_total, data_vencimento, status").in("documento_compra_id", ids),
          supabase.from("documentos_compra").select("vinculado_a").in("vinculado_a", ids),
        ]);
        lanc.forEach((d) => {
          d.conta = (dC || []).find((c) => c.documento_compra_id === d.id) || null;
          d.juntados = (dJ || []).filter((j) => j.vinculado_a === d.id).length;
        });
      }
      setMensalLancadas(lanc);
    }
    {
      const { data: dEm, error: eEm } = await supabase.from("emails_notas")
        .select("email_id, recebido_em, de, assunto, anexos, resultado")
        .order("recebido_em", { ascending: false }).limit(25);
      setEmails(eEm ? null : (dEm || []));
    }
    setCarregando(false);
    jaCarregou.current = true;
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const confirmarContas = async () => {
    if (marcadasContas.size === 0 || !mesContas) return;
    setSalvandoLote(true);
    setResultadoLote("");
    const { data, error } = await supabase.rpc("competencia_de_contas_em_lote", {
      p_contas: Array.from(marcadasContas),
      p_competencia: `${mesContas}-01`,
    });
    setSalvandoLote(false);
    if (error) {
      setResultadoLote(
        /does not exist|schema cache/i.test(error.message || "")
          ? "Falta rodar a migração 109 no banco."
          : error.message
      );
      return;
    }
    setResultadoLote(`${data} conta${data === 1 ? "" : "s"} carimbada${data === 1 ? "" : "s"} em ${rotuloMes(mesContas)}.`);
    await carregar();
  };

  const confirmarLote = async () => {
    if (marcados.size === 0 || !mesLote) return;
    setSalvandoLote(true);
    setResultadoLote("");
    const { data, error } = await supabase.rpc("competencia_em_lote", {
      p_documentos: Array.from(marcados),
      p_competencia: `${mesLote}-01`,
    });
    setSalvandoLote(false);
    if (error) {
      setResultadoLote(
        /does not exist|schema cache/i.test(error.message || "")
          ? "Falta rodar a migração 108 no banco."
          : error.message
      );
      return;
    }
    setResultadoLote(`${data} lançamento${data === 1 ? "" : "s"} carimbado${data === 1 ? "" : "s"} em ${rotuloMes(mesLote)}.`);
    await carregar();
  };
  // Reverte uma nota já confirmada. Tudo acontece dentro de uma função do
  // banco, numa transação só — ou desfaz estoque, conta a pagar e status
  // juntos, ou não desfaz nada. Desfazer pela metade seria pior que não
  // desfazer.
  const reverterConferencia = async (d) => {
    const nome = d.fornecedor || "fornecedor não identificado";
    if (!window.confirm(
      `Reverter a conferência da nota de "${nome}"?\n\n` +
      "Isso apaga a entrada no estoque e a conta gerada no Plano de Contas, " +
      "e devolve a nota para conferência com os itens preservados.\n\n" +
      "O custo médio dos insumos NÃO volta ao valor anterior."
    )) return;
    setRevertendo(d.id);
    setErro("");
    const { data, error } = await supabase.rpc("reverter_conferencia_nota", { p_documento: d.id });
    setRevertendo(null);
    if (error) { setErro(error.message); return; }
    if (data) window.alert(data);
    carregar();
  };
  const excluirDocumento = async (d) => {
    if (!window.confirm(`Excluir a nota de "${d.fornecedor || "fornecedor não identificado"}"? Isso apaga o documento e os itens lidos — não dá pra desfazer.`)) return;
    const { error } = await supabase.from("documentos_compra").delete().eq("id", d.id);
    if (error) { setErro(error.message); return; }
    await supabase.storage.from("notas-fiscais").remove([d.arquivo_path]);
    carregar();
  };
  // ------------------------------------------------------------------
  // Encolher a foto antes de mandar
  //
  // Descoberto em 01/09/2026 pelos logs da Edge Function:
  //
  //   booted 16:38:06  ->  shutdown 16:39:21    75 s
  //   booted 16:25:40  ->  shutdown 16:26:56    76 s
  //   booted 16:13:32  ->  shutdown 16:14:47    75 s
  //
  // Sempre uns 75 segundos e morre. Nao e erro de codigo — e estouro de
  // tempo. O processo e morto antes de escrever log e antes de devolver
  // resposta, e e por isso que a tela mostrava um "toLowerCase" sem
  // sentido: nao havia resposta pra ler.
  //
  // O que estoura o tempo e o TAMANHO. Foto de celular sai com 3 a 6 MB;
  // a IA gasta a maior parte do tempo so recebendo e decodificando isso.
  //
  // 2000px na maior borda e o meio termo: texto de nota continua legivel
  // (abaixo de ~1500px a IA comeca a errar numero), e o arquivo cai pra
  // uns 400 KB. Nao e so questao de velocidade — imagem menor e nitida le
  // MELHOR que imagem enorme, porque o modelo nao precisa reduzir por
  // conta propria.
  //
  // PDF passa direto: ja e texto, nao adianta redimensionar.
  // ------------------------------------------------------------------
  const encolherImagem = (file) => new Promise((resolve) => {
    if (!file.type || !file.type.startsWith("image/")) { resolve(file); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const MAX = 2000;
        const escala = Math.min(1, MAX / Math.max(img.width, img.height));
        // Ja e pequena: mexer so pioraria (reencodar JPEG perde nitidez).
        if (escala === 1 && file.size < 1200000) { URL.revokeObjectURL(url); resolve(file); return; }
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * escala);
        canvas.height = Math.round(img.height * escala);
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          // Se por algum motivo ficou maior, manda o original.
          if (!blob || blob.size >= file.size) { resolve(file); return; }
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.85);
      } catch {
        URL.revokeObjectURL(url);
        resolve(file);
      }
    };
    // Foto que o navegador nao consegue abrir (HEIC em alguns casos) segue
    // como esta: melhor tentar e falhar la do que barrar aqui.
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });

  // Pergunta o status da leitura ate ela terminar. Recarrega a lista a
  // cada volta, entao o "Lendo com IA" vira o resultado sozinho na tela.
  //
  // Desistir de PERGUNTAR nao e' desistir da LEITURA: ela continua no
  // servidor e o resultado aparece no proximo Atualizar. Por isso a
  // mensagem do fim nao fala em erro.
  const acompanharLeitura = async (documentoId) => {
    const ESPERA_MS = 2500;
    const TENTATIVAS = 72; // ~3 minutos
    for (let i = 0; i < TENTATIVAS; i++) {
      await new Promise((r) => setTimeout(r, ESPERA_MS));
      const { data: d, error } = await supabase
        .from("documentos_compra")
        .select("id, status, erro_mensagem")
        .eq("id", documentoId)
        .maybeSingle();
      if (error) continue;           // rede tropecou; tenta de novo
      if (!d) return;                // documento sumiu (apagado por alguem)
      if (d.status === "erro") {
        carregar();
        throw new Error(d.erro_mensagem || "A leitura falhou.");
      }
      if (d.status !== "processando") {
        carregar();
        return;
      }
      if (i % 4 === 3) carregar();   // de vez em quando, atualiza a lista
    }
    carregar();
    throw new Error(
      "A leitura está demorando mais que o normal. Ela continua rodando no servidor — " +
      "toque em Atualizar daqui a pouco para ver o resultado."
    );
  };

  const enviarArquivo = async (fileOriginal) => {
    if (!fileOriginal) return;
    setEnviando(true);
    setErro("");
    try {
      const file = await encolherImagem(fileOriginal);
      const { data: userData } = await supabase.auth.getUser();
      const caminho = `${userData?.user?.id || "anon"}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_")}`;
      const { error: erroUpload } = await supabase.storage.from("notas-fiscais").upload(caminho, file);
      if (erroUpload) throw erroUpload;
      const { data: doc, error: erroInsert } = await supabase.from("documentos_compra")
        .insert({ arquivo_path: caminho, status: "processando", criado_por: userData?.user?.id })
        .select().single();
      if (erroInsert) throw erroInsert;
      carregar(); // já mostra "Lendo com IA" na lista
      const { data: resultado, error: erroFuncao } = await supabase.functions.invoke("processar-documento-compra", {
        body: { documento_id: doc.id },
      });
      if (erroFuncao) {
        const msg = await extrairErroFuncao(erroFuncao);
        throw new Error(
          /toLowerCase|undefined|Failed to fetch|Load failed/i.test(msg || "")
            ? "Não consegui falar com o servidor de leitura. A nota está salva na lista — " +
              "abra daqui a pouco, ou lance pelo Compra manual."
            : msg
        );
      }
      if (resultado?.error) throw new Error(resultado.error);

      // A funcao agora responde na hora e continua lendo por tras. Quem
      // espera e' esta tela, perguntando o status ao banco.
      //
      // Isso e' melhor que esperar a resposta HTTP por um motivo pratico:
      // o status fica no BANCO. Se voce bloquear o celular, fechar a aba
      // ou o 4G cair no meio, a leitura termina do mesmo jeito e o
      // resultado esta la quando voltar. A resposta HTTP se perderia.
      await acompanharLeitura(doc.id);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setEnviando(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };
  // Nota que chegou só em PDF pelo e-mail: ler com IA (a mesma leitura da
  // foto) ou ignorar (propaganda, boleto avulso, catálogo).
  const lerPdfDoEmail = async (d) => {
    setMexendoEmail(d.id); setErro("");
    try {
      const { error: eUp } = await supabase.from("documentos_compra")
        .update({ status: "processando", erro_mensagem: null }).eq("id", d.id);
      if (eUp) throw eUp;
      carregar();
      const { data: resultado, error: erroFuncao } = await supabase.functions.invoke("processar-documento-compra", {
        body: { documento_id: d.id },
      });
      if (erroFuncao) throw new Error(await extrairErroFuncao(erroFuncao));
      if (resultado?.error) throw new Error(resultado.error);
      await acompanharLeitura(d.id);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setMexendoEmail(null);
    }
  };
  const ignorarDoEmail = async (d) => {
    setMexendoEmail(d.id);
    const { error } = await supabase.from("documentos_compra").update({ status: "ignorado" }).eq("id", d.id);
    setMexendoEmail(null);
    if (error) setErro(error.message); else carregar();
  };
  if (tela === "regras") {
    return <RegrasProduto onVoltar={() => setTela("lista")} />;
  }
  if (tela === "historico") {
    return (
      <HistoricoNotas
        onVoltar={() => { setTela("lista"); carregar(); }}
        onAbrir={(d) => {
          // Mesma regra da lista: nota conferida abre travada, nota em
          // aberto abre pra conferir. Sem isso o histórico viraria um
          // atalho pra editar por cima do que já virou estoque.
          if (d.status === "confirmado") { setTela("lista"); setNotaConfirmada(d); }
          else if (d.status === "aguardando_confirmacao") { rolagem.current = 0; setDocumentoAtual(d); setTela("conferencia"); }
        }}
      />
    );
  }
  if (tela === "manual") {
    return (
      <CompraManual
        onVoltar={() => { setTela("lista"); carregar(); }}
        onCriada={(doc) => { setDocumentoAtual(doc); setTela("conferencia"); }}
      />
    );
  }
  if (tela === "conferencia" && documentoAtual) {
    return (
      <Conferencia
        documento={documentoAtual}
        onVoltar={() => { setTela("lista"); setDocumentoAtual(null); carregar(); voltarAoLugar(); }}
      />
    );
  }
  return (
    <div>
      {/*
        SEM `capture` de propósito. O atributo capture="environment" mandava
        o celular abrir a câmera traseira direto, sem perguntar nada — no
        iPhone e no iPad isso tornava impossível escolher um arquivo já
        salvo. Sem ele, o iOS abre o menu nativo com "Biblioteca de Fotos",
        "Tirar Foto" e "Escolher Arquivo", e o Android faz o equivalente.
        Ou seja: dá pra fotografar a nota na hora OU subir um PDF/imagem
        que já está no aparelho ou no iCloud/Drive.
      */}
      <input ref={inputRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }}
        onChange={(e) => enviarArquivo(e.target.files?.[0])} />
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <button onClick={() => inputRef.current?.click()} disabled={enviando}
          style={{ ...btnPrimary, flex: 1, minWidth: 230 }}>
          {enviando ? <Loader2 size={16} /> : <Upload size={17} />}
          {enviando ? "Enviando…" : "Enviar nota fiscal ou recibo"}
        </button>
        <button onClick={() => setTela("manual")}
          style={{ ...btnSecondary, display: "flex", alignItems: "center", gap: 7, padding: "12px 18px", fontSize: 14, fontWeight: 700 }}>
          <Plus size={16} /> Compra manual
        </button>
      </div>
      {erro && <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div style={{ fontSize: 13 }}>{erro}</div></div>}
      {emails !== null && (() => {
        const ultima = emails[0];
        const hoje = new Date().toDateString();
        const deHoje = emails.filter((e) => new Date(e.recebido_em).toDateString() === hoje);
        // O script roda de 15 em 15 min, mas só chama o painel quando chega
        // e-mail com anexo. Silêncio de um dia inteiro é normal; de 3, não.
        const parado = !ultima || (Date.now() - new Date(ultima.recebido_em).getTime()) > 3 * 86400000;
        return (
          <div style={{ ...cardStyle, marginBottom: 14, padding: "11px 14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 800, color: "#22231F" }}>E-mail do financeiro</span>
                  <span style={{ ...pill, fontSize: 10.5, background: parado ? "#FBF3D9" : "#EEF6E4", color: parado ? "#7A6A1E" : "#27500A" }}>
                    {ultima ? (parado ? "sem notícias há dias" : "● ligado") : "esperando o primeiro e-mail"}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: "#8A8778", marginTop: 2 }}>
                  financeiromrkong@gmail.com
                  {ultima ? ` · último anexo recebido ${fmtDataHora(ultima.recebido_em)}` : " · instale o script do Gmail para começar"}
                  {deHoje.length > 0 ? ` · ${deHoje.length} hoje` : ""}
                </div>
              </div>
              {emails.length > 0 && (
                <button onClick={() => setVerEmails((v) => !v)} style={{ ...linkBtn, fontSize: 12 }}>
                  {verEmails ? "esconder" : "ver o que chegou"}
                </button>
              )}
            </div>
            {verEmails && (
              <div style={{ marginTop: 8, borderTop: "1px solid #F0EBDD" }}>
                {emails.map((e) => (
                  <div key={e.email_id} style={{ padding: "7px 0", borderBottom: "1px solid #F5F1E6", fontSize: 11.5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontWeight: 700, color: "#22231F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {String(e.de || "").replace(/<.*>/, "").replace(/"/g, "").trim() || "remetente?"}
                        <span style={{ fontWeight: 400, color: "#8A8778" }}> · {e.assunto}</span>
                      </span>
                      <span style={{ color: "#8A8778", whiteSpace: "nowrap" }}>{fmtDataHora(e.recebido_em)}</span>
                    </div>
                    <div style={{ color: /^erro/.test(e.resultado) ? "#A32D2D" : "#55534A", marginTop: 1 }}>{e.resultado}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      {notaConfirmada && (
        <NotaJaConferida
          documento={notaConfirmada}
          isAdmin={isAdmin}
          onFechar={() => setNotaConfirmada(null)}
          aoDesfazer={async () => {
            const d = notaConfirmada;
            const { data, error } = await supabase.rpc("reverter_conferencia_nota", { p_documento: d.id });
            if (error) { setNotaConfirmada(null); setErro(error.message); return; }
            if (data) window.alert(data);
            setNotaConfirmada(null);
            setDocumentoAtual({ ...d, status: "aguardando_confirmacao" });
            setTela("conferencia");
          }}
        />
      )}
      {documentos.length > 0 && (
        <div style={{ position: "relative", marginBottom: 14 }}>
          <Search size={15} color="#8A8778" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por fornecedor…"
            style={{ width: "100%", boxSizing: "border-box", padding: "9px 10px 9px 34px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 13, background: "#FFFFFF" }} />
        </div>
      )}
      {/* --------------------------------------------------------------
          Mutirao da competencia

          O caso que gerou isto: em 01/09/2026 entraram ~20 notas de
          agosto. Seis tinham a data lida errada pela IA — uma em
          28/09/2026, que ainda nao aconteceu. Como o DRE decide o mes
          pela data lida, essas compras de agosto foram parar em
          julho/2024, outubro/2024, novembro/2025 e setembro/2026. Tres
          delas tao longe que nem apareciam na janela do DRE: sumiram do
          resultado, sem erro em tela nenhuma.

          Confirmar uma por uma e onde a pessoa desiste na setima e deixa
          as outras treze como estavam. Por isso o lote.
          -------------------------------------------------------------- */}
      {(aConfirmar.length > 0 || contasSemNota.length > 0) && (
        <div style={{ border: "1px solid #E8D48A", background: "#FDF6EC", borderRadius: 12,
                      marginBottom: 14, overflow: "hidden" }}>
          <div style={{ padding: "11px 14px", display: "flex", gap: 10, alignItems: "center",
                        flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 210, fontSize: 12.5, lineHeight: 1.6, color: "#7A6A1E" }}>
              <b>
                {aConfirmar.length + contasSemNota.length} lançamentos sem o mês confirmado
                {" · "}
                {brl(aConfirmar.reduce((t, l) => t + (Number(l.valor) || 0), 0)
                   + contasSemNota.reduce((t, l) => t + (Number(l.valor) || 0), 0))}
              </b>{" "}
              Enquanto ninguém decide, o DRE escolhe o mês pela data que a IA leu da nota
              ou pela data de vencimento — e nenhuma das duas é a mesma coisa que competência.
            </div>
            <button onClick={() => setAbrirLote((v) => !v)} style={{ ...linkBtn, fontSize: 12 }}>
              {abrirLote ? "esconder" : "revisar"}
            </button>
          </div>

          {abrirLote && (
            <>
              {/* Dois baldes, porque sao dois problemas diferentes com a
                  mesma consequencia. Nota tem data lida por IA (que erra);
                  conta sem nota tem vencimento (que nunca foi competencia).
                  Juntar os dois numa lista so faria a sugestao de um
                  parecer que vale pro outro. */}
              <div style={{ display: "flex", gap: 6, padding: "10px 14px", background: "#FFFFFF",
                            borderTop: "1px solid #EFE2C0", flexWrap: "wrap" }}>
                {[
                  { chave: "notas",  rotulo: `Com nota (${aConfirmar.length})`,
                    valor: aConfirmar.reduce((t, l) => t + (Number(l.valor) || 0), 0) },
                  { chave: "contas", rotulo: `Sem nota (${contasSemNota.length})`,
                    valor: contasSemNota.reduce((t, l) => t + (Number(l.valor) || 0), 0) },
                ].map((b) => (
                  <button key={b.chave} onClick={() => { setBalde(b.chave); setResultadoLote(""); }}
                    style={{ padding: "7px 13px", borderRadius: 999, fontSize: 11.5, fontWeight: 700,
                             fontFamily: "inherit", cursor: "pointer",
                             border: balde === b.chave ? "none" : "1px solid #E8E2D2",
                             background: balde === b.chave ? "#22231F" : "#FFFFFF",
                             color: balde === b.chave ? "#F3EFE3" : "#6B685C" }}>
                    {b.rotulo} · {brl(b.valor)}
                  </button>
                ))}
              </div>

              {balde === "contas" ? (
                <>
                  <div style={{ padding: "10px 14px", background: "#FFFFFF", borderTop: "1px solid #EFE2C0",
                                borderBottom: "1px solid #EFE2C0", display: "flex", gap: 9,
                                alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      onClick={() => setMarcadasContas(marcadasContas.size > 0
                        ? new Set()
                        : new Set(contasSemNota.filter((l) => String(l.sugestao || "").slice(0, 7) === mesContas)
                                                .map((l) => l.conta_id)))}
                      style={{ ...linkBtn, fontSize: 11.5 }}>
                      {marcadasContas.size > 0 ? "desmarcar" : `marcar as de ${rotuloMes(mesContas)}`}
                    </button>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>
                      {marcadasContas.size} selecionada{marcadasContas.size === 1 ? "" : "s"} ·{" "}
                      {brl(contasSemNota.filter((l) => marcadasContas.has(l.conta_id))
                                        .reduce((t, l) => t + (Number(l.valor) || 0), 0))}
                    </span>
                    <span style={{ flex: 1 }} />
                    <span style={{ fontSize: 11.5, color: "#6B685C" }}>competência</span>
                    <select value={mesContas}
                      onChange={(e) => {
                        const m = e.target.value;
                        setMesContas(m);
                        setMarcadasContas(new Set(
                          contasSemNota.filter((l) => String(l.sugestao || "").slice(0, 7) === m)
                                       .map((l) => l.conta_id)));
                      }}
                      style={{ padding: "6px 8px", borderRadius: 7, border: "1px solid #E8E2D2",
                               fontSize: 12.5, fontWeight: 700, fontFamily: "inherit",
                               background: "#FFFFFF", color: "#22231F" }}>
                      {mesesEscolhiveis(mesContas).map((m) => (
                        <option key={m} value={m}>{rotuloMes(m)}</option>
                      ))}
                    </select>
                    <button onClick={confirmarContas}
                      disabled={salvandoLote || marcadasContas.size === 0 || !mesContas}
                      style={{ background: salvandoLote || marcadasContas.size === 0 ? "#E8E2D2" : "#22231F",
                               color: salvandoLote || marcadasContas.size === 0 ? "#A9A395" : "#F3EFE3",
                               border: "none", borderRadius: 8, padding: "8px 13px", fontSize: 12,
                               fontWeight: 700, fontFamily: "inherit",
                               cursor: marcadasContas.size === 0 ? "default" : "pointer" }}>
                      {salvandoLote ? "gravando…" : `Confirmar ${marcadasContas.size}`}
                    </button>
                  </div>

                  {resultadoLote && (
                    <div style={{ padding: "9px 14px", fontSize: 12, background: "#FFFFFF",
                                  borderBottom: "1px solid #EFE2C0",
                                  color: /migração|Falta/.test(resultadoLote) ? "#A32D2D" : "#0F6E56" }}>
                      {resultadoLote}
                    </div>
                  )}

                  {contasSemNota.map((l, idx) => {
                    const on = marcadasContas.has(l.conta_id);
                    const bate = String(l.sugestao || "").slice(0, 7) === mesContas;
                    return (
                      <div key={l.conta_id}
                           onClick={() => setMarcadasContas((prev) => {
                             const novo = new Set(prev);
                             if (novo.has(l.conta_id)) novo.delete(l.conta_id);
                             else novo.add(l.conta_id);
                             return novo;
                           })}
                           style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 14px",
                                    background: "#FFFFFF",
                                    borderTop: idx > 0 ? "1px solid #F0EBDD" : "none", cursor: "pointer" }}>
                        <span style={{ width: 17, height: 17, borderRadius: 4, flex: "none",
                                       border: on ? "1.5px solid #22231F" : "1.5px solid #C4BCA8",
                                       background: on ? "#22231F" : "#FFFFFF", color: "#F3EFE3",
                                       fontSize: 11, lineHeight: "15px", textAlign: "center" }}>
                          {on ? "✓" : ""}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700, overflow: "hidden",
                                        textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {l.descricao}
                            {l.fornecedor && l.fornecedor !== "—" && (
                              <span style={{ fontWeight: 400, color: "#8A8778" }}> · {l.fornecedor}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 2 }}>
                            {l.data_vencimento ? `vence ${fmtData(l.data_vencimento)}` : "sem vencimento"}
                            {l.data_compra ? ` · compra ${fmtData(l.data_compra)}` : ""}
                          </div>
                          {/* A BASE da sugestao, escrita. Uma conta de consumo
                              vai pro mes ANTERIOR ao vencimento, e isso e
                              surpreendente o bastante pra precisar dizer por
                              que — senao parece erro. */}
                          <div style={{ fontSize: 10, color: "#8A8778", marginTop: 1 }}>
                            sugerido: <b style={{ color: bate ? "#0F6E56" : "#A32D2D" }}>
                              {rotuloMes(String(l.sugestao || "").slice(0, 7))}
                            </b>
                            {" — "}{l.base_sugestao}
                          </div>
                        </div>
                        <span style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap",
                                       fontVariantNumeric: "tabular-nums" }}>{brl(Number(l.valor) || 0)}</span>
                      </div>
                    );
                  })}

                  <div style={{ padding: "9px 14px", fontSize: 10.5, color: "#7A6A1E", lineHeight: 1.6,
                                borderTop: "1px solid #EFE2C0" }}>
                    Energia, água, gás e internet vão pro <b>mês anterior ao vencimento</b>: o consumo
                    de agosto vence em setembro. Contadas pelo vencimento, agosto fica barato e setembro
                    caro — todo mês, no mesmo tamanho, o que faz o erro passar despercebido justamente
                    por ser constante.
                  </div>
                </>
              ) : (
              <>
              <div style={{ padding: "10px 14px", background: "#FFFFFF", borderTop: "1px solid #EFE2C0",
                            borderBottom: "1px solid #EFE2C0", display: "flex", gap: 9,
                            alignItems: "center", flexWrap: "wrap" }}>
                <button
                  onClick={() => setMarcados(marcados.size > 0
                    ? new Set()
                    : new Set(aConfirmar.filter((l) => String(l.sugestao || "").slice(0, 7) === mesLote)
                                        .map((l) => l.documento_id)))}
                  style={{ ...linkBtn, fontSize: 11.5 }}>
                  {marcados.size > 0 ? "desmarcar" : `marcar as de ${rotuloMes(mesLote)}`}
                </button>
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  {marcados.size} selecionada{marcados.size === 1 ? "" : "s"} ·{" "}
                  {brl(aConfirmar.filter((l) => marcados.has(l.documento_id))
                                 .reduce((t, l) => t + (Number(l.valor) || 0), 0))}
                </span>
                <span style={{ flex: 1 }} />
                <span style={{ fontSize: 11.5, color: "#6B685C" }}>competência</span>
                <select value={mesLote}
                  onChange={(e) => {
                    const m = e.target.value;
                    setMesLote(m);
                    // Trocar o mes troca a selecao junto. Sem isto, escolher
                    // "julho" com as de agosto marcadas carimbaria agosto
                    // como julho — exatamente o erro que a tela existe pra
                    // impedir.
                    setMarcados(new Set(
                      aConfirmar.filter((l) => String(l.sugestao || "").slice(0, 7) === m)
                                .map((l) => l.documento_id)
                    ));
                  }}
                  style={{ padding: "6px 8px", borderRadius: 7, border: "1px solid #E8E2D2",
                           fontSize: 12.5, fontWeight: 700, fontFamily: "inherit",
                           background: "#FFFFFF", color: "#22231F" }}>
                  {mesesEscolhiveis(mesLote).map((m) => (
                    <option key={m} value={m}>{rotuloMes(m)}</option>
                  ))}
                </select>
                <button onClick={confirmarLote} disabled={salvandoLote || marcados.size === 0 || !mesLote}
                  style={{ background: salvandoLote || marcados.size === 0 ? "#E8E2D2" : "#22231F",
                           color: salvandoLote || marcados.size === 0 ? "#A9A395" : "#F3EFE3",
                           border: "none", borderRadius: 8, padding: "8px 13px", fontSize: 12,
                           fontWeight: 700, fontFamily: "inherit",
                           cursor: marcados.size === 0 ? "default" : "pointer" }}>
                  {salvandoLote ? "gravando…" : `Confirmar ${marcados.size}`}
                </button>
              </div>

              {resultadoLote && (
                <div style={{ padding: "9px 14px", fontSize: 12, background: "#FFFFFF",
                              borderBottom: "1px solid #EFE2C0",
                              color: /migração|Falta/.test(resultadoLote) ? "#A32D2D" : "#0F6E56" }}>
                  {resultadoLote}
                </div>
              )}

              {aConfirmar.map((l, idx) => {
                const on = marcados.has(l.documento_id);
                const cor = l.suspeita === "futuro" ? "#A32D2D"
                          : l.suspeita ? "#7A6A1E" : "#8A8778";
                return (
                  <div key={l.documento_id}
                       onClick={() => setMarcados((prev) => {
                         const novo = new Set(prev);
                         if (novo.has(l.documento_id)) novo.delete(l.documento_id);
                         else novo.add(l.documento_id);
                         return novo;
                       })}
                       style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 14px",
                                background: l.suspeita ? "#FDF7F5" : "#FFFFFF",
                                borderTop: idx > 0 ? "1px solid #F0EBDD" : "none", cursor: "pointer" }}>
                    <span style={{ width: 17, height: 17, borderRadius: 4, flex: "none",
                                   border: on ? "1.5px solid #22231F" : "1.5px solid #C4BCA8",
                                   background: on ? "#22231F" : "#FFFFFF", color: "#F3EFE3",
                                   fontSize: 11, lineHeight: "15px", textAlign: "center" }}>
                      {on ? "✓" : ""}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, overflow: "hidden",
                                    textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.fornecedor}</div>
                      <div style={{ fontSize: 10.5, color: cor, marginTop: 2 }}>
                        {l.data_documento ? `nota de ${fmtData(l.data_documento)}` : "sem data na nota"}
                        {" · "}entrada {fmtData(l.entrada_em)}
                        {l.suspeita === "futuro" && " · data no futuro"}
                        {l.suspeita === "muito antiga" && " · muito antiga, confira"}
                      </div>
                      {/* O mes sugerido em cada linha. Sem isso, numa lista
                          de 66 nao da pra ver que tem julho no meio de
                          agosto — e a pessoa carimba tudo junto sem saber. */}
                      <div style={{ fontSize: 10, color: "#8A8778", marginTop: 1 }}>
                        sugerido: <b style={{
                          color: String(l.sugestao || "").slice(0, 7) === mesLote ? "#0F6E56" : "#A32D2D"
                        }}>{rotuloMes(String(l.sugestao || "").slice(0, 7))}</b>
                      </div>
                    </div>
                    <span style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap",
                                   fontVariantNumeric: "tabular-nums" }}>{brl(Number(l.valor) || 0)}</span>
                  </div>
                );
              })}

              <div style={{ padding: "9px 14px", fontSize: 10.5, color: "#7A6A1E", lineHeight: 1.6,
                            borderTop: "1px solid #EFE2C0" }}>
                {(() => {
                  const meses = {};
                  aConfirmar.forEach((l) => {
                    const m = String(l.sugestao || "").slice(0, 7);
                    if (m) meses[m] = (meses[m] || 0) + 1;
                  });
                  const lista = Object.entries(meses).sort();
                  return lista.length > 1 ? (
                    <div style={{ marginBottom: 6, color: "#7A2222" }}>
                      <b>Esta fila tem notas de {lista.length} meses diferentes:</b>{" "}
                      {lista.map(([m, n]) => `${rotuloMes(m)} (${n})`).join(" · ")}. Marcadas estão só
                      as de {rotuloMes(mesLote)} — troque o mês no seletor pra fazer as outras depois.
                    </div>
                  ) : null;
                })()}
                O mês já vem escolhido a partir das notas da mesma remessa cuja data passou no teste —
                não é chute. Se nenhuma passar, ele cai pro mês da entrada, e aí a decisão é sua.
              </div>
              </>
              )}
            </>
          )}
        </div>
      )}

      {!carregando && (mensalPendentes.length > 0 || mensalLancadas.length > 0) && (
        <MensalidadesEmail pendentes={mensalPendentes} lancadas={mensalLancadas} onMudou={() => carregar()} />
      )}
      {!carregando && boletos.length > 0 && (
        <BoletosEmail boletos={boletos} onMudou={() => carregar()} onExcluir={excluirDocumento}
          onCompraManual={() => setTela("manual")} />
      )}

      {/* Triagem (05/12/2026): separa as pendentes em prontas, falta pouco
          e olhe antes, e confirma as prontas daqui mesmo. */}
      {!carregando && (
        <TriagemNotas documentos={documentos}
          onAbrir={abrirConferencia}
          onMudou={() => carregar()} onExcluir={excluirDocumento} />
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ ...sectionLabel, marginBottom: 0 }}>Esperando conferência</div>
        <div style={{ display: "flex", gap: 12 }}>
          <button onClick={() => setTela("historico")} style={{ ...linkBtn, fontSize: 12 }}>Histórico</button>
          <button onClick={() => setTela("regras")} style={{ ...linkBtn, fontSize: 12 }}>Regras de produto</button>
        </div>
      </div>
      {carregando ? (
        <div style={{ fontSize: 13, color: "#8A8778" }}>Carregando…</div>
      ) : (
        <div className="list-grid">
          {documentos.filter((d) => (d.fornecedor || "Fornecedor não identificado").toLowerCase().includes(busca.toLowerCase())).map((d) => (
            <div key={d.id} style={itemRow}>
              {d.arquivo_path ? (
                <button onClick={() => abrirPreview(d.arquivo_path)} style={iconBtnWrap}
                  aria-label="Abrir documento em outra aba" title="Abrir em outra aba">
                  <div style={iconBox}><FileText size={16} color="#8A8778" /></div>
                </button>
              ) : (
                // Compra manual não tem arquivo pra abrir — o selo diz que
                // esses números foram digitados, não lidos pela IA.
                <div style={{ ...iconBox, flexDirection: "column", gap: 1 }} title="Compra digitada à mão, sem nota">
                  <Plus size={13} color="#3A6684" />
                  <span style={{ fontSize: 7, fontWeight: 800, color: "#3A6684", letterSpacing: 0.2 }}>MANUAL</span>
                </div>
              )}
              <button
                onClick={() => {
                  if (d.status === "aguardando_confirmacao") abrirConferencia(d);
                  // Nota que já teve entrada abre no mesmo lugar, só que
                  // travada: primeiro se vê o que foi lançado, e o botão
                  // vermelho desfaz a entrada e devolve ela pra edição.
                  else if (d.status === "confirmado") setNotaConfirmada(d);
                }}
                style={{ display: "flex", alignItems: "center", minWidth: 0, flex: 1, background: "none", border: "none", padding: 0, cursor: (d.status === "aguardando_confirmacao" || d.status === "confirmado") ? "pointer" : "default", textAlign: "left" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#22231F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {d.fornecedor || "Fornecedor não identificado"}
                  </div>
                  {/* Duas datas, e elas são MESMO diferentes.
                      A da nota é a que a IA leu do papel — e vem errada com
                      alguma frequência: nota de 2026 lida como 2020, 2024.
                      A da entrada é quando o valor entrou no estoque e no
                      caixa, que é a que explica o DRE do mês.
                      Mostrar só uma delas fazia parecer erro de sistema o
                      que era erro de leitura. */}
                  <div style={{ fontSize: 11, color: "#8A8778" }}>
                    <b style={{ color: "#22231F", fontWeight: 700 }}>{brl(d.valor_total)}</b>
                    {d.data_documento ? ` · nota de ${fmtData(d.data_documento)}` : ""}
                  </div>
                  <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 1 }}>
                    {d.confirmado_em
                      ? `entrada em ${fmtDataHora(d.confirmado_em)}`
                      : `${d.origem === "email" ? "chegou por e-mail" : "enviada"} em ${fmtDataHora(d.criado_em)}`}
                  </div>
                  <EtiquetasEmail d={d} />
                </div>
              </button>
              {d.status === "email_pdf" && (
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button onClick={() => ignorarDoEmail(d)} disabled={mexendoEmail === d.id}
                    style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12 }}>Ignorar</button>
                  <button disabled={mexendoEmail === d.id} title="Não é nota: vai pra Boletos e os próximos desse remetente também"
                    onClick={async () => {
                      setMexendoEmail(d.id);
                      const { error: eB } = await supabase.rpc("email_definir_destino", { p_documento: d.id, p_destino: "boleto" });
                      setMexendoEmail(null);
                      if (eB) setErro(/email_definir_destino/.test(eB.message || "") ? "Falta rodar a migração 274 no Supabase." : eB.message);
                      else carregar();
                    }}
                    style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12 }}>É boleto</button>
                  <button onClick={() => lerPdfDoEmail(d)} disabled={mexendoEmail === d.id}
                    style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12, background: "#22231F", color: "#F3EFE3", border: "none" }}>
                    {mexendoEmail === d.id ? "lendo…" : "Ler com IA"}
                  </button>
                </div>
              )}
              {d.arquivo_path && (
                <button onClick={() => abrirPreview(d.arquivo_path)} style={ghostIconBtn}
                  aria-label="Abrir a nota em outra aba" title="Abrir a nota em outra aba">
                  <Eye size={16} />
                </button>
              )}
              {d.status !== "confirmado" && (
                <button onClick={() => excluirDocumento(d)} style={{ ...ghostIconBtn, color: "#C4432B" }} aria-label="Excluir documento">
                  <Trash2 size={16} />
                </button>
              )}
              {d.status === "confirmado" && isAdmin && (
                <button onClick={() => reverterConferencia(d)} disabled={revertendo === d.id}
                  style={{ ...ghostIconBtn, color: "#8A6A0F" }}
                  aria-label="Reverter conferência" title="Reverter conferência (só administrador)">
                  {revertendo === d.id ? <Loader2 size={16} /> : <RotateCcw size={16} />}
                </button>
              )}
              <span style={{ ...pill, ...STATUS_ESTILO[d.status], whiteSpace: "nowrap", flexShrink: 0 }}>{STATUS_LABEL[d.status]}</span>
            </div>
          ))}
          {documentos.length === 0 && <div style={{ fontSize: 13, color: "#8A8778" }}>Nenhuma nota esperando conferência. As confirmadas ficam em Histórico de pedidos.</div>}
          {documentos.length >= 30 && (
            <div style={{ fontSize: 11.5, color: "#8A8778", gridColumn: "1 / -1" }}>
              Mostrando as 30 últimas. Nota de mês passado está em{" "}
              <button onClick={() => setTela("historico")} style={{ ...linkBtn, fontSize: 11.5 }}>Histórico</button>.
            </div>
          )}
        </div>
      )}

    </div>
  );
}
// ---------------------------------------------------------------------------
// HISTÓRICO DE NOTAS
//
// A lista da tela inicial mostra as 30 últimas, de propósito: ela existe
// pra você ver o que chegou hoje e conferir. Procurar "aquela nota da
// WL de agosto, de uns mil e pouco" naquela lista é impossível.
//
// Aqui o filtro vai ao banco, não à tela: período, fornecedor, faixa de
// valor e situação viram condições da consulta. Por isso acha nota de
// qualquer mês, não só das 30 últimas.
//
// Duas datas, e a diferença importa:
//   data da nota  — a que a IA leu do papel, e que às vezes vem errada
//   entrada       — quando o valor entrou no estoque e no caixa
// O DRE do mês se explica pela ENTRADA, por isso ela é o padrão.
// ---------------------------------------------------------------------------
const POR_PAGINA = 100;

function primeiroDiaDoMes(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function ymdLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function somarDias(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return ymdLocal(d);
}

function HistoricoNotas({ onVoltar, onAbrir }) {
  const [base, setBase] = useState("entrada");           // entrada | nota
  const [de, setDe] = useState(primeiroDiaDoMes());
  const [ate, setAte] = useState(ymdLocal(new Date()));
  const [fornecedor, setFornecedor] = useState("");
  const [vMin, setVMin] = useState("");
  const [vMax, setVMax] = useState("");
  const [status, setStatus] = useState("todos");
  const [linhas, setLinhas] = useState([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [somando, setSomando] = useState(false);
  const [somaTotal, setSomaTotal] = useState(0);
  const [erro, setErro] = useState("");

  const colunaData = base === "nota" ? "data_documento" : "criado_em";

  // Os mesmos filtros valem para a lista e para a soma. Ficam numa
  // função só de propósito: quando eram dois trechos parecidos, a soma
  // acabava somando um filtro diferente do que estava na tela.
  const aplicarFiltros = useCallback((q) => {
    if (de) q = q.gte(colunaData, base === "nota" ? de : `${de}T00:00:00`);
    // O "até" inclui o dia inteiro: sem isso, uma nota das 15h do dia
    // escolhido some da busca e a pessoa jura que o sistema perdeu.
    if (ate) q = q.lte(colunaData, base === "nota" ? ate : `${ate}T23:59:59.999`);
    if (fornecedor.trim()) q = q.ilike("fornecedor", `%${fornecedor.trim()}%`);
    if (vMin !== "") q = q.gte("valor_total", Number(String(vMin).replace(",", ".")) || 0);
    if (vMax !== "") q = q.lte("valor_total", Number(String(vMax).replace(",", ".")) || 0);
    if (status !== "todos") q = q.eq("status", status);
    return q;
  }, [colunaData, base, de, ate, fornecedor, vMin, vMax, status]);

  const buscar = useCallback(async (p = 0, acumular = false) => {
    setCarregando(true);
    setErro("");
    const q = aplicarFiltros(
      supabase
        .from("documentos_compra")
        .select("*", { count: "exact" })
        .order(colunaData, { ascending: false, nullsFirst: false })
        .range(p * POR_PAGINA, p * POR_PAGINA + POR_PAGINA - 1)
    );

    const { data, error, count } = await q;
    setCarregando(false);
    if (error) { setErro(error.message); return; }
    setTotal(count || 0);
    setPagina(p);
    setLinhas((atual) => (acumular ? [...atual, ...(data || [])] : (data || [])));

    // O total do período é de TODAS as notas do filtro, não só das que
    // couberam na primeira página. Era isso que fazia 188 notas somarem
    // o valor de 100. Vem numa consulta separada, só com o valor, que é
    // leve mesmo com milhares de linhas.
    if (!acumular) {
      setSomando(true);
      const { data: todos, error: e2 } = await aplicarFiltros(
        supabase.from("documentos_compra").select("valor_total")
      ).limit(10000);
      setSomando(false);
      if (!e2) setSomaTotal((todos || []).reduce((s, d) => s + (Number(d.valor_total) || 0), 0));
    }
  }, [aplicarFiltros, colunaData]);

  useEffect(() => { buscar(0, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const somaNaTela = linhas.reduce((s, d) => s + (Number(d.valor_total) || 0), 0);

  // Quem mais pesou no que está filtrado. Responde "gastei quanto com a
  // WL nesse mês" sem precisar somar na mão.
  const porFornecedor = useMemo(() => {
    const m = new Map();
    linhas.forEach((d) => {
      const nome = d.fornecedor || "Fornecedor não identificado";
      const x = m.get(nome) || { nome, valor: 0, qtd: 0 };
      x.valor += Number(d.valor_total) || 0;
      x.qtd += 1;
      m.set(nome, x);
    });
    return [...m.values()].sort((a, b) => b.valor - a.valor);
  }, [linhas]);

  const preset = (rotulo, novoDe, novoAte) => (
    <button key={rotulo}
      onClick={() => { setDe(novoDe); setAte(novoAte); }}
      style={{ ...btnSecondary, padding: "6px 11px", fontSize: 12,
               ...(de === novoDe && ate === novoAte ? { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" } : {}) }}>
      {rotulo}
    </button>
  );

  const baixarCsv = () => {
    const cabecalho = ["Fornecedor", "Data da nota", "Entrada", "Valor", "Situação"];
    const linhasCsv = linhas.map((d) => [
      (d.fornecedor || "Fornecedor não identificado").replace(/;/g, ","),
      d.data_documento ? fmtData(d.data_documento) : "",
      fmtDataHora(d.confirmado_em || d.criado_em),
      String(Number(d.valor_total) || 0).replace(".", ","),
      STATUS_LABEL[d.status] || d.status,
    ].join(";"));
    // ponto e vírgula + BOM: é assim que o Excel em português abre certo
    const blob = new Blob(["﻿" + [cabecalho.join(";"), ...linhasCsv].join("\n")],
                          { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `notas_${de}_a_${ate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const campo = { width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 8,
                  border: "1px solid #E8E2D2", fontSize: 13, background: "#FFFFFF", color: "#22231F",
                  fontFamily: "inherit" };
  const rotulo = { fontSize: 11, color: "#8A8778", fontWeight: 700, marginBottom: 3, display: "block" };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <button onClick={onVoltar} style={{ ...btnSecondary, display: "flex", alignItems: "center", gap: 6 }}>
          <ChevronLeft size={16} /> Voltar
        </button>
        <div style={{ fontWeight: 800, fontSize: 16, color: "#22231F" }}>Histórico de notas</div>
      </div>

      <div style={{ ...cardStyle, marginBottom: 14 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {preset("Este mês", primeiroDiaDoMes(), ymdLocal(new Date()))}
          {preset("Últimos 30 dias", somarDias(-30), ymdLocal(new Date()))}
          {preset("Últimos 90 dias", somarDias(-90), ymdLocal(new Date()))}
          {preset("Este ano", `${new Date().getFullYear()}-01-01`, ymdLocal(new Date()))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
          <div>
            <label style={rotulo}>De</label>
            <input type="date" value={de} onChange={(e) => setDe(e.target.value)} style={campo} />
          </div>
          <div>
            <label style={rotulo}>Até</label>
            <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} style={campo} />
          </div>
          <div>
            <label style={rotulo}>Contar pela</label>
            <select value={base} onChange={(e) => setBase(e.target.value)} style={campo}>
              <option value="entrada">data da entrada</option>
              <option value="nota">data da nota</option>
            </select>
          </div>
          <div>
            <label style={rotulo}>Fornecedor</label>
            <input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}
              placeholder="parte do nome" style={campo} />
          </div>
          <div>
            <label style={rotulo}>Valor de</label>
            <input value={vMin} onChange={(e) => setVMin(e.target.value)} inputMode="decimal"
              placeholder="R$ mínimo" style={campo} />
          </div>
          <div>
            <label style={rotulo}>Valor até</label>
            <input value={vMax} onChange={(e) => setVMax(e.target.value)} inputMode="decimal"
              placeholder="R$ máximo" style={campo} />
          </div>
          <div>
            <label style={rotulo}>Situação</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={campo}>
              <option value="todos">todas</option>
              <option value="confirmado">Confirmada</option>
              <option value="aguardando_confirmacao">Aguardando conferência</option>
              <option value="processando">Lendo com IA</option>
              <option value="erro">Erro na leitura</option>
            </select>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <button onClick={() => buscar(0, false)} disabled={carregando}
            style={{ ...btnPrimary, flex: 1, minWidth: 150, padding: "10px 16px" }}>
            {carregando ? <Loader2 size={15} /> : <Search size={15} />} Buscar
          </button>
          <button onClick={() => {
              setDe(primeiroDiaDoMes()); setAte(ymdLocal(new Date()));
              setFornecedor(""); setVMin(""); setVMax(""); setStatus("todos"); setBase("entrada");
            }}
            style={{ ...btnSecondary, padding: "10px 16px" }}>
            Limpar
          </button>
          {linhas.length > 0 && (
            <button onClick={baixarCsv} style={{ ...btnSecondary, padding: "10px 16px" }}>
              Baixar CSV
            </button>
          )}
        </div>
      </div>

      {erro && (
        <div style={avisoStyle}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: 13 }}>{erro}</div>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ ...cardStyle, flex: 1, minWidth: 150 }}>
          <div style={{ fontSize: 11, color: "#8A8778", fontWeight: 700 }}>Notas encontradas</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums" }}>{total}</div>
        </div>
        <div style={{ ...cardStyle, flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 11, color: "#8A8778", fontWeight: 700 }}>Total do período</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: "#22231F", fontVariantNumeric: "tabular-nums" }}>
            {somando ? "somando…" : brl(somaTotal)}
          </div>
          {linhas.length < total && (
            <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 2 }}>
              as {linhas.length} na tela somam {brl(somaNaTela)}
            </div>
          )}
        </div>
      </div>

      {porFornecedor.length > 1 && (
        <div style={{ ...cardStyle, marginBottom: 12, padding: 0, overflow: "hidden" }}>
          <div style={{ ...sectionLabel, margin: 0, padding: "10px 14px 2px" }}>Por fornecedor</div>
          <div style={{ fontSize: 10.5, color: "#8A8778", padding: "0 14px 8px" }}>
            {linhas.length < total
              ? `conta as ${linhas.length} notas já carregadas — use "Carregar mais" para fechar o período`
              : "todas as notas do filtro"}
          </div>
          {porFornecedor.slice(0, 8).map((f) => (
            <div key={f.nome} style={{ display: "flex", justifyContent: "space-between", gap: 10,
                                       padding: "7px 14px", borderTop: "1px solid #F0EBDD", fontSize: 12.5 }}>
              <button onClick={() => { setFornecedor(f.nome); }}
                style={{ ...linkBtn, color: "#22231F", fontWeight: 600, overflow: "hidden",
                         textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}
                title="filtrar só esse fornecedor">
                {f.nome} <span style={{ color: "#8A8778", fontWeight: 400 }}>· {f.qtd}</span>
              </button>
              <b style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{brl(f.valor)}</b>
            </div>
          ))}
        </div>
      )}

      {carregando && linhas.length === 0 ? (
        <div style={{ fontSize: 13, color: "#8A8778" }}>Buscando…</div>
      ) : linhas.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: "center", color: "#8A8778", fontSize: 13 }}>
          Nenhuma nota nesse filtro. Experimente alargar o período, ou trocar
          "data da entrada" por "data da nota" — nota antiga lançada agora só
          aparece pela entrada.
        </div>
      ) : (
        <div className="list-grid">
          {linhas.map((d) => (
            <div key={d.id} style={itemRow}>
              <div style={iconBox}><FileText size={16} color="#8A8778" /></div>
              <button onClick={() => onAbrir && onAbrir(d)}
                style={{ display: "flex", alignItems: "center", minWidth: 0, flex: 1, background: "none",
                         border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#22231F", overflow: "hidden",
                                textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {d.fornecedor || "Fornecedor não identificado"}
                  </div>
                  <div style={{ fontSize: 11, color: "#8A8778" }}>
                    <b style={{ color: "#22231F", fontWeight: 700 }}>{brl(d.valor_total)}</b>
                    {d.data_documento ? ` · nota de ${fmtData(d.data_documento)}` : ""}
                  </div>
                  <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 1 }}>
                    {d.confirmado_em ? `entrada em ${fmtDataHora(d.confirmado_em)}`
                                     : `enviada em ${fmtDataHora(d.criado_em)}`}
                  </div>
                </div>
              </button>
              {d.arquivo_path && (
                <button onClick={() => abrirPreview(d.arquivo_path)} style={ghostIconBtn}
                  aria-label="Abrir a nota em outra aba" title="Abrir a nota em outra aba">
                  <Eye size={16} />
                </button>
              )}
              <span style={{ ...pill, ...STATUS_ESTILO[d.status], whiteSpace: "nowrap", flexShrink: 0 }}>
                {STATUS_LABEL[d.status]}
              </span>
            </div>
          ))}
        </div>
      )}

      {linhas.length > 0 && linhas.length < total && (
        <button onClick={() => buscar(pagina + 1, true)} disabled={carregando}
          style={{ ...btnSecondary, width: "100%", marginTop: 12, padding: "11px 16px" }}>
          {carregando ? "Carregando…" : `Carregar mais (faltam ${total - linhas.length})`}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nota que JÁ teve entrada — ver e, se precisar, voltar a editar
//
// Fica no mesmo lugar da conferência de propósito: é ali que a pessoa
// procura quando percebe que digitou um preço errado ontem.
//
// Por que travada, e não editável direto: os números dessa nota já
// viraram entrada de estoque, custo médio de insumo e conta no Plano de
// Contas. Deixar editar por cima faria a tela discordar do estoque sem
// ninguém perceber. Então o caminho é explícito — desfaz a entrada,
// e aí sim edita.
//
// Só administrador desfaz. Quem não é vê a nota e o aviso.
// ---------------------------------------------------------------------------
function NotaJaConferida({ documento, isAdmin, onFechar, aoDesfazer }) {
  const [itens, setItens] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [desfazendo, setDesfazendo] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase
        .from("itens_documento_compra")
        .select("*")
        .eq("documento_id", documento.id)
        .order("criado_em");
      if (vivo) { setItens(data || []); setCarregando(false); }
    })();
    return () => { vivo = false; };
  }, [documento.id]);

  const somaItens = itens.reduce(
    (s2, i) => s2 + (Number(i.quantidade) || 0) * (Number(i.preco_unitario) || 0), 0
  );

  const desfazer = async () => {
    if (!window.confirm(
      `Desfazer a entrada da nota de "${documento.fornecedor || "fornecedor não identificado"}" para editar?\n\n` +
      "Isso apaga a entrada no estoque e a conta gerada no Plano de Contas, " +
      "e devolve a nota para conferência com os itens preservados.\n\n" +
      "O custo médio dos insumos NÃO volta ao valor anterior."
    )) return;
    setDesfazendo(true);
    await aoDesfazer();
    setDesfazendo(false);
  };

  return (
    <div onClick={onFechar} style={overlayStyle}>
      <div onClick={(e) => e.stopPropagation()} style={modalStyle}>
        <div style={modalBarra}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#22231F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {documento.fornecedor || "Fornecedor não identificado"} · nota já conferida
          </span>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            {documento.arquivo_path && (
              <button onClick={() => abrirPreview(documento.arquivo_path)} style={ghostIconBtn}
                aria-label="Abrir a nota em outra aba" title="Abrir a nota em outra aba">
                <ExternalLink size={16} />
              </button>
            )}
            <button onClick={onFechar} style={ghostIconBtn} aria-label="Fechar" title="Fechar">
              <X size={18} />
            </button>
          </div>
        </div>
        <div style={modalCorpo}>
          <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 10 }}>
            {fmtData(documento.data_documento || documento.criado_em)}
            {documento.valor_total ? ` · total lançado ${brl(documento.valor_total)}` : ""}
            {documento.origem === "manual" ? " · compra digitada à mão" : ""}
          </div>
          {carregando ? (
            <div style={{ fontSize: 13, color: "#8A8778" }}>Carregando os itens…</div>
          ) : (
            <div style={{ border: "1px solid #E8E2D2", borderRadius: 10, overflow: "hidden", background: "#FFFFFF" }}>
              {itens.map((i, idx) => (
                <div key={i.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 11px", borderTop: idx > 0 ? "1px solid #F0EBDD" : "none" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, color: "#22231F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {i.nome_lido}
                    </div>
                    <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 1 }}>
                      {i.quantidade} {i.unidade} × {brl(i.preco_unitario)}
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" }}>
                    {brl((Number(i.quantidade) || 0) * (Number(i.preco_unitario) || 0))}
                  </div>
                </div>
              ))}
              {itens.length === 0 && (
                <div style={{ padding: 12, fontSize: 12.5, color: "#8A8778" }}>Esta nota não tem itens gravados.</div>
              )}
              {itens.length > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 11px", borderTop: "1px solid #E8E2D2", background: "#FBFAF6", fontSize: 12.5 }}>
                  <span style={{ color: "#8A8778" }}>Soma dos itens</span>
                  <b>{brl(somaItens)}</b>
                </div>
              )}
            </div>
          )}
          <div style={{ fontSize: 11, color: "#8A8778", marginTop: 10, lineHeight: 1.55 }}>
            Esses números já entraram no estoque e no Plano de Contas — por isso a tela está travada.
            Pra corrigir qualquer coisa, é preciso desfazer a entrada primeiro.
          </div>
          {isAdmin ? (
            <button onClick={desfazer} disabled={desfazendo}
              style={{ width: "100%", marginTop: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
                background: "#C4432B", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "12px 16px",
                fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
              {desfazendo ? <Loader2 size={16} /> : <RotateCcw size={16} />}
              Desfazer a entrada e editar
            </button>
          ) : (
            <div style={{ ...avisoStyle, marginTop: 12 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 12.5 }}>Só administrador desfaz a entrada de uma nota.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
// ---------------------------------------------------------------------------
// Tela de conferência: revisar/editar os itens lidos antes de confirmar
// ---------------------------------------------------------------------------
// Conferir a nota: a mesma página que o robô do Telegram abre
// (public/pedido.html), aberta por dentro do painel (29/12/2026). Quem
// carrega e grava é a ponte de lib/conferenciaNota.js, com o login daqui.
// Até ali, painel e Telegram tinham duas telas diferentes para o mesmo
// trabalho, e a daqui era mais difícil de corrigir.
function Conferencia({ documento, onVoltar }) {
  const voltar = useRef(onVoltar);
  voltar.current = onVoltar;
  const [pronta, setPronta] = useState(false);
  useEffect(() => {
    // o que a página cadastrar tem que aparecer no aviso de parecidos
    const ponte = criarPonte(documento, () => { esquecerInsumos(); voltar.current(); });
    window.ponteConferencia = ponte;
    setPronta(true);
    const rolagem = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = rolagem;
      if (window.ponteConferencia === ponte) delete window.ponteConferencia;
    };
  }, [documento.id]);
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#F3EFE3" }}>
      {pronta && (
        <iframe key={documento.id} src="/pedido.html?painel=1" title="Conferir nota"
          style={{ width: "100%", height: "100%", border: "none", display: "block" }} />
      )}
    </div>,
    document.body,
  );
}
// ---------------------------------------------------------------------------
// Regras de produto: manutenção do que o sistema aprendeu sobre embalagem.
// Existe pra você poder consertar uma regra que aprendeu errado sem ter que
// esperar a próxima nota daquele produto chegar.
// ---------------------------------------------------------------------------
function RegrasProduto({ onVoltar }) {
  const [regras, setRegras] = useState([]);
  const [insumos, setInsumos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState({ pacotes: "1", porPacote: "1", unidade: "un", precoPor: "pacote" });

  const carregar = useCallback(async () => {
    setCarregando(true);
    const [{ data: regrasData, error }, { data: insumosData }] = await Promise.all([
      supabase.from("produto_regras").select("*").order("atualizada_em", { ascending: false }),
      supabase.from("insumos").select("id, nome, unidade").order("nome"),
    ]);
    if (error) setErro(error.message);
    setRegras(regrasData || []);
    setInsumos(insumosData || []);
    setCarregando(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const abrirEdicao = (r) => {
    setEditando(r.id);
    setForm({
      pacotes: String(r.pacotes ?? 1),
      porPacote: String(r.unidades_por_pacote ?? 1),
      unidade: r.unidade || "un",
      precoPor: r.preco_por || "pacote",
    });
  };

  const salvar = async (r) => {
    const pacotes = parseFloat(form.pacotes) || 1;
    const porPacote = parseFloat(form.porPacote) || 1;
    // Recalcula os fatores mantendo a proporção original entre o que a IA
    // leu e o que ficou certo — se a embalagem muda, o fator muda junto.
    const fatorQuantidade = Number(r.unidades_por_pacote) > 0 && Number(r.pacotes) > 0
      ? Number(r.fator_quantidade) * ((pacotes * porPacote) / (Number(r.pacotes) * Number(r.unidades_por_pacote)))
      : Number(r.fator_quantidade);
    const fatorPreco = form.precoPor === "pacote" ? 1 / porPacote : 1;
    const { error } = await supabase.from("produto_regras").update({
      pacotes, unidades_por_pacote: porPacote, unidade: form.unidade, preco_por: form.precoPor,
      fator_quantidade: fatorQuantidade, fator_preco: fatorPreco,
      atualizada_em: new Date().toISOString(),
    }).eq("id", r.id);
    if (error) { setErro(error.message); return; }
    setEditando(null);
    carregar();
  };

  const excluir = async (r) => {
    if (!window.confirm(`Esquecer a regra de "${r.nome_lido}"? As notas já confirmadas não mudam — só para de aplicar daqui pra frente.`)) return;
    const { error } = await supabase.from("produto_regras").delete().eq("id", r.id);
    if (error) { setErro(error.message); return; }
    carregar();
  };

  return (
    <div>
      <button onClick={onVoltar} style={{ ...linkBtn, display: "flex", alignItems: "center", gap: 4, marginBottom: 14 }}>
        <ChevronLeft size={14} /> Voltar
      </button>
      <div style={sectionLabel}>Regras aprendidas</div>
      <div style={{ fontSize: 12, color: "#8A8778", marginBottom: 12, lineHeight: 1.5 }}>
        Cada regra guarda como um produto vem embalado. Quando esse mesmo produto aparecer numa nota nova, a quantidade e o preço já chegam convertidos.
      </div>
      {erro && <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div style={{ fontSize: 13 }}>{erro}</div></div>}
      {carregando ? (
        <div style={{ fontSize: 13, color: "#8A8778" }}>Carregando…</div>
      ) : regras.length === 0 ? (
        <div style={{ ...cardStyle, fontSize: 13, color: "#8A8778" }}>
          Nenhuma regra ainda. Elas nascem na conferência de uma nota, quando você define como um produto vem embalado e marca pra lembrar.
        </div>
      ) : (
        <div style={{ border: "1px solid #E8E2D2", borderRadius: 12, overflow: "hidden", background: "#FFFFFF" }}>
          {regras.map((r, idx) => {
            const ins = insumos.find((i) => i.id === r.insumo_id);
            return (
              <div key={r.id} style={{ borderTop: idx > 0 ? "1px solid #F0EBDD" : "none", padding: "10px 12px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "#22231F", overflow: "hidden", textOverflow: "ellipsis" }}>{r.nome_lido}</div>
                    <div style={{ fontSize: 11, color: "#8A8778", marginTop: 2 }}>
                      → {ins ? ins.nome : "sem insumo vinculado"} · {r.pacotes} × {r.unidades_por_pacote} {r.unidade} · preço por {r.preco_por}
                    </div>
                  </div>
                  <span style={{ ...pill, background: r.vezes_usada > 0 ? "#2F8F5B22" : "#FAC77555", color: r.vezes_usada > 0 ? "#0F6E56" : "#854F0B", whiteSpace: "nowrap", flexShrink: 0 }}>
                    {r.vezes_usada > 0 ? `${r.vezes_usada} ${r.vezes_usada === 1 ? "nota" : "notas"}` : "nunca usada"}
                  </span>
                  <button onClick={() => abrirEdicao(r)} style={ghostIconBtn} aria-label="Editar regra"><Pencil size={14} /></button>
                  <button onClick={() => excluir(r)} style={{ ...ghostIconBtn, color: "#C4432B" }} aria-label="Esquecer regra"><Trash2 size={14} /></button>
                </div>
                {editando === r.id && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10, paddingTop: 10, borderTop: "1px dashed #E8E2D2" }}>
                    <div style={{ flex: 1, minWidth: 78 }}>
                      <label style={{ fontSize: 10, color: "#8A8778", display: "block", marginBottom: 3 }}>Pacotes</label>
                      <input type="number" value={form.pacotes} onChange={(e) => setForm((f) => ({ ...f, pacotes: e.target.value }))}
                        style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: "1px solid #E8E2D2", fontSize: 12 }} />
                    </div>
                    <div style={{ flex: 1, minWidth: 78 }}>
                      <label style={{ fontSize: 10, color: "#8A8778", display: "block", marginBottom: 3 }}>Cada um com</label>
                      <input type="number" value={form.porPacote} onChange={(e) => setForm((f) => ({ ...f, porPacote: e.target.value }))}
                        style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: "1px solid #37A0E5", fontSize: 12 }} />
                    </div>
                    <div style={{ width: 68 }}>
                      <label style={{ fontSize: 10, color: "#8A8778", display: "block", marginBottom: 3 }}>Unidade</label>
                      <select value={form.unidade} onChange={(e) => setForm((f) => ({ ...f, unidade: e.target.value }))}
                        style={{ width: "100%", boxSizing: "border-box", padding: "6px 4px", borderRadius: 6, border: "1px solid #E8E2D2", fontSize: 12, background: "#FFFFFF" }}>
                        {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                    <div style={{ minWidth: 130 }}>
                      <label style={{ fontSize: 10, color: "#8A8778", display: "block", marginBottom: 3 }}>Preço da nota é por</label>
                      <select value={form.precoPor} onChange={(e) => setForm((f) => ({ ...f, precoPor: e.target.value }))}
                        style={{ width: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: "1px solid #E8E2D2", fontSize: 12, background: "#FFFFFF" }}>
                        <option value="pacote">pacote</option>
                        <option value="unidade">unidade</option>
                      </select>
                    </div>
                    <button onClick={() => salvar(r)} style={{ ...btnSecondary, fontSize: 12, padding: "7px 12px" }}>Salvar</button>
                    <button onClick={() => setEditando(null)} style={{ ...linkBtn, fontSize: 12 }}>Cancelar</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}


// ---------------------------------------------------------------------------
// Compra manual — o que não tem nota pra fotografar
//
// Feira, açougue, compra de última hora. Dinheiro que sai e antes não entrava
// em lugar nenhum, porque o único caminho era fotografar uma nota inexistente.
//
// Grava exatamente a mesma estrutura da nota — um documento_compra com seus
// itens, em 'aguardando_confirmacao' — e joga a pessoa na MESMA tela de
// conferência. Daí em diante estoque, custo médio e Contas a pagar seguem o
// caminho que já funciona.
//
// A pessoa digita QUANTO COMPROU e QUANTO PAGOU naquele item; o preço por
// quilo o sistema calcula. Na feira ninguém sabe o preço do quilo de cabeça —
// sabe o que pesou e o que pagou. Pedir o unitário obrigaria a dividir na
// hora, e é aí que entra número errado.
// ---------------------------------------------------------------------------
function CompraManual({ onVoltar, onCriada }) {
  const [fornecedor, setFornecedor] = useState("");
  const [dataCompra, setDataCompra] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [linhas, setLinhas] = useState([]);
  const [insumos, setInsumos] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [escolhido, setEscolhido] = useState(null);
  const [qtd, setQtd] = useState("");
  const [valor, setValor] = useState("");
  const [criando, setCriando] = useState(null); // nome digitado que virou cadastro
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    (async () => {
      const [rIns, rForn] = await Promise.all([
        supabase.from("insumos").select("id, nome, unidade, custo_medio_atual").order("nome"),
        supabase.from("fornecedores").select("id, nome").order("nome"),
      ]);
      setInsumos(rIns.data || []);
      setFornecedores(rForn.data || []);
    })();
  }, []);

  const total = linhas.reduce((s, l) => s + (Number(l.valor) || 0), 0);

  const adicionar = () => {
    if (!escolhido) return;
    const q = parseFloat(String(qtd).replace(",", ".")) || 0;
    const v = parseFloat(String(valor).replace(",", ".")) || 0;
    if (q <= 0) { setErro("Informe a quantidade comprada."); return; }
    setErro("");
    setLinhas((prev) => [...prev, {
      insumo_id: escolhido.id, nome: escolhido.nome, unidade: escolhido.unidade,
      quantidade: q, valor: v,
    }]);
    setEscolhido(null); setQtd(""); setValor("");
  };

  const salvar = async () => {
    if (linhas.length === 0) { setErro("Adicione pelo menos um item."); return; }
    setSalvando(true);
    setErro("");
    const { data: userData } = await supabase.auth.getUser();

    // Fornecedor: usa o que já existe (sem diferenciar acento/caixa) ou cria.
    let fornecedorId = null;
    const nome = fornecedor.trim();
    if (nome) {
      const achado = fornecedores.find((f) => norm(f.nome) === norm(nome));
      if (achado) fornecedorId = achado.id;
      else {
        const { data: novo } = await supabase.from("fornecedores").insert({ nome }).select().single();
        fornecedorId = novo?.id || null;
      }
    }

    const { data: doc, error } = await supabase.from("documentos_compra").insert({
      status: "aguardando_confirmacao",
      origem: "manual",
      fornecedor: nome || null,
      fornecedor_id: fornecedorId,
      data_documento: dataCompra,
      valor_total: round2(total),
      criado_por: userData?.user?.id,
    }).select().single();

    if (error) {
      setSalvando(false);
      setErro(/arquivo_path|null value|origem/i.test(error.message)
        ? "Falta rodar a migração 084 no banco — é ela que permite compra sem arquivo."
        : error.message);
      return;
    }

    const { error: errItens } = await supabase.from("itens_documento_compra").insert(
      linhas.map((l) => ({
        documento_id: doc.id,
        nome_lido: l.nome,
        quantidade: l.quantidade,
        unidade: l.unidade,
        preco_unitario: l.quantidade > 0 ? round4(l.valor / l.quantidade) : 0,
        insumo_id: l.insumo_id,
      }))
    );
    setSalvando(false);
    if (errItens) {
      // O documento já existe; deixar a pessoa achando que nada aconteceu
      // seria pior — ela lançaria tudo de novo em cima.
      setErro("A compra foi criada, mas os itens não gravaram: " + errItens.message);
      return;
    }
    onCriada(doc);
  };

  return (
    <div>
      <button onClick={onVoltar} style={{ ...linkBtn, display: "flex", alignItems: "center", gap: 4, marginBottom: 14 }}>
        <ChevronLeft size={14} /> Voltar
      </button>

      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ ...sectionLabel, marginBottom: 10 }}>Compra manual</div>
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
          <div>
            <label style={rotuloCM}>Onde comprou</label>
            <input list="fornecedores-manual" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}
              placeholder="Feira do Produtor" style={campoCM} />
            <datalist id="fornecedores-manual">
              {fornecedores.map((f) => <option key={f.id} value={f.nome} />)}
            </datalist>
          </div>
          <div>
            <label style={rotuloCM}>Data</label>
            <input type="date" value={dataCompra} onChange={(e) => setDataCompra(e.target.value)} style={campoCM} />
          </div>
        </div>
        <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 6, lineHeight: 1.5 }}>
          Fornecedor novo é criado na hora. Se já existir, ele aparece enquanto você digita.
        </div>
      </div>

      {erro && <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div style={{ fontSize: 13 }}>{erro}</div></div>}

      <div style={{ border: "1px solid #E8E2D2", borderRadius: 12, background: "#FFFFFF", overflow: "hidden", marginBottom: 12 }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...thCM, textAlign: "left" }}>Insumo</th>
                <th style={thCM}>Quantidade</th>
                <th style={thCM}>Valor pago</th>
                <th style={thCM}>Sai a</th>
                <th style={thCM}></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, idx) => {
                const unit = l.quantidade > 0 ? l.valor / l.quantidade : 0;
                return (
                  <tr key={`${l.insumo_id}-${idx}`}>
                    <td style={{ ...tdCM, textAlign: "left", whiteSpace: "normal", minWidth: 130 }}>{l.nome}</td>
                    <td style={tdCM}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <input value={l.quantidade}
                          onChange={(e) => setLinhas((p) => p.map((x, i) => i === idx ? { ...x, quantidade: parseFloat(String(e.target.value).replace(",", ".")) || 0 } : x))}
                          style={campoNumCM} />
                        <span style={unCM}>{l.unidade}</span>
                      </span>
                    </td>
                    <td style={tdCM}>
                      <input value={l.valor}
                        onChange={(e) => setLinhas((p) => p.map((x, i) => i === idx ? { ...x, valor: parseFloat(String(e.target.value).replace(",", ".")) || 0 } : x))}
                        style={campoNumCM} />
                    </td>
                    <td style={{ ...tdCM, color: "#8A8778", fontSize: 11.5 }}>{brl(unit)} /{l.unidade}</td>
                    <td style={tdCM}>
                      <button onClick={() => setLinhas((p) => p.filter((_, i) => i !== idx))}
                        style={{ ...ghostIconBtn, color: "#C4432B" }} aria-label="Tirar item"><Trash2 size={14} /></button>
                    </td>
                  </tr>
                );
              })}
              {linhas.length === 0 && (
                <tr><td colSpan={5} style={{ ...tdCM, textAlign: "center", color: "#8A8778" }}>Nenhum item ainda.</td></tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} style={{ ...tfCM, textAlign: "left", fontSize: 10, letterSpacing: 0.3, textTransform: "uppercase", color: "#8A8778" }}>Total da compra</td>
                <td style={tfCM}>{brl(total)}</td>
                <td colSpan={2} style={tfCM}></td>
              </tr>
            </tfoot>
          </table>
        </div>

        {criando === null ? (
          <div style={{ padding: "11px 12px", background: "#FCFAF3", borderTop: "1px dashed #DDD5BF" }}>
            {/* O `valor` faltava aqui, e era esse o bug.
                Sem ele, o BuscaInsumo procurava o escolhido por um id
                `undefined`, nao achava nada, e o campo aparecia VAZIO
                depois de voce escolher. O item estava selecionado — o
                botao acendia — mas a tela dizia o contrario. Campo que
                mostra o oposto do que aconteceu e pior que campo que
                nao funciona: voce escolhe de novo, e de novo. */}
            <div style={{ display: "flex", gap: 7, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 220px", minWidth: 180 }}>
                <label style={rotuloCM}>Insumo</label>
                <BuscaInsumo insumos={insumos} valor={escolhido?.id || null}
                  onEscolher={(i) => setEscolhido(i)} onCriar={(texto) => setCriando(texto)} />
              </div>
              <div style={{ flex: "0 0 auto" }}>
                <label style={rotuloCM}>Quantidade</label>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <input value={qtd} onChange={(e) => setQtd(e.target.value)}
                    inputMode="decimal" placeholder="0" style={campoNumCM} />
                  <span style={unCM}>{escolhido ? escolhido.unidade : "—"}</span>
                </span>
              </div>
              <div style={{ flex: "0 0 auto" }}>
                <label style={rotuloCM}>Valor pago</label>
                <input value={valor} onChange={(e) => setValor(e.target.value)}
                  inputMode="decimal" placeholder="R$" style={{ ...campoNumCM, width: 92 }} />
              </div>
              <button onClick={adicionar} disabled={!escolhido}
                style={{ ...btnSecondary, background: escolhido ? "#22231F" : "#F6F1E7", color: escolhido ? "#F3EFE3" : "#B3AC96", borderColor: escolhido ? "#22231F" : "#E8E2D2", display: "flex", alignItems: "center", gap: 5, flex: "0 0 auto" }}>
                <Plus size={14} /> Adicionar
              </button>
            </div>
            {escolhido && (
              <div style={{ fontSize: 11, color: "#8A8778", marginTop: 7 }}>
                <strong>{escolhido.nome}</strong> · comprado em <strong>{escolhido.unidade}</strong>
                {" — "}digite a quantidade e o valor, e clique em Adicionar.
              </div>
            )}
          </div>
        ) : (
          <CadastroRapidoInsumo
            nomeInicial={criando}
            onCancelar={() => setCriando(null)}
            onCriado={(novo) => {
              setInsumos((prev) => [...prev, novo].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
              setEscolhido(novo);
              setCriando(null);
            }}
          />
        )}
      </div>

      <button onClick={salvar} disabled={salvando || linhas.length === 0}
        style={{ ...btnPrimary, width: "100%" }}>
        {salvando ? <Loader2 size={16} /> : <Check size={16} />}
        {salvando ? "Criando…" : "Continuar para a conferência"}
      </button>
      <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 6, textAlign: "center", lineHeight: 1.5 }}>
        A compra vai pra lista como <strong>manual</strong>, aguardando conferência — o mesmo lugar das notas.
        É lá que você escolhe a forma de pagamento e confirma.
      </div>
    </div>
  );
}


// Cadastro rápido dentro da compra manual: aqui o preço vem da PRÓPRIA
// compra, então não se pergunta custo — só nome e como se compra.
function CadastroRapidoInsumo({ nomeInicial, onCriado, onCancelar }) {
  const [nome, setNome] = useState(nomeInicial);
  const [unidade, setUnidade] = useState("kg");
  const [tipo, setTipo] = useState("");
  const [outroProduto, setOutroProduto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const lista = useParecidos(nome);

  const salvar = async () => {
    if (!nome.trim()) { setErro("Dê um nome ao insumo."); return; }
    if (lista.length && !outroProduto) { setErro("Confira os produtos parecidos acima antes de cadastrar outro."); return; }
    if (!tipo) { setErro("Escolha o tipo do insumo."); return; }
    setSalvando(true);
    setErro("");
    const { data, error } = await supabase.from("insumos")
      .insert({ nome: nome.trim(), unidade, custo_medio_atual: 0, tipo })
      .select().single();
    if (!error) esquecerInsumos();
    setSalvando(false);
    if (error) {
      setErro(/duplicate key|23505/i.test(error.message)
        ? "Já existe um insumo com esse nome — procure por ele na busca."
        : error.message);
      return;
    }
    onCriado(data);
  };

  return (
    <div style={{ padding: 12, background: "#FCFAF3", borderTop: "1px dashed #DDD5BF" }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 9 }}>Cadastrar insumo</div>
      <input value={nome} onChange={(e) => { setNome(e.target.value); setOutroProduto(false); }} placeholder="Nome do insumo"
        style={{ ...campoCM, marginBottom: 9 }} />
      <AvisoParecidos lista={lista} confirmado={outroProduto} onConfirmar={() => setOutroProduto(true)}
        onUsar={(i) => onCriado({ id: i.id, nome: i.nome, unidade: i.unidade })} />
      <div style={{ marginBottom: 9 }}><EscolherTipo valor={tipo} onMudar={setTipo} /></div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 9 }}>
        <span style={{ fontSize: 12.5, color: "#8A8778" }}>Como você compra?</span>
        {[["kg", "Por peso (kg)"], ["l", "Por volume (l)"], ["un", "Por unidade"]].map(([v, rot]) => (
          <button key={v} onClick={() => setUnidade(v)}
            style={{ border: "1px solid #E8E2D2", borderRadius: 8, padding: "7px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              background: unidade === v ? "#22231F" : "#FFFFFF", color: unidade === v ? "#F3EFE3" : "#55534A", borderColor: unidade === v ? "#22231F" : "#E8E2D2" }}>
            {rot}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 10.5, color: "#8A8778", marginBottom: 10, lineHeight: 1.5 }}>
        Não precisa informar preço: é esta compra que vai definir o custo dele.
      </div>
      {erro && <div style={{ fontSize: 12, color: "#A32D2D", marginBottom: 8 }}>{erro}</div>}
      <div style={{ display: "flex", gap: 7 }}>
        <button onClick={salvar} disabled={salvando}
          style={{ ...btnSecondary, background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" }}>
          {salvando ? "Salvando…" : "Cadastrar e escolher"}
        </button>
        <button onClick={onCancelar} style={btnSecondary}>Cancelar</button>
      </div>
    </div>
  );
}

const campoCM = { width: "100%", boxSizing: "border-box", padding: "8px 10px", borderRadius: 7, border: "1px solid #E8E2D2", fontSize: 13.5, fontFamily: "inherit", background: "#FFFFFF", color: "#22231F" };
const rotuloCM = { display: "block", fontSize: 10, color: "#8A8778", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 3, fontWeight: 700 };
const campoNumCM = { width: 68, padding: "5px 7px", borderRadius: 6, border: "1px solid #E8E2D2", fontSize: 13, textAlign: "right", fontFamily: "inherit", fontVariantNumeric: "tabular-nums" };
const unCM = { border: "1px solid #E8E2D2", background: "#F6F1E7", color: "#55534A", borderRadius: 6, padding: "5px 8px", fontSize: 11.5, fontWeight: 700, minWidth: 32, textAlign: "center", display: "inline-block" };
const thCM = { background: "#F6F1E7", fontSize: 10, fontWeight: 800, letterSpacing: 0.3, textTransform: "uppercase", color: "#8A8778", padding: "8px 11px", textAlign: "right", borderBottom: "1px solid #E8E2D2", whiteSpace: "nowrap" };
const tdCM = { padding: "9px 11px", textAlign: "right", borderBottom: "1px solid #F0EBDD", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: "#22231F" };
const tfCM = { padding: "9px 11px", textAlign: "right", background: "#F6F1E7", fontWeight: 800, borderTop: "1px solid #E8E2D2", fontVariantNumeric: "tabular-nums" };
const optStyle = { padding: "7px 10px", fontSize: 12.5, color: "#22231F", cursor: "pointer" };
const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const itemRow = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10, padding: "12px 14px" };
const iconBox = { width: 36, height: 44, borderRadius: 6, background: "#F6F1E7", border: "1px solid #E8E2D2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const ghostIconBtn = { border: "none", background: "none", color: "#8A8778", cursor: "pointer", padding: 2, display: "flex" };
const iconBtnWrap = { border: "none", background: "none", padding: 0, cursor: "pointer", flexShrink: 0, display: "flex" };
const overlayStyle = { position: "fixed", inset: 0, background: "rgba(34,35,31,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 };
const modalStyle = { background: "#F3EFE3", border: "1px solid #E8E2D2", borderRadius: 14, width: "min(680px, 94vw)", maxHeight: "90vh", overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 12px 34px rgba(0,0,0,0.28)" };
const modalBarra = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", borderBottom: "1px solid #E8E2D2", background: "#F6F1E7" };
const modalCorpo = { padding: 10, overflow: "auto", background: "#FFFFFF" };
const btnPrimary = { display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "#22231F", color: "#F3EFE3", border: "none", borderRadius: 10, padding: "12px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer" };
const btnSecondary = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const linkBtn = { background: "none", border: "none", color: "#8A6A0F", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0, textAlign: "left" };
const sectionLabel = { fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", marginBottom: 8 };
const pill = { fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999 };
const avisoStyle = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 14 };

// Mensalidades do e-mail (migração 278). O boleto desses remetentes já é a
// cobrança do serviço (internet, ACIRV…). Ao abrir a tela, a IA lê valor e
// vencimento de cada boleto novo e lança em Contas a pagar. A mesma fatura
// que chega em mais de um e-mail vira uma conta só (o banco junta).
function MensalidadesEmail({ pendentes, lancadas, onMudou }) {
  const [rodando, setRodando] = useState(false);
  const [falhas, setFalhas] = useState({});      // id -> { valor, vencimento, erro }
  const [aviso, setAviso] = useState("");
  const [salvando, setSalvando] = useState(null);
  const tentados = useRef(new Set());

  const remetente = (d) => {
    const m = String(d.email_de || "").match(/<([^>]+)>/);
    return (m ? m[1] : String(d.email_de || "").replace(/"/g, "")).trim();
  };
  const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
  const numero = (v) => Number(String(v || "").replace(/\./g, "").replace(",", "."));

  const lancar = async (d, valor, vencimento) => {
    const { data, error } = await supabase.rpc("lancar_mensalidade", { p_boleto: d.id, p_valor: valor, p_vencimento: vencimento });
    if (error) throw new Error(/lancar_mensalidade/.test(error.message || "") ? "Falta rodar a migração 278 no Supabase." : error.message);
    return data;
  };

  useEffect(() => {
    const novos = pendentes.filter((d) => !tentados.current.has(d.id));
    if (!novos.length) return;
    novos.forEach((d) => tentados.current.add(d.id));
    (async () => {
      setRodando(true);
      let lancou = 0, juntou = 0;
      const erros = {};
      for (const d of novos) {
        try {
          let valor = Number(d.valor_total) || 0;
          let venc = Array.isArray(d.parcelas) && d.parcelas[0]?.vencimento ? d.parcelas[0].vencimento : "";
          if (!valor || !venc) {
            const { data, error } = await supabase.functions.invoke("ler-boleto", { body: { documento_id: d.id } });
            if (error || data?.error) throw new Error("a IA não conseguiu ler o boleto");
            valor = Number(data.valor) || 0;
            venc = data.vencimento || "";
          }
          if (!valor || !venc) throw new Error(!valor ? "a IA não achou o valor" : "a IA não achou o vencimento");
          const r = await lancar(d, valor, venc);
          if (r === "juntou") juntou++; else if (r === "lancou") lancou++;
        } catch (e) {
          erros[d.id] = { valor: "", vencimento: "", erro: e.message || String(e) };
        }
      }
      setFalhas((f) => ({ ...f, ...erros }));
      setRodando(false);
      if (lancou || juntou) {
        setAviso(`${lancou} ${lancou === 1 ? "mensalidade lançada" : "mensalidades lançadas"} em Contas a pagar`
          + (juntou ? ` · ${juntou} ${juntou === 1 ? "e-mail repetido juntado" : "e-mails repetidos juntados"} à mesma fatura` : "") + ".");
        onMudou();
      }
    })();
  }, [pendentes]);

  const lancarManual = async (d) => {
    const f = falhas[d.id] || {};
    const valor = numero(f.valor);
    if (!valor || valor <= 0) { setFalhas((x) => ({ ...x, [d.id]: { ...f, erro: "Informe o valor." } })); return; }
    if (!f.vencimento) { setFalhas((x) => ({ ...x, [d.id]: { ...f, erro: "Informe o vencimento." } })); return; }
    setSalvando(d.id);
    try {
      const r = await lancar(d, valor, f.vencimento);
      setAviso(r === "juntou" ? "Era a mesma fatura de outro e-mail: juntei à conta que já existia." : "Mensalidade lançada em Contas a pagar.");
      setFalhas((x) => { const y = { ...x }; delete y[d.id]; return y; });
      onMudou();
    } catch (e) {
      setFalhas((x) => ({ ...x, [d.id]: { ...f, erro: e.message } }));
    }
    setSalvando(null);
  };

  const desfazer = async (d) => {
    if (!window.confirm("Tirar esta conta de Contas a pagar? O boleto volta para a lista de boletos, para você tratar à mão.")) return;
    setSalvando(d.id);
    const { error } = await supabase.rpc("desfazer_mensalidade", { p_documento: d.id });
    setSalvando(null);
    if (error) { setAviso(error.message); return; }
    setAviso("Desfeito: o boleto voltou para a lista de boletos.");
    onMudou();
  };

  const campo = { border: "1px solid #E8E2D2", borderRadius: 8, padding: "6px 8px", fontSize: 13, fontFamily: "inherit", boxSizing: "border-box" };
  const pendentesComFalha = pendentes.filter((d) => falhas[d.id]);
  const lendoAgora = pendentes.filter((d) => !falhas[d.id]);

  return (
    <div style={{ ...cardStyle, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>Mensalidades do e-mail · lançadas sozinhas</div>
        <div style={{ fontSize: 11.5, color: "#8A8778" }}>internet, associação… o boleto já é a cobrança</div>
      </div>
      {aviso && <div style={{ fontSize: 12.5, color: "#0F6E56", marginTop: 6 }}>{aviso}</div>}

      {rodando && lendoAgora.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#8A8778", marginTop: 10 }}>
          <Loader2 size={15} /> A IA está lendo {lendoAgora.length} {lendoAgora.length === 1 ? "boleto" : "boletos"}…
        </div>
      )}

      {pendentesComFalha.map((d) => {
        const f = falhas[d.id];
        return (
          <div key={d.id} style={{ borderTop: "1px solid #F0EBDD", marginTop: 10, paddingTop: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <AlertTriangle size={16} color="#B07A12" />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{d.fornecedor || remetente(d)}</div>
              <div style={{ fontSize: 11.5, color: "#8A6A0F" }}>{f.erro} — olhe o boleto e digite</div>
            </div>
            {(d.arquivo_path || (Array.isArray(d.anexos) && d.anexos.length > 0)) && (
              <button onClick={() => abrirPreview((Array.isArray(d.anexos) && d.anexos.find((a) => a.tipo === "boleto")?.path) || d.arquivo_path)}
                style={ghostIconBtn} aria-label="Ver o boleto" title="Ver o boleto"><Eye size={16} /></button>
            )}
            <input value={f.valor} inputMode="decimal" placeholder="valor" aria-label="Valor"
              onChange={(e) => setFalhas((x) => ({ ...x, [d.id]: { ...f, valor: e.target.value } }))} style={{ ...campo, width: 90 }} />
            <input type="date" value={f.vencimento} aria-label="Vencimento"
              onChange={(e) => setFalhas((x) => ({ ...x, [d.id]: { ...f, vencimento: e.target.value } }))} style={{ ...campo, width: 140 }} />
            <button onClick={() => lancarManual(d)} disabled={salvando === d.id}
              style={{ ...btnSecondary, background: "#22231F", color: "#F3EFE3", border: "none", padding: "6px 10px", fontSize: 12 }}>
              {salvando === d.id ? "Lançando…" : "Lançar"}
            </button>
          </div>
        );
      })}

      {lancadas.map((d) => (
        <div key={d.id} style={{ borderTop: "1px solid #F0EBDD", marginTop: 10, paddingTop: 10, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{d.fornecedor || remetente(d)}</div>
            <div style={{ fontSize: 11.5, color: "#8A8778" }}>
              {brl(d.conta?.valor_total ?? d.valor_total)} · vence {dataBR(d.conta?.data_vencimento || d.parcelas?.[0]?.vencimento)}
              {d.juntados > 0 ? ` · ${d.juntados + 1} e-mails da mesma fatura → 1 conta` : ""}
            </div>
          </div>
          <span style={{ fontSize: 11.5, padding: "3px 9px", borderRadius: 8,
            background: d.conta?.status === "pago" ? "#EAF3DE" : "#E1F5EE", color: d.conta?.status === "pago" ? "#27500A" : "#085041" }}>
            {d.conta?.status === "pago" ? "paga" : "em Contas a pagar"}
          </span>
          {d.conta?.status !== "pago" && (
            <button onClick={() => desfazer(d)} disabled={salvando === d.id}
              style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12 }}>Desfazer</button>
          )}
        </div>
      ))}
    </div>
  );
}


// ---------------------------------------------------------------------------
// Boletos do e-mail (migrações 274 e 275)
//
// Regra: todo boleto vem de uma compra. Boleto não cria conta sozinho —
// isso duplicava a conta que a nota já tinha criado. Aqui:
//   1. a IA lê valor e vencimento;
//   2. o painel mostra as compras do mesmo fornecedor; escolhida uma, o
//      boleto fica anexado a ela e a conta dela ganha o vencimento;
//   3. sem compra: registra a compra de serviço (internet, mensalidade —
//      não mexe no estoque) ou abre a compra manual de insumo.
// ---------------------------------------------------------------------------
function BoletosEmail({ boletos, onMudou, onExcluir, onCompraManual }) {
  const [aberto, setAberto] = useState(null);
  const [form, setForm] = useState({});
  const [lendo, setLendo] = useState(null);
  const [salvando, setSalvando] = useState(null);
  const [erroB, setErroB] = useState("");
  const [aviso, setAviso] = useState("");
  const [candidatas, setCandidatas] = useState(null);   // compras do mesmo fornecedor
  const [escolhida, setEscolhida] = useState(null);
  const [semCompra, setSemCompra] = useState(false);     // "a compra não está aqui"

  const remetenteDe = (d) => {
    const m = String(d.email_de || "").match(/<([^>]+)>/);
    return (m ? m[1] : String(d.email_de || "").replace(/"/g, "")).trim();
  };
  const numero = (v) => Number(String(v || "").replace(/\./g, "").replace(",", "."));
  const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");

  const buscarCompras = async (d, valor) => {
    setCandidatas(null);
    const { data, error } = await supabase.rpc("boleto_compras_candidatas", { p_boleto: d.id, p_valor: valor || null });
    if (error) {
      setErroB(/boleto_compras_candidatas/.test(error.message || "") ? "Falta rodar a migração 275 no Supabase." : error.message);
      setCandidatas([]);
      return;
    }
    const lista = data || [];
    setCandidatas(lista);
    const aberta = lista.find((c) => c.conta_id || c.conta_status == null);
    setEscolhida(lista.length && (lista[0].conta_id) ? lista[0].compra_id : null);
    if (!lista.length) setSemCompra(true);
    return aberta;
  };

  const abrir = async (d) => {
    setErroB(""); setAviso(""); setEscolhida(null); setSemCompra(false); setCandidatas(null);
    if (aberto === d.id) { setAberto(null); return; }
    setAberto(d.id);
    const venc = Array.isArray(d.parcelas) && d.parcelas[0]?.vencimento ? d.parcelas[0].vencimento : "";
    const base = {
      valor: d.valor_total ? String(d.valor_total).replace(".", ",") : "",
      vencimento: venc,
      competencia: (venc || d.data_documento || new Date().toISOString()).slice(0, 7),
      descricao: "",
      fornecedor: d.fornecedor || "",
    };
    setForm(base);
    if (d.valor_total && venc) { buscarCompras(d, d.valor_total); return; }
    setLendo(d.id);
    const { data, error } = await supabase.functions.invoke("ler-boleto", { body: { documento_id: d.id } });
    setLendo(null);
    if (error || data?.error) {
      const msg = error ? await extrairErroFuncao(error) : data.error;
      setErroB(/not found|404|Failed to send/i.test(msg || "")
        ? "A leitura por IA ainda não está instalada (Edge Function ler-boleto). Preencha valor e vencimento olhando o boleto."
        : `Não consegui ler: ${msg}. Preencha valor e vencimento olhando o boleto.`);
      buscarCompras(d, null);
      return;
    }
    setForm((f) => ({
      ...f,
      valor: data.valor ? String(data.valor).replace(".", ",") : f.valor,
      vencimento: data.vencimento || f.vencimento,
      competencia: (data.vencimento || "").slice(0, 7) || f.competencia,
      descricao: data.descricao || f.descricao,
    }));
    buscarCompras(d, data.valor || null);
  };

  const conferirValorVenc = () => {
    if (!form.vencimento) { setErroB("Informe o vencimento do boleto."); return false; }
    return true;
  };

  const vincular = async (d) => {
    if (!escolhida) { setErroB("Escolha de qual compra é este boleto."); return; }
    if (!conferirValorVenc()) return;
    setSalvando(d.id); setErroB("");
    const valor = numero(form.valor);
    const { data, error } = await supabase.rpc("vincular_boleto_compra", {
      p_boleto: d.id, p_compra: escolhida, p_vencimento: form.vencimento, p_valor: valor || null,
    });
    setSalvando(null);
    if (error) { setErroB(error.message); return; }
    setAviso(typeof data === "string" ? data : "Boleto vinculado à compra.");
    setAberto(null);
    onMudou();
  };

  const registrarServico = async (d) => {
    const valor = numero(form.valor);
    if (!valor || valor <= 0) { setErroB("Informe o valor."); return; }
    if (!conferirValorVenc()) return;
    if (!String(form.descricao || "").trim()) { setErroB("Diga o que foi contratado (ex.: Internet dezembro)."); return; }
    setSalvando(d.id); setErroB("");
    const { error } = await supabase.rpc("registrar_compra_servico", {
      p_boleto: d.id, p_valor: valor, p_vencimento: form.vencimento,
      p_competencia: form.competencia ? `${form.competencia}-01` : null,
      p_descricao: form.descricao, p_fornecedor: form.fornecedor || null,
    });
    setSalvando(null);
    if (error) { setErroB(error.message); return; }
    setAviso(`Compra de serviço registrada e lançada em Contas a pagar: ${brl(valor)}, vence ${dataBR(form.vencimento)}.`);
    setAberto(null);
    onMudou();
  };

  const destino = async (d, dest) => {
    setSalvando(d.id); setErroB("");
    const { error } = await supabase.rpc("email_definir_destino", { p_documento: d.id, p_destino: dest });
    setSalvando(null);
    if (error) { setErroB(error.message); return; }
    setAberto(null);
    onMudou();
  };
  const ignorarSo = async (d) => {
    setSalvando(d.id);
    const { error } = await supabase.from("documentos_compra").update({ status: "ignorado" }).eq("id", d.id);
    setSalvando(null);
    if (error) setErroB(error.message); else onMudou();
  };

  const campo = { border: "1px solid #E8E2D2", borderRadius: 8, padding: "7px 9px", fontSize: 13, fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
  const rot = { fontSize: 11, color: "#8A8778", marginBottom: 3 };
  const escuro = { ...btnSecondary, background: "#22231F", color: "#F3EFE3", border: "none" };

  return (
    <div style={{ ...cardStyle, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>Boletos do e-mail · {boletos.length}</div>
        <div style={{ fontSize: 11.5, color: "#8A8778" }}>todo boleto vem de uma compra</div>
      </div>
      {aviso && <div style={{ fontSize: 12.5, color: "#0F6E56", marginTop: 6 }}>{aviso}</div>}
      {boletos.map((d) => {
        const ab = aberto === d.id;
        return (
          <div key={d.id} style={{ borderTop: "1px solid #F0EBDD", marginTop: 10, paddingTop: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{d.fornecedor || remetenteDe(d) || "Remetente?"}</div>
                <div style={{ fontSize: 11.5, color: "#8A8778" }}>
                  {d.email_assunto ? `${d.email_assunto} · ` : ""}chegou {fmtDataHora(d.criado_em)}
                  {d.valor_total ? ` · ${brl(d.valor_total)}` : ""}
                </div>
              </div>
              {d.arquivo_path && (
                <button onClick={() => abrirPreview((Array.isArray(d.anexos) && d.anexos.find((a) => a.tipo === "boleto")?.path) || d.arquivo_path)}
                  style={ghostIconBtn} aria-label="Ver o boleto" title="Ver o boleto"><Eye size={16} /></button>
              )}
              <button onClick={() => ignorarSo(d)} disabled={salvando === d.id}
                style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12 }}>Ignorar</button>
              <button onClick={() => abrir(d)} disabled={salvando === d.id}
                style={{ ...escuro, padding: "6px 10px", fontSize: 12 }}>
                {ab ? "Fechar" : "Ligar à compra"}
              </button>
              <button onClick={() => destino(d, "mensalidade")} disabled={salvando === d.id}
                title="Internet, associação, aluguel: o boleto já é a cobrança. Lança em Contas a pagar, e os próximos desse remetente também."
                style={{ ...btnSecondary, padding: "6px 10px", fontSize: 12, color: "#185FA5", borderColor: "#B5D4F4" }}>É mensalidade</button>
              <button onClick={() => onExcluir(d)} style={{ ...ghostIconBtn, color: "#C4432B" }} aria-label="Excluir"><Trash2 size={16} /></button>
            </div>

            {ab && (
              <div style={{ background: "#FBF8F0", borderRadius: 10, padding: 12, marginTop: 8 }}>
                {lendo === d.id ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#8A8778" }}>
                    <Loader2 size={15} /> A IA está lendo o boleto…
                  </div>
                ) : (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
                      <div><div style={rot}>Valor do boleto (R$)</div>
                        <input value={form.valor} inputMode="decimal" onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))} style={campo} /></div>
                      <div><div style={rot}>Vencimento</div>
                        <input type="date" value={form.vencimento} onChange={(e) => setForm((f) => ({ ...f, vencimento: e.target.value }))} style={campo} /></div>
                    </div>

                    {!semCompra && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>De qual compra é este boleto?</div>
                        {candidatas === null ? (
                          <div style={{ fontSize: 12, color: "#8A8778" }}>Procurando compras desse fornecedor…</div>
                        ) : candidatas.length === 0 ? (
                          <div style={{ fontSize: 12, color: "#8A8778" }}>Nenhuma compra desse fornecedor nos últimos 4 meses.</div>
                        ) : candidatas.map((c) => {
                          const sel = escolhida === c.compra_id;
                          const igual = c.diferenca != null && Number(c.diferenca) < 0.01;
                          return (
                            <button key={c.compra_id} onClick={() => setEscolhida(c.compra_id)}
                              style={{ display: "block", width: "100%", textAlign: "left", cursor: "pointer", fontFamily: "inherit",
                                       background: "#FFFFFF", borderRadius: 8, padding: "8px 10px", marginBottom: 6,
                                       border: sel ? "2px solid #22231F" : "1px solid #E8E2D2" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                                <span><b>{c.fornecedor}</b> · compra de {dataBR(c.data_documento)}{c.itens ? ` · ${c.itens} ${c.itens === 1 ? "item" : "itens"}` : ""}</span>
                                <span style={{ fontWeight: 700 }}>{brl(c.conta_valor ?? c.valor_total)}</span>
                              </div>
                              <div style={{ fontSize: 11.5, color: c.conta_id ? (igual ? "#0F6E56" : "#6B6558") : "#8A8778" }}>
                                {c.conta_id
                                  ? `${igual ? "valor igual ao boleto · " : ""}conta a pagar em aberto, vence ${dataBR(c.conta_vencimento)}`
                                  : "sem conta em aberto (já paga ou paga à vista)"}
                              </div>
                            </button>
                          );
                        })}
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                          {candidatas && candidatas.length > 0 && (
                            <button onClick={() => vincular(d)} disabled={salvando === d.id || !escolhida} style={{ ...escuro, opacity: escolhida ? 1 : 0.5 }}>
                              {salvando === d.id ? "Vinculando…" : "Vincular a esta compra"}
                            </button>
                          )}
                          <button onClick={() => setSemCompra(true)} style={btnSecondary}>A compra não está aqui</button>
                        </div>
                        <div style={{ fontSize: 11.5, color: "#8A8778", marginTop: 6 }}>
                          Vincular não cria conta nova: o boleto fica anexado à compra e a conta dela ganha o vencimento do boleto.
                        </div>
                      </div>
                    )}

                    {semCompra && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Registrar a compra primeiro</div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 8 }}>
                          <div style={{ background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 8, padding: 10 }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>Compra de serviço</div>
                            <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 8 }}>internet, mensalidade, sistema · não mexe no estoque</div>
                            <div style={rot}>O que foi contratado</div>
                            <input value={form.descricao} placeholder="ex.: Internet dezembro" onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))} style={{ ...campo, marginBottom: 6 }} />
                            <div style={rot}>Fornecedor</div>
                            <input value={form.fornecedor} onChange={(e) => setForm((f) => ({ ...f, fornecedor: e.target.value }))} style={{ ...campo, marginBottom: 6 }} />
                            <div style={rot}>Mês da despesa (DRE)</div>
                            <input type="month" value={form.competencia} onChange={(e) => setForm((f) => ({ ...f, competencia: e.target.value }))} style={{ ...campo, marginBottom: 8 }} />
                            <button onClick={() => registrarServico(d)} disabled={salvando === d.id} style={escuro}>
                              {salvando === d.id ? "Registrando…" : "Registrar compra e lançar"}
                            </button>
                          </div>
                          <div style={{ background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 8, padding: 10 }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>Compra de insumo</div>
                            <div style={{ fontSize: 11.5, color: "#8A8778", marginBottom: 8 }}>
                              tem item que entra no estoque (ex.: brioche). Registre a compra com os itens e depois volte aqui e vincule este boleto.
                            </div>
                            <button onClick={onCompraManual} style={btnSecondary}>Abrir compra manual</button>
                          </div>
                        </div>
                        {candidatas && candidatas.length > 0 && (
                          <button onClick={() => setSemCompra(false)} style={{ ...btnSecondary, marginTop: 8, fontSize: 12 }}>Voltar para as compras encontradas</button>
                        )}
                      </div>
                    )}

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, borderTop: "1px solid #EFE9DA", paddingTop: 8 }}>
                      <button onClick={() => destino(d, "nota")} disabled={salvando === d.id} style={{ ...btnSecondary, fontSize: 12 }}
                        title="Volta pra conferência de notas, e os próximos desse remetente também">Não é boleto, é nota</button>
                      <button onClick={() => destino(d, "ignorar")} disabled={salvando === d.id} style={{ ...btnSecondary, fontSize: 12, color: "#A32D2D" }}
                        title="Some daqui e os próximos e-mails desse remetente não aparecem mais">Ignorar sempre {remetenteDe(d)}</button>
                    </div>
                  </>
                )}
                {erroB && <div style={{ fontSize: 12.5, color: "#A32D2D", marginTop: 8 }}>{erroB}</div>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

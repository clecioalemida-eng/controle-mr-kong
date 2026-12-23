import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Loader2, AlertTriangle, CheckCircle2, XCircle, Plus, Trash2, Send, PlugZap, Save, Sparkles,
} from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";

// ---------------------------------------------------------------------------
// CRM › Treinar o agente
//
// Tudo que o agente sabe e como ele se comporta fica aqui, no banco
// (agente_config e agente_conhecimento). Mudou e salvou, a próxima conversa
// já usa — não precisa mexer em código nem publicar nada.
// ---------------------------------------------------------------------------

// Preços da IA (Claude Haiku 4.5, US$ por milhão de tokens) e dólar de
// referência para a estimativa. É estimativa: a conta real vem da Anthropic.
const PRECO_USD = { entrada: 1, saida: 5, cache_lido: 0.1, cache_gravado: 1.25 };
const DOLAR = 5.14;

async function lerErroDaFuncao(error) {
  let msg = error?.message || "Erro ao falar com o servidor.";
  try {
    if (error?.context && typeof error.context.json === "function") {
      const corpo = await error.context.json();
      if (corpo?.error) msg = corpo.error;
    }
  } catch { /* fica a genérica */ }
  return msg;
}

export default function CrmAgente({ permissoes }) {
  const editar = podeEditar(permissoes, "crm");
  const [cfg, setCfg] = useState(null);
  const [saber, setSaber] = useState([]);
  const [sugestoes, setSugestoes] = useState([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    const [c, k, s] = await Promise.all([
      supabase.from("agente_config").select("*").eq("id", 1).maybeSingle(),
      supabase.from("agente_conhecimento").select("*").order("ordem").order("tema"),
      supabase.from("agente_sugestoes").select("*").eq("status", "pendente").order("criado_em", { ascending: false }),
    ]);
    setCarregando(false);
    const falha = c.error || k.error || s.error;
    if (falha) {
      setErro(/does not exist|schema cache|Could not find/i.test(falha.message)
        ? "O agente ainda não foi instalado no banco — falta rodar a migração 121."
        : falha.message);
      return;
    }
    setCfg(c.data);
    setSaber(k.data || []);
    setSugestoes(s.data || []);
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  if (carregando) return <div style={{ color: "#8A8778", fontSize: 13 }}><Loader2 size={16} /> Carregando…</div>;
  if (erro && !cfg) return <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0 }} />{erro}</div>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {!editar && (
        <div style={avisoStyle}>Seu cargo pode ver o treinamento, mas não mudar. Quem muda é quem tem o CRM em “editar”.</div>
      )}
      <ConexaoKong editar={editar} />
      <StatusAgente cfg={cfg} editar={editar} onMudou={carregar} />
      {sugestoes.length > 0 && <Sugestoes lista={sugestoes} editar={editar} onMudou={carregar} />}
      <Conhecimento lista={saber} editar={editar} onMudou={carregar} />
      <Comportamento cfg={cfg} editar={editar} onMudou={carregar} />
      <Avaliacoes cfg={cfg} editar={editar} onMudou={carregar} />
      <AvisoAniversariantes cfg={cfg} editar={editar} onMudou={carregar} />
      <Testar />
      <Custo />
    </div>
  );
}

// ---------------------------------------------------------------------------
// As duas linhas de WhatsApp (migração 184). A oficial fica só na API. A do
// balcão fica em coexistência: o número continua no app do celular, as ligações
// também, e o agente responde nele sem tirar a oficial do ar.
function carregarSdkFacebook() {
  if (window.FB) return Promise.resolve(window.FB);
  return new Promise((ok, falha) => {
    window.fbAsyncInit = () => ok(window.FB);
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/pt_BR/sdk.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => falha(new Error("Não consegui abrir a janela da Meta (bloqueador de pop-up ou internet)."));
    document.body.appendChild(s);
  });
}

function telefoneBonito(n) {
  return String(n || "").replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
}

function AgenteNaLinha({ linha, editar, onMudou, onErro }) {
  const [salvando, setSalvando] = useState(false);
  const mudar = async (ligado) => {
    setSalvando(true); onErro("");
    const { error } = await supabase.functions.invoke("whatsapp-agente", {
      body: { acao: "linha_agente", linha_id: linha.id, ligado },
    });
    setSalvando(false);
    if (error) onErro(await lerErroDaFuncao(error)); else onMudou();
  };
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "#55534A", cursor: editar ? "pointer" : "default" }}>
      Agente responde
      <input type="checkbox" checked={linha.agente_ligado !== false} disabled={!editar || salvando}
        onChange={(e) => mudar(e.target.checked)} />
    </label>
  );
}

function ConexaoKong({ editar }) {
  const [st, setSt] = useState(null);
  const [linhas, setLinhas] = useState([]);
  const [trabalhando, setTrabalhando] = useState(false);
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    const [{ data, error }, { data: lista }] = await Promise.all([
      supabase.rpc("crm_conexao_status"),
      supabase.from("wa_linhas").select("id, nome, numero, tipo, estado, agente_ligado"),
    ]);
    if (!error) setSt(data || null);
    setLinhas(lista || []);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  // A janela da Meta é um pop-up. O Safari só deixa abrir pop-up no mesmo
  // instante do clique: se o painel esperar a internet antes de abrir, ele
  // bloqueia em silêncio e o botão fica girando. Por isso os dados da conexão
  // e o SDK do Facebook são carregados ANTES, assim que o cartão aparece, e o
  // clique só abre a janela.
  const [prep, setPrep] = useState(null); // { info, FB } quando pronto
  const preparando = useRef(false);
  const preparar = useCallback(async () => {
    if (preparando.current) return;
    preparando.current = true;
    try {
      const { data: info, error } = await supabase.functions.invoke("whatsapp-agente", { body: { acao: "conexao_info" } });
      if (error) throw new Error(await lerErroDaFuncao(error));
      if (!info?.config_id) throw new Error("Falta o ID da configuração (migração 129).");
      const FB = await carregarSdkFacebook();
      FB.init({ appId: info.app_id, autoLogAppEvents: true, xfbml: false, version: info.versao || "v23.0" });
      setPrep({ info, FB });
    } catch (e) {
      setErro(String(e?.message || e));
    } finally {
      preparando.current = false;
    }
  }, []);
  const precisaConectar = editar && st && !st.ativo;
  useEffect(() => { if (precisaConectar && !prep) preparar(); }, [precisaConectar, prep, preparar]);

  const conectar = () => {
    setErro(""); setMsg("");
    if (!prep) {
      setErro("A janela da Meta ainda está carregando. Espere uns segundos e clique de novo.");
      preparar();
      return;
    }
    const { info, FB } = prep;

    // a janela da Meta avisa por mensagem quando termina (com a conta do WhatsApp)
    let sessao = null;
    const ouvir = (ev) => {
      try {
        if (!/facebook\.com$/.test(new URL(ev.origin).hostname)) return;
        const d = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(d.event || "").startsWith("FINISH")) sessao = d.data || {};
        if (d.event === "CANCEL") sessao = { cancelado: true, etapa: d.data?.current_step, erro: d.data?.error_message };
      } catch { /* outras mensagens da página */ }
    };
    window.addEventListener("message", ouvir);
    setTrabalhando(true);

    // FB.login chamado aqui mesmo, sem esperar nada antes: é isso que o Safari aceita
    FB.login((r) => { terminarConexao(info, r?.authResponse?.code || null, () => sessao, ouvir); }, {
      config_id: info.config_id,
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
    });
  };

  const terminarConexao = async (info, code, lerSessao, ouvir) => {
    try {
      // a mensagem da sessão pode chegar um pouco depois do login
      for (let i = 0; i < 20 && !lerSessao(); i++) await new Promise((r) => setTimeout(r, 250));
      window.removeEventListener("message", ouvir);
      const sessao = lerSessao();

      if (sessao?.cancelado) throw new Error(sessao.erro || `Conexão cancelada${sessao.etapa ? ` na etapa ${sessao.etapa}` : ""}.`);
      if (!code) throw new Error("A janela da Meta foi fechada antes de terminar.");
      if (!sessao?.waba_id) throw new Error("A Meta não devolveu a conta do WhatsApp. Tente de novo e vá até o fim da janela.");

      const { data: r, error: e2 } = await supabase.functions.invoke("whatsapp-agente", {
        body: { acao: "coexistencia", code, app_id: info.app_id, waba_id: sessao.waba_id, phone_number_id: sessao.phone_number_id || "" },
      });
      if (e2) throw new Error(await lerErroDaFuncao(e2));
      setMsg(`Conectado${r?.numero ? ` (${r.numero})` : ""}. As conversas antigas do celular não entram no painel. Mande um “oi” de outro celular para testar.`
        + (r?.aviso ? ` Aviso da Meta: ${r.aviso}` : ""));
      carregar();
    } catch (e) {
      setErro(String(e?.message || e));
    } finally {
      setTrabalhando(false);
    }
  };

  const desconectar = async () => {
    if (!window.confirm("Desconectar o número do balcão do painel? Ele continua funcionando normal no celular, e a linha oficial não muda.")) return;
    setTrabalhando(true); setErro("");
    const { error } = await supabase.functions.invoke("whatsapp-agente", { body: { acao: "desconectar" } });
    setTrabalhando(false);
    if (error) setErro(await lerErroDaFuncao(error));
    else { setMsg("O número do balcão saiu do painel. Ele continua funcionando no celular."); carregar(); }
  };

  if (st === null) return null; // migração 129 ainda não rodou
  const ativo = !!st.ativo;
  const oficial = linhas.find((l) => l.tipo === "oficial");
  const balcao = linhas.find((l) => l.tipo === "coexistencia");
  if (!balcao) return null; // migração 184 ainda não rodou
  const bolinha = (ligado) => (
    <span style={{ width: 10, height: 10, borderRadius: 99, flexShrink: 0, background: ligado ? "#2F8F5B" : "#8A8778" }} />
  );

  return (
    <section style={cardStyle}>
      {oficial && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", paddingBottom: 12, borderBottom: "1px solid #EFE9DA", marginBottom: 12 }}>
          {bolinha(true)}
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#22231F" }}>{oficial.nome} · {telefoneBonito(oficial.numero)}</div>
            <div style={{ fontSize: 12, color: "#8A8778" }}>Só no painel. O parabéns automático sai por aqui.</div>
          </div>
          <AgenteNaLinha linha={oficial} editar={editar} onMudou={carregar} onErro={setErro} />
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {bolinha(ativo)}
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#22231F" }}>
            {balcao.nome} · {telefoneBonito(balcao.numero)} · {ativo ? "conectado" : "não conectado"}
          </div>
          <div style={{ fontSize: 12, color: "#8A8778" }}>
            No celular e no painel. As ligações continuam no celular.
            {ativo && " Quando alguém responde pelo celular, o agente fica quieto naquela conversa."}
            {" "}As campanhas saem por aqui.
          </div>
        </div>
        {ativo && <AgenteNaLinha linha={balcao} editar={editar} onMudou={carregar} onErro={setErro} />}
        {editar && !ativo && (
          <button onClick={conectar} disabled={trabalhando} style={btnPrimary}>
            {trabalhando ? <Loader2 size={14} /> : <PlugZap size={14} />} Conectar o número do balcão
          </button>
        )}
        {editar && ativo && (
          <button onClick={desconectar} disabled={trabalhando} style={btnSecondary}>Desconectar</button>
        )}
      </div>
      {!ativo && editar && (
        <div style={{ ...avisoStyle, marginTop: 12 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <div>
            Na janela da Meta escolha <b>“Conectar app WhatsApp Business existente”</b>, digite {telefoneBonito(balcao.numero)} e
            confirme no celular do balcão (o app mostra o aviso/QR code). Deixe o celular por perto: a Meta dá 24 horas para
            terminar. Outro número é recusado, e a linha oficial não muda. As conversas antigas do celular não entram no painel.
          </div>
        </div>
      )}
      {ativo && st.contatos > 0 && <Linha ok texto={`Contatos do app: ${st.contatos}`} />}
      {msg && <div style={{ marginTop: 10, background: "#E0EFE3", color: "#1F5134", borderRadius: 10, padding: 10, fontSize: 13 }}>{msg}</div>}
      {erro && <div style={{ marginTop: 10, color: "#C4432B", fontSize: 13 }}>{erro}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
function StatusAgente({ cfg, editar, onMudou }) {
  const [diag, setDiag] = useState(null);
  const [testando, setTestando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const alternar = async () => {
    setSalvando(true);
    await supabase.from("agente_config").update({ ligado: !cfg.ligado, atualizado_em: new Date().toISOString() }).eq("id", 1);
    setSalvando(false);
    onMudou();
  };

  const diagnosticar = async () => {
    setTestando(true);
    setDiag(null);
    const { data, error } = await supabase.functions.invoke("whatsapp-agente", { body: { acao: "diagnostico" } });
    setTestando(false);
    setDiag(error ? { erroGeral: await lerErroDaFuncao(error) } : data);
  };

  return (
    <section style={cardStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ width: 10, height: 10, borderRadius: 99, background: cfg.ligado ? "#2F8F5B" : "#C4432B" }} />
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#22231F" }}>
            {cfg.ligado ? "Agente ligado" : "Agente desligado"}
          </div>
          <div style={{ fontSize: 12, color: "#8A8778" }}>
            {cfg.ligado
              ? "Responde sozinho e passa para a atendente quando precisa."
              : "Toda mensagem nova vai direto para a atendente."}
          </div>
        </div>
        {editar && (
          <button onClick={alternar} disabled={salvando} style={cfg.ligado ? btnSecondary : btnPrimary}>
            {salvando ? <Loader2 size={14} /> : null}{cfg.ligado ? "Desligar" : "Ligar"}
          </button>
        )}
        {editar && (
          <button onClick={diagnosticar} disabled={testando} style={btnSecondary}>
            {testando ? <Loader2 size={14} /> : <PlugZap size={14} />} Testar ligação com a Meta
          </button>
        )}
      </div>
      {diag && <ResultadoDiagnostico d={diag} editar={editar} onRegistrou={diagnosticar} />}
    </section>
  );
}

// número ainda não ligado à API oficial (acontece logo depois de adicionar o
// número do Kong na Meta): falta o passo "registrar"
function precisaRegistrar(n) {
  if (!n || n.erro) return false;
  if (n.platform_type && n.platform_type !== "CLOUD_API") return true;
  return n.status && !["CONNECTED", "FLAGGED", "RESTRICTED", "RATE_LIMITED"].includes(n.status);
}

function Registrar({ onRegistrou }) {
  const [pin, setPin] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);

  const registrar = async () => {
    if (!/^\d{6}$/.test(pin)) { setErro("A senha precisa ter exatamente 6 números."); return; }
    setEnviando(true);
    setErro("");
    const { error } = await supabase.functions.invoke("whatsapp-agente", { body: { acao: "registrar", pin } });
    setEnviando(false);
    if (error) { setErro(await lerErroDaFuncao(error)); return; }
    setOk(true);
    setPin("");
    onRegistrou?.();
  };

  if (ok) {
    return (
      <div style={{ background: "#E0EFE3", color: "#1F5134", borderRadius: 10, padding: 12, fontSize: 13, display: "flex", gap: 6 }}>
        <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        Número registrado. Mande um “oi” de outro celular para testar.
      </div>
    );
  }
  return (
    <div style={{ background: "#FBF3D9", color: "#6B4E00", borderRadius: 10, padding: 12, fontSize: 13 }}>
      <b>Falta registrar o número na Meta.</b> Crie uma senha de 6 números (é a verificação em duas etapas do
      número; guarde, a Meta pede se um dia trocar de sistema).
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric" placeholder="6 números" aria-label="Senha de 6 números"
          style={{ ...inputStyle, width: 130, letterSpacing: "0.2em" }} />
        <button onClick={registrar} disabled={enviando} style={btnPrimary}>
          {enviando ? <Loader2 size={14} /> : null} Registrar número
        </button>
      </div>
      {erro && <div style={{ color: "#C4432B", marginTop: 8 }}>{erro}</div>}
    </div>
  );
}

function ResultadoDiagnostico({ d, editar, onRegistrou }) {
  if (d.erroGeral) return <div style={{ ...avisoStyle, marginTop: 12 }}><AlertTriangle size={16} />{d.erroGeral}</div>;
  if (d.faltando?.length) {
    return (
      <div style={{ ...avisoStyle, marginTop: 12 }}>
        <AlertTriangle size={16} style={{ flexShrink: 0 }} />
        <div>Faltam segredos no Supabase: {d.faltando.join(", ")}.</div>
      </div>
    );
  }
  const n = d.numero || {};
  return (
    <div style={{ marginTop: 12, display: "grid", gap: 6, fontSize: 13 }}>
      <Linha ok={!n.erro && !precisaRegistrar(n)} texto={n.erro ? `Número: ${n.erro}` : `Número ${n.display_phone_number} · ${n.verified_name} · ${precisaRegistrar(n) ? "ainda não registrado" : `qualidade ${traduzQualidade(n.quality_rating)}`}`} />
      {precisaRegistrar(n) && editar && <Registrar onRegistrou={onRegistrou} />}
      <Linha ok={!d.inscricao?.erro && d.inscricao?.success} texto={d.inscricao?.erro ? `Inscrição do app: ${d.inscricao.erro}` : "App inscrito para receber as mensagens"} />
      <div style={{ fontSize: 12, color: "#8A8778", wordBreak: "break-all" }}>Endereço do webhook: {d.webhook}</div>
    </div>
  );
}

function traduzQualidade(q) {
  return { GREEN: "alta", YELLOW: "média", RED: "baixa" }[q] || (q ? q.toLowerCase() : "sem nota ainda");
}

function Linha({ ok, texto }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-start", color: ok ? "#1F5134" : "#C4432B" }}>
      {ok ? <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} /> : <XCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />}
      <span>{texto}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Sugestoes({ lista, editar, onMudou }) {
  return (
    <section style={{ ...cardStyle, background: "#FFFBEA", borderColor: "#EFD98A" }}>
      <div style={tituloSecao}><Sparkles size={15} /> Aprendido com a atendente</div>
      <div style={{ fontSize: 12.5, color: "#6B5A12", marginBottom: 10 }}>
        Perguntas que o agente não sabia e a atendente respondeu. Ensinando, ele passa a responder sozinho.
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {lista.map((s) => <Sugestao key={s.id} s={s} editar={editar} onMudou={onMudou} />)}
      </div>
    </section>
  );
}

function Sugestao({ s, editar, onMudou }) {
  const [pergunta, setPergunta] = useState(s.pergunta);
  const [resposta, setResposta] = useState(s.resposta);
  const [salvando, setSalvando] = useState(false);
  const ensinar = async () => {
    setSalvando(true);
    await supabase.rpc("agente_ensinar", { p_sugestao: s.id, p_pergunta: pergunta, p_resposta: resposta });
    setSalvando(false);
    onMudou();
  };
  const ignorar = async () => { await supabase.rpc("agente_ignorar", { p_sugestao: s.id }); onMudou(); };
  return (
    <div style={{ background: "#FFFFFF", border: "1px solid #EFE3B8", borderRadius: 10, padding: 10, display: "grid", gap: 6 }}>
      <input value={pergunta} onChange={(e) => setPergunta(e.target.value)} disabled={!editar} aria-label="Pergunta do cliente"
        style={{ ...inputStyle, fontWeight: 700 }} />
      <textarea value={resposta} onChange={(e) => setResposta(e.target.value)} disabled={!editar} aria-label="Resposta"
        rows={2} style={{ ...inputStyle, resize: "vertical" }} />
      {editar && (
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={ensinar} disabled={salvando} style={btnPrimary}>{salvando ? <Loader2 size={14} /> : null}Ensinar</button>
          <button onClick={ignorar} style={btnGhost}>Ignorar</button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Conhecimento({ lista, editar, onMudou }) {
  const [novo, setNovo] = useState(false);
  const faltando = lista.filter((k) => k.ativo && /\[PREENCHER/i.test(k.conteudo)).length;
  return (
    <section style={cardStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <div style={{ ...tituloSecao, marginBottom: 0, flex: 1 }}>O que ele sabe</div>
        {editar && <button onClick={() => setNovo(true)} style={btnGhost}><Plus size={14} /> Novo assunto</button>}
      </div>
      <div style={{ fontSize: 12.5, color: "#8A8778", marginBottom: 10 }}>
        O cardápio e os preços vêm sozinhos do CardápioWeb. Aqui fica o resto.
        {faltando > 0 && <b style={{ color: "#C4432B" }}> {faltando} assunto(s) com [PREENCHER]: o agente ignora até vocês completarem.</b>}
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {novo && <ItemConhecimento k={{ tema: "", conteudo: "", ativo: true, ordem: 100 }} novo editar={editar} onMudou={() => { setNovo(false); onMudou(); }} onCancelar={() => setNovo(false)} />}
        {lista.map((k) => <ItemConhecimento key={k.id} k={k} editar={editar} onMudou={onMudou} />)}
      </div>
    </section>
  );
}

function ItemConhecimento({ k, novo, editar, onMudou, onCancelar }) {
  const [tema, setTema] = useState(k.tema);
  const [conteudo, setConteudo] = useState(k.conteudo);
  const [ativo, setAtivo] = useState(k.ativo);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const mudou = novo || tema !== k.tema || conteudo !== k.conteudo || ativo !== k.ativo;
  const preencher = /\[PREENCHER/i.test(conteudo);

  const salvar = async () => {
    if (!tema.trim() || !conteudo.trim()) { setErro("Preencha o assunto e o texto."); return; }
    setSalvando(true);
    const dados = { tema: tema.trim(), conteudo: conteudo.trim(), ativo, atualizado_em: new Date().toISOString() };
    const { error } = novo
      ? await supabase.from("agente_conhecimento").insert({ ...dados, ordem: 150 })
      : await supabase.from("agente_conhecimento").update(dados).eq("id", k.id);
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    setErro("");
    onMudou();
  };
  const apagar = async () => {
    if (!window.confirm(`Apagar "${k.tema}"? O agente deixa de saber isso.`)) return;
    await supabase.from("agente_conhecimento").delete().eq("id", k.id);
    onMudou();
  };

  return (
    <div style={{ border: `1px solid ${preencher ? "#F0CFC6" : "#EFE9DA"}`, background: preencher ? "#FFF7F4" : "#FCFAF5", borderRadius: 10, padding: 10, display: "grid", gap: 6, opacity: ativo ? 1 : 0.6 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input value={tema} onChange={(e) => setTema(e.target.value)} disabled={!editar} placeholder="Assunto (ex.: Entrega)"
          aria-label="Assunto" style={{ ...inputStyle, fontWeight: 700, flex: 1 }} />
        {k.origem === "aprendido" && <span style={{ fontSize: 11, fontWeight: 700, color: "#6B5A12", background: "#FBEFC4", borderRadius: 99, padding: "3px 8px" }}>aprendido</span>}
      </div>
      <textarea value={conteudo} onChange={(e) => setConteudo(e.target.value)} disabled={!editar} rows={3}
        placeholder="O que o agente deve saber sobre isso" aria-label="Conteúdo" style={{ ...inputStyle, resize: "vertical" }} />
      {erro && <div style={{ color: "#C4432B", fontSize: 12 }}>{erro}</div>}
      {editar && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5, color: "#5E5C52", flex: 1 }}>
            <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ele usa isso
          </label>
          {novo && <button onClick={onCancelar} style={btnGhost}>Cancelar</button>}
          {!novo && <button onClick={apagar} style={btnGhost} aria-label="Apagar assunto"><Trash2 size={14} /></button>}
          <button onClick={salvar} disabled={salvando || !mudou} style={mudou ? btnPrimary : btnSecondary}>
            {salvando ? <Loader2 size={14} /> : <Save size={14} />} Salvar
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Comportamento({ cfg, editar, onMudou }) {
  const [tom, setTom] = useState(cfg.tom || "");
  const [link, setLink] = useState(cfg.link_cardapio || "");
  const [regras, setRegras] = useState(cfg.regras_passagem || []);
  const [nunca, setNunca] = useState((cfg.nunca || []).join("\n"));
  const [consentimento, setConsentimento] = useState(cfg.perguntar_consentimento);
  const [salvando, setSalvando] = useState(false);
  const [ok, setOk] = useState(false);

  const salvar = async () => {
    setSalvando(true);
    setOk(false);
    const { error } = await supabase.from("agente_config").update({
      tom: tom.trim(),
      link_cardapio: link.trim() || null,
      regras_passagem: regras,
      nunca: nunca.split("\n").map((l) => l.trim()).filter(Boolean),
      perguntar_consentimento: consentimento,
      atualizado_em: new Date().toISOString(),
    }).eq("id", 1);
    setSalvando(false);
    if (!error) { setOk(true); onMudou(); }
  };

  return (
    <section style={cardStyle}>
      <div style={tituloSecao}>Como ele se comporta</div>
      <div style={{ display: "grid", gap: 14 }}>
        <div>
          <label htmlFor="agente-link" style={rotulo}>Link do cardápio (onde o cliente faz o pedido)</label>
          <input id="agente-link" value={link} onChange={(e) => setLink(e.target.value)} disabled={!editar}
            placeholder="https://…" style={{ ...inputStyle, width: "100%" }} />
          {!link.trim() && <div style={{ fontSize: 12, color: "#C4432B", marginTop: 4 }}>Sem o link, quem quiser pedir é passado para a atendente.</div>}
        </div>

        <div>
          <div style={rotulo}>Quando passa para a atendente</div>
          <div style={{ display: "grid", gap: 4 }}>
            {regras.map((r, i) => (
              <label key={r.chave} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: "#22231F", minHeight: 30 }}>
                <input type="checkbox" checked={!!r.ligado} disabled={!editar}
                  onChange={(e) => setRegras((lista) => lista.map((x, j) => (j === i ? { ...x, ligado: e.target.checked } : x)))} />
                {r.texto}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="agente-nunca" style={rotulo}>O que ele nunca faz (uma regra por linha)</label>
          <textarea id="agente-nunca" value={nunca} onChange={(e) => setNunca(e.target.value)} disabled={!editar} rows={5}
            style={{ ...inputStyle, width: "100%", resize: "vertical" }} />
        </div>

        <div>
          <label htmlFor="agente-tom" style={rotulo}>Jeito de falar</label>
          <textarea id="agente-tom" value={tom} onChange={(e) => setTom(e.target.value)} disabled={!editar} rows={3}
            style={{ ...inputStyle, width: "100%", resize: "vertical" }} />
        </div>

        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: "#22231F" }}>
          <input type="checkbox" checked={consentimento} disabled={!editar} onChange={(e) => setConsentimento(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Perguntar uma vez, no fim de uma conversa boa, se o cliente quer receber as promoções da semana</span>
        </label>

        {editar && (
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button onClick={salvar} disabled={salvando} style={btnPrimary}>
              {salvando ? <Loader2 size={14} /> : <Save size={14} />} Salvar comportamento
            </button>
            {ok && <span style={{ fontSize: 12.5, color: "#1F5134" }}>Salvo. A próxima conversa já usa.</span>}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
function Testar() {
  const [conversa, setConversa] = useState([]);
  const [texto, setTexto] = useState("");
  const [rodando, setRodando] = useState(false);
  const [erro, setErro] = useState("");

  const mandar = async () => {
    const t = texto.trim();
    if (!t) return;
    const nova = [...conversa, { de: "cliente", texto: t }];
    setConversa(nova);
    setTexto("");
    setRodando(true);
    setErro("");
    const { data, error } = await supabase.functions.invoke("whatsapp-agente", {
      body: { acao: "testar", mensagens: nova.filter((m) => m.de !== "acao") },
    });
    setRodando(false);
    if (error || data?.error) { setErro(error ? await lerErroDaFuncao(error) : data.error); return; }
    const extra = (data.acoes || []).map((a) => ({ de: "acao", texto: descreverAcao(a) }));
    setConversa([...nova, ...extra, ...(data.resposta ? [{ de: "agente", texto: data.resposta }] : [])]);
  };

  return (
    <section style={cardStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ ...tituloSecao, marginBottom: 0, flex: 1 }}>Testar antes de valer</div>
        {conversa.length > 0 && <button onClick={() => { setConversa([]); setErro(""); }} style={btnGhost}>Recomeçar</button>}
      </div>
      <div style={{ fontSize: 12.5, color: "#8A8778", margin: "4px 0 10px" }}>
        Escreva como se fosse um cliente. Usa o treinamento salvo; não sai nada pelo WhatsApp.
      </div>
      <div style={{ background: "#EFEADB", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 6, minHeight: 120 }}>
        {conversa.length === 0 && <div style={{ fontSize: 13, color: "#8A8778" }}>Ex.: “que horas vocês abrem?”, “tem sem glúten?”, “o lanche veio frio”.</div>}
        {conversa.map((m, i) => (
          m.de === "acao" ? (
            <div key={i} style={{ alignSelf: "flex-start", fontSize: 11.5, color: "#8A2E1F", background: "#FBE3DC", borderRadius: 99, padding: "3px 10px" }}>{m.texto}</div>
          ) : (
            <div key={i} style={{
              alignSelf: m.de === "cliente" ? "flex-end" : "flex-start", maxWidth: "85%",
              background: m.de === "cliente" ? "#DDF2D4" : "#FFFFFF", borderRadius: 10, padding: "7px 10px",
              fontSize: 13.5, color: "#22231F", whiteSpace: "pre-wrap",
            }}>{m.texto}</div>
          )
        ))}
        {rodando && <div style={{ fontSize: 12, color: "#8A8778" }}><Loader2 size={13} /> pensando…</div>}
      </div>
      {erro && <div style={{ ...avisoStyle, marginTop: 8 }}><AlertTriangle size={16} />{erro}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <label style={{ flex: 1, display: "flex", alignItems: "center", background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 10, padding: "0 12px" }}>
          <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === "Enter" && mandar()}
            placeholder="Pergunte como um cliente" aria-label="Mensagem de teste"
            style={{ border: 0, outline: 0, background: "transparent", fontSize: 14, flex: 1, minHeight: 42 }} />
        </label>
        <button onClick={mandar} disabled={rodando || !texto.trim()} style={{ ...btnPrimary, width: 46, padding: 0 }} aria-label="Enviar teste">
          <Send size={16} />
        </button>
      </div>
    </section>
  );
}

const NOMES_MOTIVO = {
  reclamacao: "reclamação", pedido_problema: "problema no pedido", pediu_humano: "pediu uma pessoa",
  nao_sabe: "não sabe responder", pedido_grande: "pedido grande", irritado: "cliente irritado",
  status_pedido: "onde está o pedido", outro: "outro",
};

function descreverAcao(a) {
  if (a.ferramenta === "passar_para_atendente") return `Passaria para a atendente · ${NOMES_MOTIVO[a.entrada?.motivo] || a.entrada?.motivo}`;
  if (a.ferramenta === "registrar_consentimento") {
    return a.entrada?.resposta === "perguntei" ? "Perguntou sobre receber promoções" : `Registraria: ${a.entrada?.resposta === "sim" ? "aceita" : "não aceita"} promoções`;
  }
  if (a.ferramenta === "registrar_avaliacao") return `Registraria nota ${a.entrada?.nota}`;
  return a.ferramenta;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Pede a nota do pedido (só para quem está com a janela de 24h aberta, então
// é grátis) e manda o link do Google para todo mundo que der nota.
function Avaliacoes({ cfg, editar, onMudou }) {
  const [ligada, setLigada] = useState(cfg.avaliacao_ligada ?? true);
  const [espera, setEspera] = useState(String(cfg.avaliacao_espera_min ?? 60));
  const [google, setGoogle] = useState(cfg.link_google || "");
  const [salvando, setSalvando] = useState(false);
  const [ok, setOk] = useState(false);
  const [resumo, setResumo] = useState(null);

  useEffect(() => {
    supabase.rpc("crm_avaliacoes_resumo").then(({ data }) => setResumo(data || null));
  }, []);

  const salvar = async () => {
    setSalvando(true);
    setOk(false);
    const min = Math.min(240, Math.max(10, parseInt(espera, 10) || 60));
    const { error } = await supabase.from("agente_config").update({
      avaliacao_ligada: ligada,
      avaliacao_espera_min: min,
      link_google: google.trim() || null,
      atualizado_em: new Date().toISOString(),
    }).eq("id", 1);
    setSalvando(false);
    if (!error) { setEspera(String(min)); setOk(true); onMudou(); }
  };

  const media = resumo?.media != null ? String(resumo.media).replace(".", ",") : "–";
  return (
    <section style={cardStyle}>
      <div style={tituloSecao}>Avaliações</div>
      <div style={{ display: "grid", gap: 14 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: "#22231F" }}>
          <input type="checkbox" checked={ligada} disabled={!editar} onChange={(e) => setLigada(e.target.checked)} style={{ marginTop: 3 }} />
          <span>
            Pedir a nota depois do pedido
            <span style={{ display: "block", fontSize: 12, color: "#8A8778" }}>
              Só para quem conversou no WhatsApp nas últimas 24h (grátis na Meta). Pedido fechado no CardápioWeb do mesmo telefone.
            </span>
          </span>
        </label>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div style={{ width: 170 }}>
            <label htmlFor="aval-espera" style={rotulo}>Esperar depois do pedido</label>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input id="aval-espera" value={espera} disabled={!editar} inputMode="numeric"
                onChange={(e) => setEspera(e.target.value.replace(/\D/g, "").slice(0, 3))}
                style={{ ...inputStyle, width: 80 }} />
              <span style={{ fontSize: 13, color: "#5E5C52" }}>minutos</span>
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 220 }}>
            <label htmlFor="aval-google" style={rotulo}>Link de avaliação do Google</label>
            <input id="aval-google" value={google} disabled={!editar} onChange={(e) => setGoogle(e.target.value)}
              placeholder="https://g.page/r/…/review" style={{ ...inputStyle, width: "100%" }} />
          </div>
        </div>
        <div style={{ fontSize: 12, color: "#8A8778" }}>
          Todo cliente que der nota recebe o link do Google (regra do Google: não pode pedir só para quem gostou). Nota 1 ou 2: além disso, ele pede desculpa e passa para a atendente.
        </div>
        {resumo && (
          <div style={{ background: "#F7F4EC", borderRadius: 10, padding: "10px 12px", fontSize: 13, color: "#22231F" }}>
            <b>Este mês:</b> nota média {media} · {resumo.total} avaliações · {resumo.baixas} notas baixas · {resumo.pedidas} pedidos de avaliação enviados
          </div>
        )}
        {editar && (
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button onClick={salvar} disabled={salvando} style={btnPrimary}>
              {salvando ? <Loader2 size={14} /> : <Save size={14} />} Salvar avaliações
            </button>
            {ok && <span style={{ fontSize: 13, color: "#1F5134" }}>Salvo.</span>}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Aviso de aniversariantes para a equipe (migração 259)
//
// Todo dia de loja aberta, no horário escolhido, o número oficial manda para
// os celulares da equipe quem faz aniversário hoje. Segunda a loja fecha e os
// de segunda vão no aviso de terça. Vai só para a equipe, nunca para cliente.
// Sai como modelo de "utilidade" aprovado pela Meta (~R$ 0,04 por celular).
// O número oficial não manda para ele mesmo: por isso o balcão e outro celular.
// ---------------------------------------------------------------------------
function telefoneDaLista(t) {
  const so = String(t || "").replace(/\D/g, "").replace(/^0+/, "");
  const semPais = so.startsWith("55") ? so.slice(2) : so;
  return semPais.length === 10 || semPais.length === 11 ? `55${semPais}` : null;
}

function AvisoAniversariantes({ cfg, editar, onMudou }) {
  const temColunas = cfg && "aviso_aniv_ligado" in cfg;
  const [ligado, setLigado] = useState(!!cfg?.aviso_aniv_ligado);
  const [hora, setHora] = useState(String(cfg?.aviso_aniv_hora || "16:00").slice(0, 5));
  const [celulares, setCelulares] = useState(
    Array.isArray(cfg?.aviso_aniv_celulares) ? cfg.aviso_aniv_celulares : [],
  );
  const [novoNome, setNovoNome] = useState("");
  const [novoTel, setNovoTel] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [ocupado, setOcupado] = useState("");
  const [msg, setMsg] = useState(null); // { ok, texto }

  if (!temColunas) {
    return (
      <section style={cardStyle}>
        <div style={tituloSecao}>🎂 Aviso de aniversariantes</div>
        <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0 }} />Falta rodar a migração 259 no Supabase.</div>
      </section>
    );
  }

  const status = cfg.aviso_aniv_modelo_status;
  const ultimo = cfg.aviso_aniv_ultimo;

  const adicionar = () => {
    const tel = telefoneDaLista(novoTel);
    if (!tel) { setMsg({ ok: false, texto: "Telefone estranho. Escreva com DDD, ex.: 64 99999-0000." }); return; }
    if (tel === "5564992468524") {
      setMsg({ ok: false, texto: "Esse é o número oficial: ele não consegue mandar mensagem para ele mesmo." });
      return;
    }
    if (celulares.some((c) => telefoneDaLista(c.telefone) === tel)) { setMsg({ ok: false, texto: "Esse celular já está na lista." }); return; }
    setCelulares([...celulares, { nome: novoNome.trim() || "Equipe", telefone: tel }]);
    setNovoNome("");
    setNovoTel("");
    setMsg(null);
  };

  const salvar = async () => {
    setSalvando(true);
    setMsg(null);
    const { error } = await supabase.from("agente_config").update({
      aviso_aniv_ligado: ligado,
      aviso_aniv_hora: /^\d{2}:\d{2}$/.test(hora) ? hora : "16:00",
      aviso_aniv_celulares: celulares,
      atualizado_em: new Date().toISOString(),
    }).eq("id", 1);
    setSalvando(false);
    if (error) { setMsg({ ok: false, texto: error.message }); return; }
    setMsg({ ok: true, texto: ligado && status !== "aprovado"
      ? "Salvo. O aviso começa a sair quando a Meta aprovar o modelo."
      : "Salvo." });
    onMudou();
  };

  const chamar = async (acao, rotulo) => {
    setOcupado(acao);
    setMsg(null);
    const { data, error } = await supabase.functions.invoke("whatsapp-agente", { body: { acao } });
    setOcupado("");
    if (error) { setMsg({ ok: false, texto: await lerErroDaFuncao(error) }); return null; }
    if (rotulo) setMsg({ ok: true, texto: rotulo(data) });
    onMudou();
    return data;
  };

  const nomeStatus = {
    aprovado: { texto: "Aprovado", cor: "#1F5134" },
    pendente: { texto: "Esperando a Meta aprovar", cor: "#854F0B" },
    rejeitado: { texto: "Recusado pela Meta", cor: "#8A2E1F" },
  }[status] || { texto: "Ainda não foi mandado para a Meta", cor: "#8A8778" };

  const quandoUltimo = ultimo?.em
    ? new Date(ultimo.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;
  const entregues = (ultimo?.resultado || []).filter((r) => r.ok).length;
  const falhas = (ultimo?.resultado || []).filter((r) => !r.ok);

  return (
    <section style={cardStyle}>
      <div style={tituloSecao}>🎂 Aviso de aniversariantes</div>
      <div style={{ display: "grid", gap: 14 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: "#22231F" }}>
          <input type="checkbox" checked={ligado} disabled={!editar} onChange={(e) => setLigado(e.target.checked)} style={{ marginTop: 3 }} />
          <span>
            Mandar para a equipe quem faz aniversário hoje
            <span style={{ display: "block", fontSize: 12, color: "#8A8778" }}>
              Todo dia de loja aberta, pelo número oficial. Segunda a loja fecha: os de segunda vão no aviso de terça. Dia sem aniversariante não manda nada. Cliente nenhum recebe este aviso.
            </span>
          </span>
        </label>

        <div style={{ width: 170 }}>
          <label htmlFor="aniv-hora" style={rotulo}>Horário do aviso</label>
          <input id="aniv-hora" type="time" value={hora} disabled={!editar}
            onChange={(e) => setHora(e.target.value)} style={{ ...inputStyle, width: 120 }} />
        </div>

        <div>
          <div style={rotulo}>Celulares que recebem</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {celulares.length === 0 && <span style={{ fontSize: 12.5, color: "#8A8778" }}>Nenhum celular ainda.</span>}
            {celulares.map((c, i) => (
              <span key={`${c.telefone}-${i}`} style={chipCelular}>
                <b>{c.nome}</b> · {telefoneBonito(c.telefone)}
                {editar && (
                  <button onClick={() => setCelulares(celulares.filter((_, j) => j !== i))}
                    aria-label={`Tirar ${c.nome}`} style={{ ...btnGhost, padding: "0 2px", color: "#8A2E1F" }}>
                    <Trash2 size={13} />
                  </button>
                )}
              </span>
            ))}
          </div>
          {editar && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "flex-end" }}>
              <div>
                <label htmlFor="aniv-nome" style={rotulo}>Nome</label>
                <input id="aniv-nome" value={novoNome} onChange={(e) => setNovoNome(e.target.value)}
                  placeholder="Ex.: Clécio" style={{ ...inputStyle, width: 140 }} />
              </div>
              <div>
                <label htmlFor="aniv-tel" style={rotulo}>Celular com DDD</label>
                <input id="aniv-tel" value={novoTel} inputMode="tel" onChange={(e) => setNovoTel(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") adicionar(); }}
                  placeholder="64 99999-0000" style={{ ...inputStyle, width: 160 }} />
              </div>
              <button onClick={adicionar} style={btnSecondary}><Plus size={14} /> Adicionar</button>
            </div>
          )}
          <div style={{ fontSize: 12, color: "#8A8778", marginTop: 6 }}>
            O número oficial (64) 99246-8524 não entra: ele não manda mensagem para ele mesmo. Cada aviso custa uns R$ 0,04 por celular.
          </div>
        </div>

        <div style={{ background: "#F7F4EC", borderRadius: 10, padding: "10px 12px", fontSize: 13, color: "#22231F", display: "grid", gap: 6 }}>
          <div>
            <b>Modelo na Meta:</b> <span style={{ color: nomeStatus.cor, fontWeight: 700 }}>{nomeStatus.texto}</span>
            {status === "rejeitado" && cfg.aviso_aniv_modelo_motivo && <span> ({cfg.aviso_aniv_modelo_motivo})</span>}
          </div>
          <div style={{ fontSize: 12, color: "#5E5C52" }}>
            “Aviso do painel Mr. Kong 🎂 Aniversariantes de hoje, terça 22/12 (2): Ana Souza (64) 99999-0000, VIP, 31 anos · Pedro Lima (64) 98888-0000, perdido. A lista completa está no CRM do painel.”
          </div>
          {quandoUltimo && (
            <div style={{ fontSize: 12.5 }}>
              <b>Último aviso:</b> {quandoUltimo} · {ultimo.total
                ? `${ultimo.total} aniversariante(s) · chegou em ${entregues} de ${(ultimo.resultado || []).length} celular(es)`
                : "ninguém fazia aniversário, não mandou nada"}
              {falhas.map((f) => (
                <div key={f.celular} style={{ color: "#8A2E1F" }}>{telefoneBonito(f.celular)}: {f.erro}</div>
              ))}
            </div>
          )}
          {editar && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(!status || status === "rejeitado") && (
                <button onClick={() => chamar("aniv_criar_modelo", (d) => d?.status === "aprovado"
                  ? "A Meta já aprovou o modelo."
                  : "Modelo enviado. A Meta costuma aprovar em minutos; o painel confere sozinho.")}
                  disabled={!!ocupado} style={btnSecondary}>
                  {ocupado === "aniv_criar_modelo" ? <Loader2 size={14} /> : <Send size={14} />} Mandar modelo para a Meta aprovar
                </button>
              )}
              {status === "pendente" && (
                <button onClick={() => chamar("aniv_status_modelo", (d) => (d?.status === "aprovado"
                  ? "Aprovado pela Meta." : d?.status === "rejeitado" ? "A Meta recusou o modelo." : "Ainda esperando a Meta."))}
                  disabled={!!ocupado} style={btnSecondary}>
                  {ocupado === "aniv_status_modelo" ? <Loader2 size={14} /> : <CheckCircle2 size={14} />} Conferir aprovação
                </button>
              )}
              {status === "aprovado" && (
                <button onClick={() => chamar("aniv_teste", (d) => {
                  const r = d?.resultado || [];
                  const ok = r.filter((x) => x.ok).length;
                  return `Teste mandado: chegou em ${ok} de ${r.length} celular(es)${d?.total ? ` (${d.total} aniversariante(s) hoje)` : " (ninguém faz aniversário hoje)"}.`;
                })} disabled={!!ocupado} style={btnSecondary}>
                  {ocupado === "aniv_teste" ? <Loader2 size={14} /> : <Send size={14} />} Mandar um teste agora
                </button>
              )}
            </div>
          )}
        </div>

        {msg && (
          <div style={{ fontSize: 13, color: msg.ok ? "#1F5134" : "#8A2E1F" }}>{msg.texto}</div>
        )}
        {editar && (
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button onClick={salvar} disabled={salvando} style={btnPrimary}>
              {salvando ? <Loader2 size={14} /> : <Save size={14} />} Salvar aviso
            </button>
            <span style={{ fontSize: 12, color: "#8A8778" }}>Adicionou ou tirou celular? Salve para valer.</span>
          </div>
        )}
      </div>
    </section>
  );
}

const chipCelular = {
  display: "inline-flex", alignItems: "center", gap: 6, background: "#F7F4EC", border: "1px solid #E8E2D2",
  borderRadius: 999, padding: "4px 6px 4px 10px", fontSize: 12.5, color: "#22231F",
};

function Custo() {
  const [dados, setDados] = useState(null);
  useEffect(() => {
    const desde = new Date(Date.now() - 30 * 86400000).toISOString();
    supabase.from("wa_mensagens").select("uso").eq("autor", "agente").not("uso", "is", null)
      .gte("criado_em", desde).limit(5000)
      .then(({ data }) => {
        const t = { respostas: 0, entrada: 0, saida: 0, cache_lido: 0, cache_gravado: 0 };
        (data || []).forEach(({ uso }) => {
          t.respostas += 1;
          ["entrada", "saida", "cache_lido", "cache_gravado"].forEach((k) => { t[k] += Number(uso?.[k]) || 0; });
        });
        const usd = ["entrada", "saida", "cache_lido", "cache_gravado"].reduce((s, k) => s + (t[k] / 1e6) * PRECO_USD[k], 0);
        setDados({ ...t, reais: usd * DOLAR });
      });
  }, []);
  if (!dados) return null;
  return (
    <section style={{ ...cardStyle, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ ...tituloSecao, marginBottom: 2 }}>Custo da IA nos últimos 30 dias</div>
        <div style={{ fontSize: 12, color: "#8A8778" }}>Estimativa pelo consumo registrado (dólar a R$ {DOLAR.toFixed(2).replace(".", ",")}). WhatsApp: R$ 0, só respostas.</div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: "#22231F" }}>
          {dados.reais.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
        </div>
        <div style={{ fontSize: 12, color: "#8A8778" }}>{dados.respostas} respostas do agente</div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Estilos (paleta do painel)
// ---------------------------------------------------------------------------
const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const tituloSecao = { fontWeight: 800, fontSize: 14, color: "#22231F", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 };
const rotulo = { display: "block", fontSize: 12, fontWeight: 700, color: "#5E5C52", marginBottom: 6 };
const inputStyle = {
  padding: "9px 10px", borderRadius: 8, border: "1px solid #E8E2D2", boxSizing: "border-box",
  fontSize: 13.5, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit",
};
const btnPrimary = {
  display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
  background: "#1F5134", color: "#FFFFFF", border: "1px solid #1F5134", borderRadius: 8,
  padding: "8px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", minHeight: 38,
};
const btnSecondary = {
  display: "flex", alignItems: "center", gap: 6, background: "#FFFFFF", color: "#22231F",
  border: "1px solid #E8E2D2", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", minHeight: 38,
};
const btnGhost = {
  display: "flex", alignItems: "center", gap: 5, background: "transparent", color: "#5E5C52",
  border: "1px solid transparent", borderRadius: 8, padding: "7px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
};
const avisoStyle = {
  display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
  color: "#7A6A1E", borderRadius: 10, padding: 12, fontSize: 13,
};

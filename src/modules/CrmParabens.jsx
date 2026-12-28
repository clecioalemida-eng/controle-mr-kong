import React, { useState, useEffect, useCallback } from "react";
import { Loader2, AlertTriangle, CheckCircle2, Send, Save } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";

// ---------------------------------------------------------------------------
// CRM › Parabéns automático (migrações 285 e 296 + Edge Function crm-campanhas)
//
// Duas mensagens, pelo número oficial:
//   linha 2 de crm_parabens_config: no dia 1º, para os aniversariantes do mês
//   linha 1: no dia do aniversário, para o aniversariante do dia
// Cada pessoa recebe cada uma só uma vez por ano, até o limite de gasto do mês.
//
// "Quem recebe" vale para as duas. Quem pediu para sair nunca recebe.
//
// Só sai texto aprovado pela Meta. Mudou o texto: o antigo continua saindo até
// a Meta aprovar o novo.
//
// A pergunta do aceite fica em agente_config: quem faz é o atendente virtual.
// ---------------------------------------------------------------------------

const MENSAGENS = [
  {
    id: 2, tipo: "mes", titulo: "1. No dia 1º, para todos do mês", ligar: "Mandar no dia 1º de cada mês",
    ajuda: "Quem faz aniversário no próprio dia 1º recebe só a mensagem do dia, para não chegar duas juntas.",
  },
  {
    id: 1, tipo: "dia", titulo: "2. No dia do aniversário", ligar: "Mandar no dia de cada um",
    ajuda: "Sai todos os dias, inclusive segunda.",
  },
];

const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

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

function nomeBonito(nome) {
  return String(nome || "Sem nome").trim().toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && ["da", "de", "do", "das", "dos", "e"].includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

function textoDia(dia) {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  if (dia === hoje) return "hoje";
  return new Date(`${dia}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
}

function situacao(p, saindo) {
  if (p.status === "falhou" || p.entrega === "failed") {
    return { texto: `Não chegou${p.entrega_erro || p.erro ? `: ${p.entrega_erro || p.erro}` : ""}`, cor: "#8A2E1F" };
  }
  if (p.entrega === "read") return { texto: "Lida", cor: "#1F5134" };
  if (p.entrega === "delivered") return { texto: "Entregue", cor: "#1F5134" };
  if (p.status) return { texto: "Enviada", cor: "#1F5134" };
  if (p.recusou) return { texto: "Pediu para sair: não envia", cor: "#5E5C52" };
  if (!p.recebe) return { texto: "Ainda não aceitou: não envia", cor: "#854F0B" };
  return saindo ? { texto: "Programada", cor: "#244C7A" } : { texto: "Pronta, mas o envio não está ativo", cor: "#854F0B" };
}

// Mostra o *negrito* do WhatsApp como negrito.
function Previa({ texto }) {
  const partes = texto.replace(/\{nome\}/g, "Marina").replace(/\{favorito\}/g, "Orangotango").split(/\*([^*\n]+)\*/g);
  return (
    <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {partes.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <React.Fragment key={i}>{p}</React.Fragment>))}
    </div>
  );
}

export default function CrmParabens({ permissoes }) {
  const editar = podeEditar(permissoes, "crm");
  const [cfgs, setCfgs] = useState(null); // { 1: linha do dia, 2: linha do mês }
  const [resumo, setResumo] = useState(null);
  const [form, setForm] = useState(null);
  const [salvo, setSalvo] = useState(null);
  const [perguntaLigada, setPerguntaLigada] = useState(true);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState(null); // { ok, texto }
  const [ocupado, setOcupado] = useState("");
  const [telTeste, setTelTeste] = useState("");

  // "comForm" só na abertura e depois de salvar: atualizar a situação não
  // pode apagar o que a pessoa está escrevendo.
  const carregar = useCallback(async (comForm) => {
    const [c, r, a] = await Promise.all([
      supabase.from("crm_parabens_config").select("*"),
      supabase.rpc("crm_parabens_resumo"),
      supabase.from("agente_config").select("*").eq("id", 1).maybeSingle(),
    ]);
    const e = c.error || r.error || a.error;
    const linhas = Object.fromEntries((c.data || []).map((l) => [l.id, l]));
    if (e || !linhas[1] || !linhas[2] || !r.data?.dia1) {
      setErro(!e || /does not exist|schema cache|Could not find/i.test(e.message)
        ? "Falta rodar a migração 296 no Supabase." : e.message);
      return;
    }
    setErro("");
    setCfgs(linhas);
    setResumo(r.data);
    setPerguntaLigada(!!a.data?.perguntar_consentimento);
    if (comForm) {
      const f = {
        publico: linhas[1].publico,
        limite: String(Number(linhas[1].limite_mes)).replace(".", ","),
        pergunta: a.data?.aceite_pergunta || "",
      };
      for (const id of [1, 2]) {
        f[id] = { ligado: linhas[id].ligado, hora: String(linhas[id].hora || "11:00").slice(0, 5), texto: linhas[id].texto };
      }
      setForm(f);
      setSalvo(f);
    }
  }, []);

  useEffect(() => { carregar(true); }, [carregar]);

  if (erro) return <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0 }} />{erro}</div>;
  if (!cfgs || !form || !resumo) return <div style={{ padding: 20, color: "#5E5C52" }}><Loader2 size={18} /> Carregando...</div>;

  const mudou = JSON.stringify(form) !== JSON.stringify(salvo);
  const limite = Number(form.limite.replace(/[^\d.,]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  const { dia1 } = resumo;
  const nomeMes = new Date(`${dia1.dia}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" });
  const pessoas = form.publico === "todos" ? dia1.todos : dia1.aceitaram;
  const custoDasDuas = pessoas * 2 * Number(resumo.custo_unit);
  const saindoDia = cfgs[1].ligado && !!cfgs[1].modelo_nome;

  const salvar = async () => {
    for (const m of MENSAGENS) {
      const f = form[m.id];
      if (!/^\d{2}:\d{2}$/.test(f.hora) || f.hora < "08:00" || f.hora > "20:00") {
        setMsg({ ok: false, texto: `${m.titulo}: escolha um horário entre 08:00 e 20:00.` }); return;
      }
      if (f.texto.trim().length < 20) { setMsg({ ok: false, texto: `${m.titulo}: o texto está curto demais.` }); return; }
    }
    if (form.limite.trim() === "" || !Number.isFinite(limite)) { setMsg({ ok: false, texto: "Confira o gasto máximo por mês." }); return; }
    if (form.pergunta.trim().length < 10) { setMsg({ ok: false, texto: "Escreva a pergunta do atendente virtual." }); return; }
    setOcupado("salvar");
    setMsg(null);
    const agora = new Date().toISOString();
    // a linha 1 vai primeiro: ela guarda quem recebe e o limite das duas
    const passos = [
      () => supabase.from("crm_parabens_config").update({
        ...form[1], texto: form[1].texto.trim(), limite_mes: limite, publico: form.publico, atualizado_em: agora,
      }).eq("id", 1),
      () => supabase.from("crm_parabens_config").update({
        ...form[2], texto: form[2].texto.trim(), atualizado_em: agora,
      }).eq("id", 2),
      () => supabase.from("agente_config").update({ aceite_pergunta: form.pergunta.trim(), atualizado_em: agora }).eq("id", 1),
    ];
    for (const passo of passos) {
      const { error } = await passo();
      if (error) { setOcupado(""); setMsg({ ok: false, texto: error.message }); return; }
    }
    setOcupado("");
    const esperando = MENSAGENS.some((m) => form[m.id].ligado && !cfgs[m.id].modelo_nome);
    setMsg({ ok: true, texto: esperando ? "Salvo. Só começa a sair quando a Meta aprovar o texto." : "Salvo." });
    carregar(true);
  };

  const chamar = async (acao, tipo, extra, aviso) => {
    setOcupado(`${acao}:${tipo}`);
    setMsg(null);
    const { data, error } = await supabase.functions.invoke("crm-campanhas", { body: { acao, tipo, ...extra } });
    setOcupado("");
    if (error) { setMsg({ ok: false, texto: await lerErroDaFuncao(error) }); return; }
    setMsg({ ok: true, texto: aviso(data) });
    carregar(false);
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <Numero valor={resumo.mes_total} rotulo="aniversariantes neste mês" />
        <Numero valor={pessoas} rotulo={`vão receber em ${nomeMes}, de ${dia1.total}`} destaque={!pessoas} />
        <Numero valor={`${resumo.base_aceitam} de ${resumo.base_total}`} rotulo="aceitaram, na base toda" />
        <Numero valor={brl(resumo.gasto_mes)} rotulo={`gasto no mês · ${brl(resumo.custo_unit)} por mensagem (estimativa)`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 14, alignItems: "start" }}>
        {MENSAGENS.map((m) => (
          <Mensagem key={m.id} m={m} cfg={cfgs[m.id]} form={form[m.id]} textoSalvo={salvo[m.id].texto}
            editar={editar} mudou={mudou} ocupado={ocupado} chamar={chamar} telTeste={telTeste} setTelTeste={setTelTeste}
            muda={(campo, valor) => setForm({ ...form, [m.id]: { ...form[m.id], [campo]: valor } })} />
        ))}
      </div>

      {resumo.ultimo_mes && (
        <div style={{ ...cardStyle, fontSize: 13.5 }}>
          <b>Último dia 1º ({new Date(`${resumo.ultimo_mes.dia}T12:00:00`).toLocaleDateString("pt-BR")}):</b>{" "}
          {resumo.ultimo_mes.enviados} enviadas, {resumo.ultimo_mes.chegaram} chegaram, {resumo.ultimo_mes.falhas} falharam.
        </div>
      )}

      <section style={cardStyle}>
        <div style={tituloSecao}>Quem recebe e quanto gastar</div>
        <div role="radiogroup" aria-label="Quem recebe" style={{ display: "grid", gap: 10 }}>
          {[
            { v: "todos", t: "Todos, menos quem pediu para sair", n: dia1.todos },
            { v: "aceitaram", t: "Só quem aceitou receber", n: dia1.aceitaram },
          ].map((o) => (
            <label key={o.v} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14, color: "#22231F" }}>
              <input type="radio" name="parab-publico" checked={form.publico === o.v} disabled={!editar}
                onChange={() => setForm({ ...form, publico: o.v })} style={{ marginTop: 3 }} />
              <span>{o.t}<span style={{ display: "block", fontSize: 12.5, color: "#5E5C52" }}>Em {nomeMes}: {o.n} de {dia1.total} pessoas.</span></span>
            </label>
          ))}
        </div>
        {form.publico === "todos" && (
          <div style={{ ...avisoStyle, marginTop: 10 }}><AlertTriangle size={16} style={{ flexShrink: 0 }} />
            Quem não autorizou pode denunciar a mensagem. Com muitas denúncias, a Meta limita ou bloqueia o número.
          </div>
        )}
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginTop: 14 }}>
          <div>
            <label htmlFor="parab-limite" style={rotulo}>Gasto máximo por mês (R$)</label>
            <input id="parab-limite" inputMode="decimal" value={form.limite} disabled={!editar}
              onChange={(e) => setForm({ ...form, limite: e.target.value })} style={{ ...inputStyle, width: 130 }} />
          </div>
          <div style={{ fontSize: 13, color: Number.isFinite(limite) && limite < custoDasDuas ? "#8A2E1F" : "#5E5C52", paddingBottom: 10 }}>
            As duas mensagens em {nomeMes}: cerca de <b>{brl(custoDasDuas)}</b>.
            {Number.isFinite(limite) && limite < custoDasDuas && " O limite não dá para todos: quem ficar de fora não recebe."}
          </div>
        </div>
      </section>

      <section style={cardStyle}>
        <div style={tituloSecao}>Pergunta do atendente virtual</div>
        <label htmlFor="parab-pergunta" style={rotulo}>O que ele pergunta no fim da conversa</label>
        <textarea id="parab-pergunta" rows={3} maxLength={300} value={form.pergunta} disabled={!editar}
          onChange={(e) => setForm({ ...form, pergunta: e.target.value })} style={{ ...inputStyle, width: "100%", lineHeight: 1.5, resize: "vertical" }} />
        <div style={{ fontSize: 12.5, color: "#5E5C52", marginTop: 4 }}>
          Sai uma vez por pessoa, quando ela agradece, diz que já pediu ou dá nota 3 ou mais. Nunca em reclamação. Quem responde SIM entra na lista, e ele pede o dia do aniversário se faltar.
        </div>
        {!perguntaLigada && (
          <div style={{ ...avisoStyle, marginTop: 10 }}><AlertTriangle size={16} style={{ flexShrink: 0 }} />
            A pergunta está desligada na aba Treinar o agente. Ligue lá para a lista crescer.
          </div>
        )}
      </section>

      {msg && <div role="status" style={{ fontSize: 13.5, fontWeight: 600, color: msg.ok ? "#1F5134" : "#8A2E1F" }}>{msg.texto}</div>}
      {editar && (
        <div>
          <button onClick={salvar} disabled={!!ocupado || !mudou} style={{ ...btnPrimary, opacity: ocupado || !mudou ? 0.5 : 1 }}>
            <Save size={14} /> {ocupado === "salvar" ? "Salvando..." : "Salvar"}
          </button>
        </div>
      )}

      <section style={cardStyle}>
        <div style={tituloSecao}>Mensagem do dia: hoje e próximos 7 dias</div>
        {resumo.proximos.length === 0 && <div style={{ fontSize: 13, color: "#5E5C52" }}>Ninguém faz aniversário nesses dias.</div>}
        {resumo.proximos.map((p) => {
          const s = situacao(p, saindoDia);
          return (
            <div key={`${p.id}-${p.dia}`} style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", justifyContent: "space-between", padding: "9px 0", borderTop: "1px solid #EFEADC", fontSize: 13.5 }}>
              <span><b>{nomeBonito(p.nome)}</b> · {textoDia(p.dia)}</span>
              <span style={{ color: s.cor, fontWeight: 600 }}>{s.texto}</span>
            </div>
          );
        })}
      </section>
    </div>
  );
}

// Uma das duas mensagens: ligar, horário, texto, aprovação da Meta e teste.
function Mensagem({ m, cfg, form, textoSalvo, editar, mudou, muda, ocupado, chamar, telTeste, setTelTeste }) {
  const aprovado = !!cfg.modelo_nome;
  const esteAprovado = aprovado && cfg.modelo_texto === textoSalvo;
  const esteNaMeta = cfg.novo_texto === textoSalvo ? cfg.novo_status : null;
  const fazendo = (acao) => ocupado === `${acao}:${m.tipo}`;
  const statusTexto = esteAprovado ? { texto: "Aprovado pela Meta", cor: "#1F5134" }
    : esteNaMeta === "pendente" ? { texto: "Esperando a Meta aprovar", cor: "#854F0B" }
    : esteNaMeta === "rejeitado" ? { texto: `Recusado pela Meta${cfg.novo_motivo ? ` (${cfg.novo_motivo})` : ""}`, cor: "#8A2E1F" }
    : { texto: "Ainda não foi mandado para a Meta", cor: "#5E5C52" };

  return (
    <section style={{ ...cardStyle, display: "grid", gap: 14 }}>
      <div style={{ ...tituloSecao, marginBottom: 0 }}>{m.titulo}</div>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14, color: "#22231F" }}>
        <input type="checkbox" checked={form.ligado} disabled={!editar}
          onChange={(e) => muda("ligado", e.target.checked)} style={{ marginTop: 3 }} />
        <span>{m.ligar}<span style={{ display: "block", fontSize: 12.5, color: "#5E5C52" }}>{m.ajuda}</span></span>
      </label>
      <div>
        <label htmlFor={`parab-hora-${m.id}`} style={rotulo}>Horário do envio</label>
        <input id={`parab-hora-${m.id}`} type="time" min="08:00" max="20:00" value={form.hora} disabled={!editar}
          onChange={(e) => muda("hora", e.target.value)} style={{ ...inputStyle, width: 130 }} />
      </div>
      <div>
        <label htmlFor={`parab-texto-${m.id}`} style={rotulo}>Texto que o cliente recebe</label>
        <textarea id={`parab-texto-${m.id}`} rows={8} maxLength={900} value={form.texto} disabled={!editar}
          onChange={(e) => muda("texto", e.target.value)} style={{ ...inputStyle, width: "100%", lineHeight: 1.5, resize: "vertical" }} />
        <div style={{ fontSize: 12.5, color: "#5E5C52", marginTop: 4 }}>{"{nome}"} vira o primeiro nome do cliente.</div>
      </div>
      <div>
        <div style={rotulo}>Como chega no celular</div>
        <div style={{ background: "#E3EBDD", borderRadius: 10, padding: 12 }}>
          <div style={{ background: "#FFFFFF", borderRadius: "4px 12px 12px 12px", padding: "10px 12px", fontSize: 14, lineHeight: 1.45, color: "#22231F" }}>
            <Previa texto={form.texto} />
          </div>
          <div style={botaoZap}>Ver cardápio</div>
          <div style={botaoZap}>Não quero mais promoções</div>
        </div>
      </div>

      <div style={{ background: "#F7F4EC", borderRadius: 10, padding: 12, display: "grid", gap: 8, fontSize: 13, color: "#22231F" }}>
        <div><b>Texto salvo:</b> <span style={{ color: statusTexto.cor, fontWeight: 700 }}>{statusTexto.texto}</span></div>
        {aprovado && !esteAprovado && <div>Enquanto isso, continua saindo o texto anterior, que já foi aprovado.</div>}
        {editar && mudou && <div style={{ color: "#5E5C52" }}>Salve antes de mandar para a Meta ou testar.</div>}
        {editar && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            {!esteAprovado && esteNaMeta !== "pendente" && (
              <button disabled={!!ocupado || mudou} style={{ ...btnSecondary, opacity: ocupado || mudou ? 0.5 : 1 }}
                onClick={() => chamar("parabens_modelo", m.tipo, {}, (d) => (d?.status === "aprovado"
                  ? "A Meta já aprovou o texto." : d?.status === "rejeitado" ? "A Meta recusou o texto."
                  : "Texto enviado. O painel confere a aprovação sozinho."))}>
                <Send size={14} /> {fazendo("parabens_modelo") ? "Mandando..." : "Mandar para a Meta aprovar"}
              </button>
            )}
            {cfg.novo_status === "pendente" && (
              <button disabled={!!ocupado} style={btnSecondary}
                onClick={() => chamar("parabens_status", m.tipo, {}, (d) => (d?.status === "aprovado"
                  ? "Aprovado pela Meta." : d?.status === "rejeitado" ? "A Meta recusou o texto." : "Ainda esperando a Meta."))}>
                <CheckCircle2 size={14} /> {fazendo("parabens_status") ? "Conferindo..." : "Conferir aprovação"}
              </button>
            )}
            {aprovado && (
              <>
                <div>
                  <label htmlFor={`parab-tel-${m.id}`} style={rotulo}>Seu celular com DDD</label>
                  <input id={`parab-tel-${m.id}`} inputMode="tel" value={telTeste} placeholder="64 99999-0000"
                    onChange={(e) => setTelTeste(e.target.value)} style={{ ...inputStyle, width: 160 }} />
                </div>
                <button disabled={!!ocupado || !telTeste.trim()} style={{ ...btnSecondary, opacity: ocupado || !telTeste.trim() ? 0.5 : 1 }}
                  onClick={() => chamar("parabens_teste", m.tipo, { telefone: telTeste }, () =>
                    "A Meta aceitou o teste. Confira se chegou no celular.")}>
                  <Send size={14} /> {fazendo("parabens_teste") ? "Mandando..." : "Enviar teste"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Numero({ valor, rotulo: texto, destaque }) {
  return (
    <div style={{ ...cardStyle, ...(destaque ? { background: "#FBF3D9", borderColor: "#E8D48A" } : {}) }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: "#22231F" }}>{valor}</div>
      <div style={{ fontSize: 12.5, color: "#5E5C52", marginTop: 2, lineHeight: 1.3 }}>{texto}</div>
    </div>
  );
}

const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const tituloSecao = { fontWeight: 800, fontSize: 14, color: "#22231F", marginBottom: 10 };
const rotulo = { display: "block", fontSize: 12, fontWeight: 700, color: "#5E5C52", marginBottom: 6 };
const inputStyle = {
  padding: "9px 10px", borderRadius: 8, border: "1px solid #CFC8B4", boxSizing: "border-box",
  fontSize: 14, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit",
};
const btnPrimary = {
  display: "flex", alignItems: "center", gap: 6, background: "#1F5134", color: "#FFFFFF", border: "1px solid #1F5134",
  borderRadius: 8, padding: "8px 16px", fontSize: 13.5, fontWeight: 700, cursor: "pointer", minHeight: 42,
};
const btnSecondary = {
  display: "flex", alignItems: "center", gap: 6, background: "#FFFFFF", color: "#22231F",
  border: "1px solid #E8E2D2", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", minHeight: 40,
};
const botaoZap = {
  background: "#FFFFFF", borderRadius: 8, padding: "8px 10px", marginTop: 4, textAlign: "center",
  fontSize: 13, fontWeight: 600, color: "#1F5134",
};
const avisoStyle = {
  display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
  color: "#6B5A10", borderRadius: 10, padding: 12, fontSize: 13,
};

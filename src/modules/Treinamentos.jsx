// ===== src/modules/Treinamentos.jsx =====
//
// Módulo Treinamentos, visão da gestão.
//   Equipe   → quem fez, a nota, quem falta e o link pelo WhatsApp
//   Treinos  → fazer qualquer treino, para revisar (não grava nota)
//   Regras   → trava da escala, lembrete no ponto e pedir para refazer
//
// O setor de cada um vem de Gente e Gestão › Pessoas. O celular da equipe
// usa o TreinoPublico. Banco: migração 292.
import React, { useState, useEffect, useCallback } from "react";
import { ChevronLeft, Loader2, MessageCircle, Settings2, UserPlus } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";
import { TREINOS, nomeTreino } from "../lib/treinos";
import TreinoJogo from "./TreinoJogo";
import { turnosDoDia } from "./PrevisaoEscala";

const ABAS = [["equipe", "Equipe"], ["treinos", "Treinos"], ["regras", "Regras"]];
const SIT = { nao: ["Não fez", "#FBD6D0", "#7A1A16"], refazer: ["Falta passar", "#FFE7AC", "#5F4300"], ok: ["Aprovado", "#D9F0DD", "#14492D"] };
const CARGO = { limpeza: "Limpeza", interno: "Equipe interna" };
const VINCULO = { registrado: "registrado", diarista: "diarista", freela: "freela" };
const p2 = (n) => String(n).padStart(2, "0");
// A noite vale pelo dia em que abriu: antes das 5h ainda é ontem.
function noiteDeHoje() { const d = new Date(); d.setHours(d.getHours() - 5); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
const dataCurta = (t) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
const linkDe = (a) => `${window.location.origin}/#treino/${a.token}`;
// Uma pessoa com vários treinos vale pela pior situação.
const situacaoDe = (a) => (!a.treinos.length ? null : a.treinos.every((t) => t.situacao === "ok") ? "ok" : a.treinos.every((t) => t.situacao === "nao") ? "nao" : "refazer");
function whatsappDe(a) {
  let n = String(a.telefone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10 || n.length === 11) n = `55${n}`;
  const quais = a.treinos.filter((t) => t.situacao !== "ok").map((t) => nomeTreino(t.treino).toLowerCase());
  const texto = `Oi, ${a.nome.split(" ")[0]}! Seu treino do Mr. Kong (${quais.join(" e ")}) está pronto. Leva uns 10 minutos e é obrigatório. É só abrir: ${linkDe(a)}`;
  return `https://wa.me/${n.length >= 12 ? n : ""}?text=${encodeURIComponent(texto)}`;
}

export default function Treinamentos({ perfil, permissoes, abaInicial, onAba, onVoltar }) {
  const editar = podeEditar(permissoes, "treinamentos");
  const admin = !!perfil?.is_admin;
  const [aba, setAbaInterna] = useState(ABAS.some(([k]) => k === abaInicial) ? abaInicial : "equipe");
  const setAba = (a) => { setAbaInterna(a); if (onAba) onAba(a, null); };
  const [equipe, setEquipe] = useState(null);
  const [hoje, setHoje] = useState([]);
  const [erro, setErro] = useState("");
  const [teste, setTeste] = useState(null);      // treino aberto para revisar
  const [notas, setNotas] = useState({});        // notas do teste, só na memória

  const carregar = useCallback(async () => {
    setErro("");
    const { data, error } = await supabase.rpc("treino_equipe");
    if (error) { setErro(/treino_equipe|schema cache/.test(error.message) ? "Falta rodar a migração 292 no Supabase." : error.message); setEquipe([]); return; }
    setEquipe(data);
    // Quem está na previsão de hoje, com a mesma conta da Previsão de escala.
    const dia = noiteDeHoje();
    const [rp, rprev, raj, rcal] = await Promise.all([
      supabase.from("pessoas").select("id, nome, papel, tipo_contrato, jornada_entrada, jornada_intervalo_inicio, jornada_intervalo_fim, jornada_saida, domingo_quinzenal, acordo_intervalo_reduzido").eq("ativo", true),
      supabase.from("previsoes_escala").select("*").eq("dia", dia),
      supabase.from("escala_jornada").select("*").eq("dia", dia),
      supabase.from("calendario_casa").select("*").eq("dia", dia),
    ]);
    if (rp.error || rprev.error) { setHoje([]); return; }
    const turnos = turnosDoDia(dia, rp.data,
      Object.fromEntries(rprev.data.map((r) => [`${r.pessoa_id}|${dia}`, r])),
      Object.fromEntries((raj.data || []).map((r) => [`${r.pessoa_id}|${dia}`, r])),
      Object.fromEntries((rcal.data || []).map((c) => [c.dia, c])));
    const { data: esc } = await supabase.rpc("treino_escala", { p_de: dia, p_ate: dia });
    const ok = new Set(esc?.aprovados || []);
    setHoje(turnos.filter((t) => TREINOS[t.papel] && !ok.has(`${t.p.id}|${t.papel}`)));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const chamar = async (nome, args) => {
    setErro("");
    const { error } = await supabase.rpc(nome, args);
    if (error) { setErro(error.message); return false; }
    await carregar();
    return true;
  };

  if (teste) {
    const n = notas[teste] || {};
    return (
      <TreinoJogo key={teste} treino={teste} notas={n} revisar aoSair={() => setTeste(null)} rotuloSair="Voltar aos treinos"
        aoTerminar={async (fase, acertos) => {
          const nota = Math.round((acertos / TREINOS[teste].f[fase].qs.length) * 100);
          setNotas((x) => ({ ...x, [teste]: { ...x[teste], [fase]: Math.max(nota, x[teste]?.[fase] || 0) } }));
          return { nota };
        }} />
    );
  }

  return (
    <div style={pagina}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <button onClick={onVoltar} style={botaoIcone} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <div style={{ fontWeight: 800, fontSize: 17 }}>Treinamentos</div>
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
          {ABAS.map(([k, n]) => (
            <button key={k} onClick={() => setAba(k)} aria-current={aba === k ? "page" : undefined}
              style={{ ...botao, ...(aba === k ? { background: "#C72B2E", borderColor: "#C72B2E", color: "#FFFFFF" } : {}) }}>{n}</button>
          ))}
        </div>
        {erro && <div role="alert" style={alerta}>{erro}</div>}
        {aba === "equipe" && (equipe == null
          ? <div style={{ ...cartao, display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={16} /> Carregando…</div>
          : <Equipe equipe={equipe} hoje={hoje} editar={editar} chamar={chamar} />)}
        {aba === "treinos" && (
          <>
            <p style={{ margin: "0 0 14px" }}>Toque em um setor para fazer o treino como a equipe faria. Aqui todas as fases estão liberadas, e a sua nota não é gravada.</p>
            <div className="cards-grid">
              {Object.entries(TREINOS).map(([k, t]) => (
                <button key={k} onClick={() => setTeste(k)} style={{ ...cartao, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", display: "grid", gridTemplateColumns: "72px minmax(0,1fr)", gap: 12, alignItems: "center" }}>
                  <span dangerouslySetInnerHTML={{ __html: t.d }} />
                  <span><b style={{ fontSize: 16 }}>{t.n}</b><br /><span style={pequeno}>{t.s}</span><br />
                    <span style={pequeno}>{t.f.length} fases, {t.f.reduce((a, f) => a + f.qs.length, 0)} perguntas</span></span>
                </button>
              ))}
            </div>
          </>
        )}
        {aba === "regras" && <Regras admin={admin} chamar={chamar} setErro={setErro} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Equipe({ equipe, hoje, editar, chamar }) {
  const [setor, setSetor] = useState("");
  const [sit, setSit] = useState("");
  const [aberto, setAberto] = useState(null);
  const [incluindo, setIncluindo] = useState(false);
  const com = equipe.filter((a) => a.treinos.length);
  const conta = (s) => com.filter((a) => situacaoDe(a) === s).length;
  const ordem = { nao: 0, refazer: 1, ok: 2, null: 3 };
  const lista = equipe
    .filter((a) => (!setor || a.treinos.some((t) => t.treino === setor)) && (!sit || situacaoDe(a) === sit))
    .sort((a, b) => ordem[situacaoDe(a)] - ordem[situacaoDe(b)] || a.nome.localeCompare(b.nome, "pt-BR"));
  const pct = (n) => `${com.length ? (n / com.length) * 100 : 0}%`;

  return (
    <>
      <div style={{ ...cartao, display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: 16, alignItems: "center" }}>
        <strong style={{ fontSize: 38, lineHeight: 1 }}>{conta("ok")}/{com.length}</strong>
        <div>
          <b>em dia com o treino</b>
          <div style={{ height: 10, borderRadius: 8, background: "#EFE5D3", overflow: "hidden", display: "flex", margin: "8px 0" }}>
            <i style={{ width: pct(conta("ok")), background: "#1F6B45" }} /><i style={{ width: pct(conta("refazer")), background: "#FFC23D" }} />
          </div>
          <span style={pequeno}>{conta("refazer")} com fase para passar, {conta("nao")} ainda não {conta("nao") === 1 ? "fez" : "fizeram"}</span>
        </div>
      </div>
      {hoje.length > 0 && (
        <div style={{ ...alerta, marginTop: 12 }}>
          <b>{hoje.length === 1 ? "1 pessoa está na escala de hoje sem o treino" : `${hoje.length} pessoas estão na escala de hoje sem o treino`}</b><br />
          {hoje.map((t) => `${t.p.nome.split(" ").slice(0, 2).join(" ")} (${nomeTreino(t.papel).toLowerCase()})`).join(", ")}
        </div>
      )}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "16px 0 10px" }}>
        <label style={rotulo}>Treino
          <select id="tr-setor" value={setor} onChange={(e) => setSetor(e.target.value)} style={campo}><option value="">Todos</option>{Object.keys(TREINOS).map((k) => <option key={k} value={k}>{nomeTreino(k)}</option>)}</select></label>
        <label style={rotulo}>Situação
          <select id="tr-sit" value={sit} onChange={(e) => setSit(e.target.value)} style={campo}><option value="">Todas</option>{Object.entries(SIT).map(([k, s]) => <option key={k} value={k}>{s[0]}</option>)}</select></label>
      </div>
      <div style={{ ...cartao, paddingTop: 4, paddingBottom: 4 }}>
        {lista.map((a, i) => {
          const s = situacaoDe(a);
          return (
            <div key={a.aluno_id} style={{ padding: "12px 0", borderTop: i ? "1px solid #E9DFCE" : 0 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 190px" }}>
                  <b>{a.nome}</b> <span style={pequeno}>{a.pessoa_id ? VINCULO[a.vinculo] || "" : "só treino"}</span>
                  {!a.treinos.length && <div style={pequeno}>{CARGO[a.papel] || a.papel}: setor sem treino</div>}
                  {a.treinos.map((t) => (
                    <div key={t.treino} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4, fontSize: 14 }}>
                      <span>{nomeTreino(t.treino)}</span>
                      <span style={{ background: SIT[t.situacao][1], color: SIT[t.situacao][2], borderRadius: 7, padding: "2px 8px", fontSize: 12.5, fontWeight: 700 }}>
                        {t.situacao === "ok" ? `${t.nota}%` : t.situacao === "refazer" ? `${t.feitas} de ${t.fases} fases` : SIT.nao[0]}</span>
                      {t.feito_em && <span style={pequeno}>{dataCurta(t.feito_em)}, {t.tentativas} {t.tentativas === 1 ? "tentativa" : "tentativas"}</span>}
                    </div>
                  ))}
                </div>
                {editar && (
                  <div style={{ display: "flex", gap: 6 }}>
                    {s && s !== "ok" && <a href={whatsappDe(a)} target="_blank" rel="noreferrer" style={{ ...botao, textDecoration: "none" }}><MessageCircle size={16} /> Enviar link</a>}
                    <button onClick={() => setAberto(aberto === a.aluno_id ? null : a.aluno_id)} style={{ ...botao, padding: "0 12px" }} aria-expanded={aberto === a.aluno_id} aria-label={`Ajustar treinos de ${a.nome}`}><Settings2 size={16} /></button>
                  </div>
                )}
              </div>
              {aberto === a.aluno_id && <Ajustes a={a} chamar={chamar} fechar={() => setAberto(null)} />}
            </div>
          );
        })}
        {!lista.length && <div style={{ padding: "12px 0" }}>Ninguém nesta situação.</div>}
      </div>
      {editar && (
        <div style={{ marginTop: 12 }}>
          {incluindo ? <Incluir chamar={chamar} fechar={() => setIncluindo(false)} />
            : <button onClick={() => setIncluindo(true)} style={botao}><UserPlus size={16} /> Incluir motoboy ou alguém de fora</button>}
        </div>
      )}
      <p style={{ ...pequeno, marginTop: 12 }}>A equipe e o setor vêm de Gente e Gestão › Pessoas. Pessoa nova entra aqui sozinha.</p>
    </>
  );
}

function Ajustes({ a, chamar, fechar }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => { try { await navigator.clipboard.writeText(linkDe(a)); setCopiado(true); } catch { window.prompt("Copie o link:", linkDe(a)); } };
  return (
    <div style={{ marginTop: 10, padding: 12, background: "#FBF6EC", border: "1px solid #E9DFCE", borderRadius: 10 }}>
      <b style={{ fontSize: 14 }}>Treinos de {a.nome.split(" ")[0]}</b>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0 12px" }}>
        {Object.keys(TREINOS).map((k) => {
          const doSetor = a.papel === k, tem = a.treinos.some((t) => t.treino === k);
          return <button key={k} disabled={doSetor} aria-pressed={tem} title={doSetor ? "Vem do setor no cadastro" : ""} onClick={() => chamar("treino_atribuir", { p_aluno: a.aluno_id, p_treino: k, p_ligar: !tem })}
            style={{ ...botao, minHeight: 40, padding: "0 12px", ...(tem ? { background: "#231A18", borderColor: "#231A18", color: "#FFFFFF" } : {}), cursor: doSetor ? "default" : "pointer" }}>{nomeTreino(k)}{doSetor ? " (setor)" : ""}</button>;
        })}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button onClick={copiar} style={botao}>{copiado ? "Link copiado" : "Copiar link"}</button>
        <button style={botao} onClick={async () => { if (window.confirm(`Trocar o link de ${a.nome}? O antigo para de funcionar. As notas continuam.`)) { setCopiado(false); await chamar("treino_novo_link", { p_aluno: a.aluno_id }); } }}>Trocar link</button>
        {!a.pessoa_id && <button style={{ ...botao, color: "#8E2420" }} onClick={async () => { if (window.confirm(`Tirar ${a.nome} dos treinamentos?`) && await chamar("treino_tirar", { p_aluno: a.aluno_id })) fechar(); }}>Tirar da lista</button>}
      </div>
    </div>
  );
}

function Incluir({ chamar, fechar }) {
  const [f, setF] = useState({ nome: "", telefone: "", treino: "delivery" });
  const salvar = async (e) => { e.preventDefault(); if (await chamar("treino_incluir", { p_nome: f.nome, p_telefone: f.telefone, p_treino: f.treino })) fechar(); };
  return (
    <form onSubmit={salvar} style={cartao}>
      <b>Incluir só para o treino</b>
      <p style={{ ...pequeno, margin: "2px 0 10px" }}>Para quem não está em Pessoas. Não entra na escala nem na folha.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <label style={rotulo}>Nome<input id="tr-nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} style={campo} /></label>
        <label style={rotulo}>WhatsApp<input id="tr-fone" type="tel" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} style={campo} /></label>
        <label style={rotulo}>Treino<select id="tr-treino" value={f.treino} onChange={(e) => setF({ ...f, treino: e.target.value })} style={campo}>{Object.keys(TREINOS).map((k) => <option key={k} value={k}>{nomeTreino(k)}</option>)}</select></label>
      </div>
      <div style={{ display: "flex", gap: 6 }}><button type="submit" style={{ ...botao, background: "#231A18", borderColor: "#231A18", color: "#FFFFFF" }}>Incluir</button><button type="button" onClick={fechar} style={botao}>Cancelar</button></div>
    </form>
  );
}

// ---------------------------------------------------------------------------
const REGRAS = [
  ["exigir_escala", "Só entra na escala quem está aprovado", "Na Previsão de escala, quem não passou no treino da função fica travado. A gerente pode liberar uma noite, escrevendo o motivo. Ligue quando a maior parte da equipe já tiver feito."],
  ["lembrar_ponto", "Lembrar do treino ao bater o ponto", "A batida é sempre registrada. Depois dela, a tela avisa quem tem treino pendente."],
];
function Regras({ admin, chamar, setErro }) {
  const [regras, setRegras] = useState(null);
  const [treino, setTreino] = useState("garcom");
  const [fase, setFase] = useState(0);
  const [feito, setFeito] = useState("");
  const ler = useCallback(async () => {
    const { data, error } = await supabase.rpc("treino_regras");
    if (error) setErro(error.message); else setRegras(data);
  }, [setErro]);
  useEffect(() => { ler(); }, [ler]);
  const refazer = async () => {
    const nome = `${nomeTreino(treino)}, fase “${TREINOS[treino].f[fase].n}”`;
    if (!window.confirm(`Pedir para todos refazerem ${nome}? A nota atual dessa fase deixa de valer.`)) return;
    if (await chamar("treino_refazer", { p_treino: treino, p_fase: fase })) setFeito(`Pronto. ${nome} voltou a ficar pendente.`);
  };
  return (
    <>
      <div style={cartao}>
        {REGRAS.map(([k, a, b], i) => {
          const on = !!regras?.[k];
          return (
            <div key={k} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 12, alignItems: "center", padding: "12px 0", borderTop: i ? "1px solid #E9DFCE" : 0 }}>
              <div><b id={`regra-${k}`}>{a}</b><div style={pequeno}>{b}</div></div>
              <button role="switch" aria-checked={on} aria-labelledby={`regra-${k}`} disabled={!admin || !regras} onClick={async () => { if (await chamar("treino_mudar_regra", { p_regra: k, p_ligar: !on })) ler(); }}
                style={{ width: 58, height: 34, borderRadius: 20, border: 0, position: "relative", cursor: admin ? "pointer" : "default", background: on ? "#1F6B45" : "#CFC3AE", opacity: admin ? 1 : 0.6 }}>
                <span style={{ position: "absolute", top: 4, left: on ? 28 : 4, width: 26, height: 26, borderRadius: "50%", background: "#FFFFFF" }} /></button>
            </div>
          );
        })}
        {!admin && <p style={{ ...pequeno, margin: "6px 0 0" }}>Só o administrador muda as regras.</p>}
      </div>
      {admin && (
        <div style={{ ...cartao, marginTop: 14 }}>
          <b>Mudou alguma coisa? Peça para refazer a fase</b>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "10px 0 12px" }}>
            <label style={rotulo}>Treino<select id="rf-treino" value={treino} onChange={(e) => { setTreino(e.target.value); setFase(0); setFeito(""); }} style={campo}>{Object.keys(TREINOS).map((k) => <option key={k} value={k}>{nomeTreino(k)}</option>)}</select></label>
            <label style={rotulo}>Fase<select id="rf-fase" value={fase} onChange={(e) => { setFase(Number(e.target.value)); setFeito(""); }} style={campo}>{TREINOS[treino].f.map((x, i) => <option key={i} value={i}>{x.n}</option>)}</select></label>
          </div>
          <button onClick={refazer} style={botao}>Pedir para refazer</button>
          {feito && <p role="status" style={{ margin: "10px 0 0" }}>{feito}</p>}
        </div>
      )}
      <div style={{ ...cartao, marginTop: 14 }}><b>Como a nota funciona</b>
        <p style={{ margin: "6px 0 0" }}>Passa quem acerta 70% em cada fase, contando o acerto de primeira. A pessoa pode refazer quantas vezes quiser, e fica guardada a melhor nota.</p></div>
    </>
  );
}

const pagina = { fontFamily: "'Inter', system-ui, sans-serif", fontSize: 15, lineHeight: 1.5, color: "#231A18", background: "#FBF6EC", padding: 20, minHeight: "100vh", boxSizing: "border-box" };
const cartao = { background: "#FFFFFF", border: "1px solid #E9DFCE", borderRadius: 12, padding: 14, boxSizing: "border-box" };
const pequeno = { fontSize: 13, color: "#6E6458" };
const alerta = { background: "#FDECEB", border: "1px solid #E9A9A5", color: "#7A1A16", borderRadius: 12, padding: "12px 14px", marginBottom: 12 };
const botao = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, padding: "0 14px", borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#E9DFCE", background: "#FFFFFF", color: "#231A18", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const botaoIcone = { ...botao, width: 44, padding: 0 };
const rotulo = { flex: "1 1 170px", minWidth: 0, fontSize: 13, fontWeight: 600 };
const campo = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, marginTop: 4, padding: "0 12px", borderRadius: 8, border: "1px solid #E9DFCE", background: "#FFFFFF", color: "#231A18", fontSize: 16, fontFamily: "inherit" };

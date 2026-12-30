// ===== src/modules/Treinamentos.jsx =====
//
// Módulo Treinamentos, visão da gestão.
//   Equipe   → faixa, nota, quem falta, prova prática e link pelo WhatsApp
//   Semana   → o assunto da semana, para falar na roda, e quem ainda não fez
//   Treinos  → fazer qualquer treino, para revisar (não grava nota)
//   Regras   → faixas, trava da escala, lembrete e pedir para refazer
//   Carreira → o caminho da equipe até a gerência
//
// O setor de cada um vem de Gente e Gestão › Pessoas. O celular da equipe
// usa o TreinoPublico. Banco: migrações
// 292 e 294.
import React, { useState, useEffect, useCallback } from "react";
import { ChevronLeft, Loader2, MessageCircle, Settings2, UserPlus } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";
import { TREINOS, nomeTreino } from "../lib/treinos";
import { FX, ORDEM, DIZ, SUBIR, laco, treinoDe, itensDaProva } from "../lib/faixas";
import { AULAS } from "../lib/aulas";
import TreinoJogo, { CSS } from "./TreinoJogo";
import AulaDia, { ListaAulas } from "./AulaDia";
import { Degraus } from "./TreinoPublico";
import { turnosDoDia } from "./PrevisaoEscala";

const ABAS = [["equipe", "Equipe"], ["semana", "Semana"], ["treinos", "Treinos"], ["regras", "Regras"], ["carreira", "Plano de carreira"]];
const SIT = { nao: ["Não fez", "#FBD6D0", "#7A1A16"], refazer: ["Falta passar", "#FFE7AC", "#5F4300"], ok: ["Aprovado", "#D9F0DD", "#14492D"] };
const CARGO = { limpeza: "Limpeza", interno: "Equipe interna" };
const VINCULO = { registrado: "registrado", diarista: "diarista", freela: "freela" };
const p2 = (n) => String(n).padStart(2, "0");
// A noite vale pelo dia em que abriu: antes das 5h ainda é ontem.
function noiteDeHoje() { const d = new Date(); d.setHours(d.getHours() - 5); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
const dataCurta = (t) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
// Sem a migração 301 o banco não diz quem está ativo: vale todo mundo.
const estaAtivo = (a) => a.ativo !== false;
const diaMes = (d) => String(d).split("-").reverse().slice(0, 2).join("/");
const linkDe = (a) => `${window.location.origin}/#treino/${a.token}`;
// Uma pessoa com vários treinos vale pela pior situação.
// Os setores extras da liderança são opcionais e não contam aqui.
const obrigatorios = (a) => a.treinos.filter((t) => !t.opcional);
const situacaoDe = (a) => { const l = obrigatorios(a); return !l.length ? null : l.every((t) => t.situacao === "ok") ? "ok" : l.every((t) => t.situacao === "nao") ? "nao" : "refazer"; };
const principalDe = (a) => a.treinos.find((t) => t.principal) || null;
const Laco = ({ f }) => <span style={{ flex: "none", lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: laco(f) }} />;
const cargoDe = (a) => (a.lider === "subgerente" ? "Subgerente" : nomeTreino(principalDe(a)?.treino));
// O que falta para a próxima faixa, em palavras.
function faltaDe(t) {
  if (!t || !t.existe) return [];
  const m = t.meta - t.meses, b = (t.bons_meta || 0) - (t.bons || 0);
  return [!t.treino_ok && "fazer o treino da faixa", !t.prova_ok && "prova prática", m > 0 && `${m} ${m === 1 ? "mês" : "meses"} de treinamento`,
    t.setores != null && t.setores < t.setores_total && `treino de ${t.setores_total - t.setores} ${t.setores_total - t.setores === 1 ? "setor" : "setores"}`,
    b > 0 && `${b} ${b === 1 ? "mês" : "meses"} com as metas batidas`, !t.em_dia && "treino da semana em dia"].filter(Boolean);
}
const esperaProva = (a) => { const t = principalDe(a); return !!(t && t.existe && t.treino_ok && !t.prova_ok); };
function whatsappDe(a) {
  let n = String(a.telefone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10 || n.length === 11) n = `55${n}`;
  const quais = obrigatorios(a).filter((t) => t.situacao !== "ok").map((t) => nomeTreino(t.treino).toLowerCase());
  const t = principalDe(a);
  const oque = quais.length ? `Seu treino do Mr. Kong (${quais.join(" e ")}) está pronto. Leva uns 10 minutos e é obrigatório.`
    : t?.existe && !t.treino_ok ? `Você já é faixa ${FX[ORDEM[t.faixa]][0].toLowerCase()}! O treino da faixa ${t.alvo} está liberado.`
      : !a.semana ? "O treino da semana está no ar. São 3 perguntas rápidas." : "Veja a sua faixa e o que falta para a próxima.";
  const texto = `Oi, ${a.nome.split(" ")[0]}! ${oque} É só abrir: ${linkDe(a)}`;
  return `https://wa.me/${n.length >= 12 ? n : ""}?text=${encodeURIComponent(texto)}`;
}

export default function Treinamentos({ perfil, permissoes, abaInicial, onAba, onVoltar }) {
  const editar = podeEditar(permissoes, "treinamentos");
  const admin = !!perfil?.is_admin;
  const [aba, setAbaInterna] = useState(ABAS.some(([k]) => k === abaInicial) ? abaInicial : "equipe");
  const setAba = (a) => { setAbaInterna(a); if (onAba) onAba(a, null); };
  const [equipe, setEquipe] = useState(null);
  const [hoje, setHoje] = useState([]);
  const [aulas, setAulas] = useState({});        // aula diária, por aluno
  const [verAula, setVerAula] = useState(null);  // -1 = a lista; 0 a 23 = uma aula
  const [erro, setErro] = useState("");
  const [teste, setTeste] = useState(null);      // treino aberto para revisar
  const [notas, setNotas] = useState({});        // notas do teste, só na memória

  const carregar = useCallback(async () => {
    setErro("");
    const { data, error } = await supabase.rpc("treino_equipe");
    if (error) { setErro(/treino_equipe|schema cache/.test(error.message) ? "Falta rodar as migrações 292, 294, 301 e 302 no Supabase." : error.message); setEquipe([]); return; }
    setEquipe(data);
    supabase.rpc("treino_aulas_equipe").then(({ data: l }) => setAulas(Object.fromEntries((l || []).map((x) => [x.aluno_id, x]))));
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

  if (verAula != null) {
    return (
      <div className="tk" lang="pt-BR"><style>{CSS}</style><div className="tk-meio">
        {verAula < 0
          ? <><div className="top"><h1 style={{ fontSize: 30 }}>Aula diária da liderança</h1><button className="ghost" onClick={() => setVerAula(null)}>Voltar</button></div><ListaAulas abrir={setVerAula} /></>
          : <AulaDia key={verAula} n={verAula} revisar aoSair={() => setVerAula(-1)} />}
      </div></div>
    );
  }
  if (teste) {
    const n = notas[teste] || {};
    return (
      <TreinoJogo key={teste} treino={teste} notas={n} revisar aoSair={() => setTeste(null)} rotuloSair="Voltar aos treinos"
        aoTerminar={async (fase, acertos) => {
          const nota = Math.round((acertos / treinoDe(teste).f[fase].qs.length) * 100);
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
          : <Equipe equipe={equipe} hoje={hoje} editar={editar} admin={admin} chamar={chamar} aulas={aulas} />)}
        {aba === "semana" && <Semana equipe={(equipe || []).filter(estaAtivo)} setErro={setErro} />}
        {aba === "carreira" && <div style={{ maxWidth: 640 }}><p style={{ margin: 0 }}>O caminho de quem quer crescer. A equipe vê esta mesma tela no celular.</p><Degraus onde={-1} /></div>}
        {aba === "treinos" && (
          <>
            <p style={{ margin: "0 0 14px" }}>Toque em um setor para fazer o treino como a equipe faria. Aqui todas as fases estão liberadas, e a sua nota não é gravada.</p>
            <button onClick={() => setVerAula(-1)} style={{ ...cartao, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", width: "100%", marginBottom: 12 }}>
              <b style={{ fontSize: 16 }}>Aula diária da liderança</b><br /><span style={pequeno}>{AULAS.length} aulas de 10 a 15 minutos, uma por dia, em 4 semanas. Toque para ver.</span></button>
            <div className="cards-grid">
              {[...Object.entries(TREINOS), ...Object.entries(SUBIR)].map(([k, t]) => (
                <button key={k} onClick={() => setTeste(k)} style={{ ...cartao, font: "inherit", color: "inherit", textAlign: "left", cursor: "pointer", display: "grid", gridTemplateColumns: "72px minmax(0,1fr)", gap: 12, alignItems: "center" }}>
                  <span dangerouslySetInnerHTML={{ __html: t.d }} />
                  <span><b style={{ fontSize: 16 }}>{t.n}</b><br /><span style={pequeno}>{t.s}</span><br />
                    <span style={pequeno}>{t.f.length} {t.f.length === 1 ? "fase" : "fases"}, {t.f.reduce((a, f) => a + f.qs.length, 0)} perguntas</span></span>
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
function Equipe({ equipe, hoje, editar, admin, chamar, aulas }) {
  const [setor, setSetor] = useState("");
  const [sit, setSit] = useState("");
  const [quem, setQuem] = useState("faltam");    // faltam | ativos | parados
  const [aberto, setAberto] = useState(null);
  const [incluindo, setIncluindo] = useState(false);
  const [prova, setProva] = useState(null);     // pessoa na prova prática
  const [aviso, setAviso] = useState("");
  const ativos = equipe.filter(estaAtivo), parados = equipe.filter((a) => !estaAtivo(a));
  const com = ativos.filter((a) => a.treinos.length);
  const conta = (s) => com.filter((a) => situacaoDe(a) === s).length;
  const ordem = { nao: 0, refazer: 1, ok: 2, null: 3 };
  const naoFez = (a) => situacaoDe(a) === "nao";
  const lista = (quem === "parados" ? parados : quem === "faltam" ? ativos.filter(naoFez) : ativos)
    .filter((a) => (!setor || obrigatorios(a).some((t) => t.treino === setor)) && (quem !== "ativos" || !sit || situacaoDe(a) === sit))
    .sort((a, b) => (quem === "faltam" ? (b.noites || 0) - (a.noites || 0) : 0) || ordem[situacaoDe(a)] - ordem[situacaoDe(b)] || a.nome.localeCompare(b.nome, "pt-BR"));
  const pct = (n) => `${com.length ? (n / com.length) * 100 : 0}%`;
  const fila = equipe.filter(esperaProva);
  if (prova) return <Prova a={prova} admin={admin} chamar={chamar} fechar={(texto) => { setProva(null); setAviso(texto || ""); window.scrollTo(0, 0); }} />;

  return (
    <>
      {aviso && <div role="status" style={{ ...cartao, background: "#D9F0DD", borderColor: "#9CCFA8", marginBottom: 12 }}>{aviso}</div>}
      <div style={{ ...cartao, display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", gap: 6, textAlign: "center", marginBottom: 12 }}>
        {ORDEM.map((f, n) => <div key={f}><div className="tr-laco" dangerouslySetInnerHTML={{ __html: laco(f) }} /><b style={{ fontSize: 24, lineHeight: 1.2, display: "block" }}>{com.filter((a) => principalDe(a)?.faixa === n).length}</b><span style={{ ...pequeno, fontSize: 12.5 }}>{FX[f][0]}</span></div>)}
      </div>
      <style>{".tr-laco svg{width:100%;max-width:64px;height:24px}"}</style>
      <div style={{ ...cartao, display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: 16, alignItems: "center" }}>
        <strong style={{ fontSize: 38, lineHeight: 1 }}>{conta("ok")}/{com.length}</strong>
        <div>
          <b>em dia com o treino</b>
          <div style={{ height: 10, borderRadius: 8, background: "#EFE5D3", overflow: "hidden", display: "flex", margin: "8px 0" }}>
            <i style={{ width: pct(conta("ok")), background: "#1F6B45" }} /><i style={{ width: pct(conta("refazer")), background: "#FFC23D" }} />
          </div>
          <span style={pequeno}>Conta só quem está ativo. {conta("refazer")} com fase para passar, {conta("nao")} ainda não {conta("nao") === 1 ? "fez" : "fizeram"}</span>
        </div>
      </div>
      {hoje.length > 0 && (
        <div style={{ ...alerta, marginTop: 12 }}>
          <b>{hoje.length === 1 ? "1 pessoa está na escala de hoje sem o treino" : `${hoje.length} pessoas estão na escala de hoje sem o treino`}</b><br />
          {hoje.map((t) => `${t.p.nome.split(" ").slice(0, 2).join(" ")} (${nomeTreino(t.papel).toLowerCase()})`).join(", ")}
        </div>
      )}
      {fila.length > 0 && (
        <div style={{ ...cartao, marginTop: 12 }}>
          <b>Esperando a prova prática</b>
          {fila.map((a) => {
            const t = principalDe(a), pode = editar && (t.treino !== "gerente" || admin);
            return (
              <div key={a.aluno_id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", paddingTop: 10 }}>
                <Laco f={t.alvo} /><div style={{ flex: "1 1 150px" }}><b>{a.nome}</b><div style={pequeno}>{cargoDe(a)}. Confere: {t.quem.join(" ou ") || "escolha em Regras"}</div></div>
                {pode && <button onClick={() => setProva(a)} style={{ ...botao, ...escuro }}>Conferir</button>}
              </div>
            );
          })}
        </div>
      )}
      <div role="group" aria-label="Quem mostrar" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 16 }}>
        {[["faltam", "Ativos que não fizeram", ativos.filter(naoFez).length], ["ativos", "Todos os ativos", ativos.length], ["parados", "Parados", parados.length]].map(([k, n, q]) => (
          <button key={k} onClick={() => { setQuem(k); setAberto(null); }} aria-pressed={quem === k} style={{ ...botao, ...(quem === k ? escuro : {}) }}>{n} ({q})</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "12px 0 10px" }}>
        <label style={rotulo}>Treino
          <select id="tr-setor" value={setor} onChange={(e) => setSetor(e.target.value)} style={campo}><option value="">Todos</option>{Object.keys(TREINOS).map((k) => <option key={k} value={k}>{nomeTreino(k)}</option>)}</select></label>
        {quem === "ativos" && <label style={rotulo}>Situação
          <select id="tr-sit" value={sit} onChange={(e) => setSit(e.target.value)} style={campo}><option value="">Todas</option>{Object.entries(SIT).map(([k, s]) => <option key={k} value={k}>{s[0]}</option>)}</select></label>}
      </div>
      <div style={{ ...cartao, paddingTop: 4, paddingBottom: 4 }}>
        {lista.map((a, i) => {
          const s = situacaoDe(a), pr = principalDe(a), op = a.treinos.filter((t) => t.opcional), falta = faltaDe(pr);
          return (
            <div key={a.aluno_id} style={{ padding: "12px 0", borderTop: i ? "1px solid #E9DFCE" : 0 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 190px" }}>
                  <b>{a.nome}</b> <span style={pequeno}>{a.pessoa_id ? VINCULO[a.vinculo] || "" : "só treino"}</span>
                  {!a.treinos.length && <div style={pequeno}>{CARGO[a.papel] || a.papel}: setor sem treino</div>}
                  {pr && <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4, fontSize: 14 }}><Laco f={ORDEM[pr.faixa]} /><span>{cargoDe(a)}, faixa {FX[ORDEM[pr.faixa]][0].toLowerCase()}</span></div>}
                  {obrigatorios(a).map((t) => (
                    <div key={t.treino} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4, fontSize: 14 }}>
                      <span>{nomeTreino(t.treino)}</span>
                      <span style={{ background: SIT[t.situacao][1], color: SIT[t.situacao][2], borderRadius: 7, padding: "2px 8px", fontSize: 12.5, fontWeight: 700 }}>
                        {t.situacao === "ok" ? `${t.nota}%` : t.situacao === "refazer" ? `${t.feitas} de ${t.fases} fases` : SIT.nao[0]}</span>
                      {t.feito_em && <span style={pequeno}>{dataCurta(t.feito_em)}, {t.tentativas} {t.tentativas === 1 ? "tentativa" : "tentativas"}</span>}
                    </div>
                  ))}
                  {a.pessoa_id && a.ativo != null && <div style={{ ...pequeno, marginTop: 4 }}>{a.ultima ? `Última noite: ${diaMes(a.ultima)}${a.noites ? `, ${a.noites} ${a.noites === 1 ? "noite" : "noites"} em 30 dias` : ""}` : "Nenhuma noite registrada"}</div>}
                  {a.tem_telefone === false && quem !== "parados" && <div style={{ fontSize: 13, fontWeight: 700, color: "#8A4B00", marginTop: 4 }}>Sem WhatsApp no cadastro</div>}
                  {op.length > 0 && <div style={{ ...pequeno, marginTop: 4 }}>Outros setores: {op.filter((t) => t.situacao === "ok").length} de {op.length} completos</div>}
                  {aulas[a.aluno_id]?.ligada && <div style={{ ...pequeno, marginTop: 4 }}>Aula diária: {aulas[a.aluno_id].feitas} de {AULAS.length}{aulas[a.aluno_id].hoje ? ", a de hoje já foi feita" : ", falta a de hoje"}</div>}
                  {falta.length > 0 && <div style={{ ...pequeno, marginTop: 4 }}>Para a {pr.alvo} falta: {falta.join(", ")}</div>}
                </div>
                {editar && (
                  <div style={{ display: "flex", gap: 6 }}>
                    {s && <a href={whatsappDe(a)} target="_blank" rel="noreferrer" style={{ ...botao, textDecoration: "none" }}><MessageCircle size={16} /> Enviar link</a>}
                    <button onClick={() => setAberto(aberto === a.aluno_id ? null : a.aluno_id)} style={{ ...botao, padding: "0 12px" }} aria-expanded={aberto === a.aluno_id} aria-label={`Ajustar treinos de ${a.nome}`}><Settings2 size={16} /></button>
                  </div>
                )}
              </div>
              {aberto === a.aluno_id && <Ajustes a={a} aula={aulas[a.aluno_id]} admin={admin} chamar={chamar} fechar={() => setAberto(null)} />}
            </div>
          );
        })}
        {!lista.length && <div style={{ padding: "12px 0" }}>{quem === "faltam" && !setor ? "Todos os ativos já fizeram o treino." : "Ninguém nesta situação."}</div>}
      </div>
      {editar && (
        <div style={{ marginTop: 12 }}>
          {incluindo ? <Incluir chamar={chamar} fechar={() => setIncluindo(false)} />
            : <button onClick={() => setIncluindo(true)} style={botao}><UserPlus size={16} /> Incluir motoboy ou alguém de fora</button>}
        </div>
      )}
      <p style={{ ...pequeno, marginTop: 12 }}>A equipe e o setor vêm de Gente e Gestão › Pessoas. Pessoa nova entra aqui sozinha. Ativo é quem trabalhou, entrou no cadastro ou treinou nos últimos 15 dias. Quem volta a trabalhar volta sozinho para os ativos.</p>
    </>
  );
}

// A prova prática: marca o que a pessoa mostrou e quem conferiu no turno.
function Prova({ a, admin, chamar, fechar }) {
  const t = principalDe(a), itens = itensDaProva(t.treino, t.alvo, a.lider);
  const [feitos, setFeitos] = useState([]);
  const [quem, setQuem] = useState(t.quem.length === 1 ? t.quem[0] : "");
  const resta = faltaDe(t).filter((x) => x !== "prova prática");
  const nome = a.nome.split(" ")[0];
  const aprovar = async () => {
    if (!await chamar("treino_aprovar_prova", { p_aluno: a.aluno_id, p_treino: t.treino, p_alvo: t.alvo, p_quem: quem, p_itens: itens })) return;
    fechar(resta.length ? `Prova de ${nome} aprovada. Para a faixa sair ainda falta: ${resta.join(", ")}.` : `${nome} agora é faixa ${t.alvo}!`);
  };
  return (
    <div style={{ maxWidth: 640 }}>
      <button onClick={() => fechar()} style={botao}><ChevronLeft size={16} /> Voltar</button>
      <h1 style={{ fontSize: 20, margin: "16px 0 12px" }}>Prova prática de {a.nome}</h1>
      <div style={cartao}>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}><Laco f={t.alvo} /><div><b>Faixa {t.alvo}, {cargoDe(a).toLowerCase()}</b><div style={pequeno}>Marque só o que foi visto no turno.</div></div></div>
        {itens.map((x) => (
          <label key={x} style={{ display: "flex", gap: 12, alignItems: "center", minHeight: 48, padding: "8px 12px", marginTop: 8, borderRadius: 10, border: "1px solid #E9DFCE", background: feitos.includes(x) ? "#D9F0DD" : "#FFFFFF", cursor: "pointer" }}>
            <input type="checkbox" checked={feitos.includes(x)} onChange={() => setFeitos((l) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]))} style={{ width: 22, height: 22, flex: "none", accentColor: "#1F6B45" }} />{x}</label>
        ))}
        {t.quem.length ? <label style={{ ...rotulo, display: "block", marginTop: 14 }}>Quem conferiu
          <select id="pv-quem" value={quem} onChange={(e) => setQuem(e.target.value)} style={campo}><option value="">Escolha</option>{t.quem.map((q) => <option key={q}>{q}</option>)}</select></label>
          : <p style={{ ...alerta, marginTop: 14 }}>Falta escolher quem confere este setor, em Regras.{admin ? "" : " Peça ao administrador."}</p>}
      </div>
      <button disabled={feitos.length < itens.length || !quem} onClick={aprovar} style={{ ...botao, ...escuro, width: "100%", marginTop: 12, opacity: feitos.length < itens.length || !quem ? 0.5 : 1 }}>{resta.length ? "Aprovar a prova" : `Aprovar e dar a faixa ${t.alvo}`}</button>
      {resta.length > 0 && <p style={{ ...pequeno, marginTop: 10 }}>Depois da prova, a faixa ainda espera: {resta.join(", ")}.</p>}
      <p style={{ ...pequeno, marginTop: 10 }}>Faltou alguma coisa? Volte e confira outra noite. Nada se perde, e a pessoa não é reprovada.</p>
    </div>
  );
}

// O assunto da semana, para a gerente falar na roda de abertura.
function Semana({ equipe, setErro }) {
  const [d, setD] = useState(null);
  const [setor, setSetor] = useState("garcom");
  useEffect(() => { supabase.rpc("treino_ver_semana").then(({ data, error }) => (error ? setErro(error.message) : setD(data))); }, [setErro]);
  if (!d) return <div style={cartao}><Loader2 size={16} /> Carregando…</div>;
  const com = equipe.filter((a) => principalDe(a)), falta = com.filter((a) => !a.semana), agora = d.semanas.find((x) => x.numero === d.numero), prox = d.semanas.find((x) => x.numero === d.numero + 1);
  const resta = d.ultima - d.numero;
  return (
    <>
      <div style={cartao}>
        <span style={pequeno}>Semana {d.numero}, {d.comecou ? "desde" : "começa em"} {d.inicio.split("-").reverse().slice(0, 2).join("/")}</span>
        <h2 style={{ fontSize: 22, margin: "2px 0 8px" }}>{agora?.tema || "Revisão do que já caiu"}</h2>
        <p style={{ margin: 0 }}>Fale deste assunto na roda de 5 minutos. Cada pessoa recebe 3 perguntas: 2 do setor e 1 que ela já errou.</p>
        {prox && <p style={{ ...pequeno, margin: "8px 0 0" }}>Semana que vem: {prox.tema}.</p>}
        {resta < 3 && <div style={{ ...alerta, margin: "12px 0 0" }}>{resta > 0 ? `Só ${resta === 1 ? "mais 1 semana tem" : `mais ${resta} semanas têm`} perguntas novas.` : "As perguntas novas acabaram. A equipe está revisando as antigas."} Peça as próximas.</div>}
      </div>
      {d.comecou && (
        <div style={{ ...cartao, marginTop: 12 }}><b>{com.length - falta.length} de {com.length} já fizeram</b>
          {falta.length > 0 && <p style={{ ...pequeno, margin: "6px 0 0" }}>Faltam: {falta.map((a) => a.nome.split(" ").slice(0, 2).join(" ")).join(", ")}</p>}</div>
      )}
      {agora && (
        <div style={{ ...cartao, marginTop: 12 }}>
          <label style={{ ...rotulo, display: "block" }}>Ver as perguntas de<select id="sm-setor" value={setor} onChange={(e) => setSetor(e.target.value)} style={campo}>{Object.keys(TREINOS).map((k) => <option key={k} value={k}>{nomeTreino(k)}</option>)}</select></label>
          {agora.perguntas.filter((q) => q.treino === setor || q.treino === "geral").map((q) => <div key={q.p} style={{ borderTop: "1px solid #E9DFCE", padding: "10px 0", marginTop: 10 }}><b>{q.p}</b><div>{q.certa}</div>{q.treino === "geral" && <span style={pequeno}>Vale para todos os setores</span>}</div>)}
        </div>
      )}
    </>
  );
}

// Os últimos meses, do mais novo para o mais antigo: [aaaa-mm-01, nome].
function mesesRecentes(n) {
  const h = noiteDeHoje().split("-").map(Number);
  return Array.from({ length: n }, (_, i) => { const d = new Date(h[0], h[1] - 1 - i, 1); return [`${d.getFullYear()}-${p2(d.getMonth() + 1)}-01`, d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(/ de /g, "/").replace(".", "")]; });
}

function Ajustes({ a, aula, admin, chamar, fechar }) {
  const [copiado, setCopiado] = useState(false);
  const [logins, setLogins] = useState([]);
  useEffect(() => { supabase.rpc("treino_logins").then(({ data }) => setLogins(data || [])); }, []);
  const copiar = async () => { try { await navigator.clipboard.writeText(linkDe(a)); setCopiado(true); } catch { window.prompt("Copie o link:", linkDe(a)); } };
  return (
    <div style={{ marginTop: 10, padding: 12, background: "#FBF6EC", border: "1px solid #E9DFCE", borderRadius: 10 }}>
      <b style={{ fontSize: 14 }}>Treinos de {a.nome.split(" ")[0]}</b>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0 12px" }}>
        {Object.keys(TREINOS).filter((k) => !a.lider || k === "gerente" || k === a.papel).map((k) => {
          const doSetor = a.papel === k, tem = a.treinos.some((t) => t.treino === k);
          return <button key={k} disabled={doSetor} aria-pressed={tem} title={doSetor ? "Vem do setor no cadastro" : ""} onClick={() => chamar("treino_atribuir", { p_aluno: a.aluno_id, p_treino: k, p_ligar: !tem })}
            style={{ ...botao, minHeight: 40, padding: "0 12px", ...(tem ? { background: "#231A18", borderColor: "#231A18", color: "#FFFFFF" } : {}), cursor: doSetor ? "default" : "pointer" }}>{nomeTreino(k)}{doSetor ? " (setor)" : ""}</button>;
        })}
      </div>
      {a.lider && <p style={{ ...pequeno, margin: "0 0 12px" }}>Gerente e subgerente recebem o treino de todos os setores.</p>}
      {a.lider && (
        <div style={{ marginBottom: 12 }}><b style={{ fontSize: 14 }}>Meses com as metas do Placar batidas</b>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {mesesRecentes(6).map(([m, n]) => { const on = a.bons.includes(m); return <button key={m} disabled={!admin} aria-pressed={on} onClick={() => chamar("treino_mes_bom", { p_aluno: a.aluno_id, p_mes: m, p_ligar: !on })} style={{ ...botao, minHeight: 40, padding: "0 12px", ...(on ? { background: "#1F6B45", borderColor: "#1F6B45", color: "#FFFFFF" } : {}) }}>{n}</button>; })}
          </div>{!admin && <span style={pequeno}>Só o administrador marca.</span>}</div>
      )}
      {a.lider && aula && admin && (
        <div style={{ marginBottom: 12 }}><b style={{ fontSize: 14 }}>Aula diária de liderança</b>
          <div style={{ marginTop: 8 }}><button aria-pressed={aula.ligada} onClick={() => chamar("treino_aula_ligar", { p_aluno: a.aluno_id, p_ligar: !aula.ligada })} style={{ ...botao, minHeight: 40, padding: "0 12px", ...(aula.ligada ? { background: "#1F6B45", borderColor: "#1F6B45", color: "#FFFFFF" } : {}) }}>{aula.ligada ? "Ligada" : "Ligar"}</button></div>
          {aula.textos.length > 0 && <details style={{ marginTop: 8 }}><summary style={{ cursor: "pointer", minHeight: 32 }}>Ver o que {a.nome.split(" ")[0]} escreveu ({aula.textos.length})</summary>
            {aula.textos.map((t) => <div key={t.aula} style={{ borderTop: "1px solid #E9DFCE", padding: "8px 0" }}><b>Aula {t.aula}: {AULAS[t.aula - 1]?.t}</b> <span style={pequeno}>{t.acertos} de {t.total}{t.missao ? `, missão ${{ sim: "feita", parte: "feita em parte", nao: "não feita" }[t.missao]}` : ""}</span>{t.texto && <div style={{ whiteSpace: "pre-wrap" }}>{t.texto}</div>}</div>)}</details>}
        </div>
      )}
      <label style={{ ...rotulo, display: "block", marginBottom: 12, maxWidth: 340 }}>Login no painel, para abrir o Meu treino
        <select id={`lg-${a.aluno_id}`} value={a.perfil_id || ""} onChange={(e) => chamar("treino_ligar_login", { p_aluno: a.aluno_id, p_perfil: e.target.value || null })} style={campo}><option value="">Sem login</option>{logins.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></label>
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
  ["lembrar_ponto", "Lembrar do treino ao bater o ponto", "A batida é sempre registrada. Depois dela, a tela avisa quem tem treino pendente, inclusive o da semana."],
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
      {regras && <Faixas key={JSON.stringify(regras)} regras={regras} admin={admin} chamar={chamar} ler={ler} />}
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

function Faixas({ regras, admin, chamar, ler }) {
  const lista = (k) => (regras.conferentes[k] || []).join(", ");
  const [f, setF] = useState({ verde: regras.meses_verde, roxa: regras.meses_roxa, preta: regras.meses_preta, noites: regras.noites_mes, garcom: lista("garcom"), chapa: lista("chapa"), gerente: lista("gerente") });
  const [salvo, setSalvo] = useState(false);
  const muda = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setSalvo(false); };
  const nomes = (t) => t.split(",").map((x) => x.trim()).filter(Boolean);
  const salvar = async (e) => {
    e.preventDefault();
    if (await chamar("treino_mudar_faixas", { p_verde: Number(f.verde), p_roxa: Number(f.roxa), p_preta: Number(f.preta), p_noites: Number(f.noites),
      p_conferentes: { ...regras.conferentes, garcom: nomes(f.garcom), chapa: nomes(f.chapa), gerente: nomes(f.gerente) } })) { setSalvo(true); ler(); }
  };
  const num = (k, r) => <label style={{ ...rotulo, flex: "1 1 120px" }}>{r}<input id={`fx-${k}`} type="number" min="1" max="60" required disabled={!admin} value={f[k]} onChange={muda(k)} style={campo} /></label>;
  const txt = (k, r) => <label style={rotulo}>{r}<input id={`fx-${k}`} disabled={!admin} value={f[k]} onChange={muda(k)} style={campo} /></label>;
  return (
    <form onSubmit={salvar} style={{ ...cartao, marginTop: 14 }}>
      <b>Faixas: ninguém ganha a verde, a roxa ou a preta só com as perguntas</b>
      <p style={{ margin: "6px 0 10px" }}>São juntos: treino da faixa, prova prática no turno, meses de treinamento e treino da semana em dia. Todo mundo começa na branca, e o tempo conta desde {regras.inicio.split("-").reverse().join("/")}.</p>
      {ORDEM.map((k) => <div key={k} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0" }}><Laco f={k} /><span><b>{FX[k][0]}</b>: {DIZ[k].toLowerCase()}</span></div>)}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "12px 0" }}>{num("verde", "Meses para a verde")}{num("roxa", "Meses para a roxa")}{num("preta", "Meses para a preta")}{num("noites", "Noites para o mês valer")}</div>
      <b style={{ fontSize: 14 }}>Quem confere a prova prática</b>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "8px 0 4px" }}>{txt("garcom", "Garçom")}{txt("chapa", "Chapeiro")}{txt("gerente", "Gerente e subgerente")}</div>
      <p style={{ ...pequeno, margin: "0 0 12px" }}>Mais de um nome? Separe com vírgula. Ninguém confere a própria prova.</p>
      <p style={{ margin: "0 0 12px" }}><b>Gerente e subgerente</b> precisam também do treino de todos os setores e das metas do Placar batidas: 2 dos últimos 3 meses para a verde, 3 de 4 para a roxa e 4 de 6 para a preta. O administrador marca os meses no ajuste de cada uma.</p>
      {admin && <button type="submit" style={{ ...botao, ...escuro }}>Salvar as faixas</button>}{salvo && <span role="status" style={{ marginLeft: 10 }}>Salvo.</span>}
    </form>
  );
}

const escuro = { background: "#231A18", borderColor: "#231A18", color: "#FFFFFF" };
const pagina = { fontFamily: "'Inter', system-ui, sans-serif", fontSize: 15, lineHeight: 1.5, color: "#231A18", background: "#FBF6EC", padding: 20, minHeight: "100vh", boxSizing: "border-box" };
const cartao = { background: "#FFFFFF", border: "1px solid #E9DFCE", borderRadius: 12, padding: 14, boxSizing: "border-box" };
const pequeno = { fontSize: 13, color: "#6E6458" };
const alerta = { background: "#FDECEB", border: "1px solid #E9A9A5", color: "#7A1A16", borderRadius: 12, padding: "12px 14px", marginBottom: 12 };
const botao = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, padding: "0 14px", borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#E9DFCE", background: "#FFFFFF", color: "#231A18", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const botaoIcone = { ...botao, width: 44, padding: 0 };
const rotulo = { flex: "1 1 170px", minWidth: 0, fontSize: 13, fontWeight: 600 };
const campo = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 44, marginTop: 4, padding: "0 12px", borderRadius: 8, border: "1px solid #E9DFCE", background: "#FFFFFF", color: "#231A18", fontSize: 16, fontFamily: "inherit" };

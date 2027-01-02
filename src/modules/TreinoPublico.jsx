// ===== src/modules/TreinoPublico.jsx =====
//
// O que a pessoa vê do próprio treino: a faixa, o que falta para a próxima,
// o treino da semana, os treinos e o plano de carreira. Abre de dois jeitos:
//   #treino/<código da pessoa>  → no celular, sem login
//   Meu treino, dentro do painel → MeuTreino.jsx passa o código e aoVoltar
//
// O código é só dela e não dá acesso a mais nada do painel. Banco:
// migrações 292, 294 e 302 (aula diária da liderança).
import React, { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "../lib/supabaseClient";
import { TREINOS, nomeTreino } from "../lib/treinos";
import { FX, ORDEM, DIZ, CARREIRA, laco, kong, treinoDe } from "../lib/faixas";
import TreinoJogo, { CSS } from "./TreinoJogo";
import TreinoSemana from "./TreinoSemana";
import AulaDia, { ListaAulas } from "./AulaDia";
import { AULAS, SEMANA } from "../lib/aulas";
import Ouvir from "./Ouvir";

const MOTIVOS = {
  link: "Este link não vale mais. Peça um novo para a gerente.",
  ordem: "Falta terminar uma etapa antes desta.",
  cedo: "A próxima aula abre amanhã.",
  dados: "O treino mudou. Feche e abra o link de novo.",
};
const cap = (t) => ({ dangerouslySetInnerHTML: { __html: t } }); // só desenho escrito em src/lib
const ou = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} ou ${l[l.length - 1]}` : l[0] || "a gerente");
const quantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const Bola = ({ ok }) => (ok
  ? <svg viewBox="0 0 34 34" width="34" height="34" role="img" aria-label="Feito"><circle cx="17" cy="17" r="16" fill="#1f6b45" /><path d="M10 18l5 5l10 -12" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
  : <svg viewBox="0 0 34 34" width="34" height="34" role="img" aria-label="Falta"><circle cx="17" cy="17" r="15" fill="#fff" stroke="#c9b48d" strokeWidth="3" /></svg>);

export default function TreinoPublico({ token, aoVoltar }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [tela, setTela] = useState({ v: "casa" }); // casa | jogo | semana | aula | aulas | carreira | setores | festa
  const subiu = useRef(null);
  const meio = useRef(null);

  const carregar = useCallback(async () => {
    setErro("");
    // A aula diária é só da liderança. Se ela falhar, o resto abre igual.
    const [{ data, error }, { data: aula }] = await Promise.all([supabase.rpc("treino_abrir", { p_token: token }), supabase.rpc("treino_aula_abrir", { p_token: token })]);
    if (error) { setErro("Sem conexão. Confira a internet e tente de novo."); return; }
    if (!data.ok) { setErro(MOTIVOS.link); return; }
    setD({ ...data, aula: aula?.ok ? aula : null, treinos: data.treinos.filter((t) => TREINOS[t.treino]) });
  }, [token]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { window.scrollTo(0, 0); }, [tela]);

  const chamar = async (nome, args) => {
    const { data, error } = await supabase.rpc(nome, { p_token: token, ...args });
    if (error) throw new Error("Confira a internet e toque em Salvar de novo.");
    if (!data.ok) throw new Error(MOTIVOS[data.motivo] || "Tente de novo.");
    if (data.subiu) subiu.current = data.subiu;
    return data;
  };
  // Voltou de um treino: atualiza a escada. Se ganhou faixa, comemora antes.
  const voltar = () => { setD(null); carregar(); if (subiu.current) { setTela({ v: "festa", faixa: subiu.current }); subiu.current = null; } else setTela({ v: "casa" }); };

  if (tela.v === "jogo" && d) {
    const base = d.treinos.find((t) => t.treino === tela.treino);
    return (
      <TreinoJogo key={tela.treino} treino={tela.treino} notas={{ ...(base?.notas || {}), ...(tela.notas || {}) }} nome={d.nome}
        aoSair={voltar} rotuloSair="Voltar para a minha faixa"
        aoTerminar={async (fase, acertos) => {
          const x = await chamar("treino_salvar", { p_treino: tela.treino, p_fase: fase, p_acertos: acertos });
          setTela((t) => ({ ...t, notas: { ...(t.notas || {}), [fase]: x.melhor } }));
          return x;
        }} />
    );
  }

  const eu = d?.treinos.find((t) => t.principal) || null;
  let corpo = null;
  if (erro) corpo = <div className="card" role="alert"><p style={{ marginBottom: 14 }}>{erro}</p><button className="big" onClick={carregar}>Tentar de novo</button></div>;
  else if (!d) corpo = <p style={{ textAlign: "center", paddingTop: 40 }}>Abrindo seu treino…</p>;
  else if (!eu) corpo = <div className="card">Oi, {d.nome}! Ainda não há treino para o seu setor. Fale com a gerente.</div>;
  else if (tela.v === "semana" && d.semana?.perguntas) {
    corpo = <TreinoSemana tema={d.semana.tema} perguntas={d.semana.perguntas} aoSair={voltar} aoSalvar={(l) => chamar("treino_salvar_semana", { p_respostas: l })} />;
  } else if (tela.v === "aula" && d.aula) {
    corpo = <AulaDia key={tela.n} n={tela.n} revisar={tela.rever} aoSair={() => (tela.rever ? setTela({ v: "aulas" }) : voltar())}
      aoSalvar={(x) => chamar("treino_aula_salvar", { p_aula: x.aula, p_acertos: x.acertos, p_total: x.total, p_texto: x.texto, p_missao: x.missao })} />;
  } else if (tela.v === "aulas" && d.aula) {
    corpo = (
      <>
        <div className="top"><h1 style={{ fontSize: 30 }}>Rever as aulas</h1><button className="ghost" onClick={() => setTela({ v: "casa" })}>Voltar</button></div>
        <ListaAulas ate={d.aula.feitas} abrir={(n) => setTela({ v: "aula", n, rever: true })} />
      </>
    );
  } else if (tela.v === "festa") {
    const f = ORDEM[tela.faixa];
    corpo = (
      <>
        <Ouvir alvo={meio} chave="festa" />
        <section className="card cracha pop"><div {...cap(kong(f))} />
          <h2>Você ganhou a faixa {FX[f][0].toLowerCase()}!</h2><p>{DIZ[f]}. Parabéns, {d.nome}!</p></section>
        <button className="big" style={{ marginTop: 14 }} onClick={() => setTela({ v: "casa" })}>Ver a escada</button>
      </>
    );
  } else if (tela.v === "carreira") {
    corpo = (
      <>
        <div className="top"><h1 style={{ fontSize: 30 }}>Meu plano de carreira</h1><button className="ghost" onClick={() => setTela({ v: "casa" })}>Voltar</button></div>
        <Ouvir alvo={meio} chave="carreira" />
        <Degraus onde={d.lider === "gerente" ? (eu.faixa === 4 ? 3 : 2) : d.lider ? 1 : 0} />
      </>
    );
  } else if (tela.v === "setores") {
    corpo = (
      <>
        <div className="top"><h1 style={{ fontSize: 30 }}>Qual setor você quer aprender?</h1><button className="ghost" onClick={() => setTela({ v: "casa" })}>Voltar</button></div>
        {tela.erro && <div className="res no" role="alert">{tela.erro}</div>}
        {Object.keys(TREINOS).filter((k) => k !== eu.treino && k !== "gerente").map((k) => (
          <button key={k} className="fase" onClick={async () => { try { await chamar("treino_escolher", { p_treino: k }); await carregar(); setTela({ v: "jogo", treino: k }); } catch (e) { setTela({ v: "setores", erro: e.message }); } }}>
            <span {...cap(TREINOS[k].d)} /><span><b>{TREINOS[k].n}</b><small>{TREINOS[k].s}</small></span><span /></button>
        ))}
      </>
    );
  } else corpo = <Casa d={d} eu={eu} meio={meio} abrir={(treino) => setTela({ v: "jogo", treino })} ir={(v, mais) => setTela({ v, ...mais })} />;

  return (
    <div className="tk" lang="pt-BR"><style>{CSS + CSS_FAIXA}</style>
      <div className="tk-meio" ref={meio}>
        {aoVoltar && tela.v === "casa" && <button className="ghost" style={{ marginBottom: 6 }} onClick={aoVoltar}>Voltar ao painel</button>}
        {corpo}
      </div>
    </div>
  );
}

function Casa({ d, eu, meio, abrir, ir }) {
  const f = ORDEM[eu.faixa], T = TREINOS[eu.treino];
  const cargo = d.lider === "subgerente" ? "Subgerente" : T.n;
  const feitas = (t) => TREINOS[t.treino].f.filter((_, i) => (t.notas[i] ?? 0) >= 70).length;
  const outros = d.treinos.filter((t) => t !== eu);
  const obrigatorios = outros.filter((t) => !t.opcional), opcionais = outros.filter((t) => t.opcional);
  const s = d.semana || {};
  const alvo = eu.faixa === 0 ? "amarela" : eu.alvo;
  const daFaixa = alvo && treinoDe(`${eu.treino}.${alvo}`) ? `${eu.treino}.${alvo}` : null;
  const aprendendo = outros.find((t) => !t.ok && t.treino !== "gerente");

  const itens = [];
  if (eu.faixa === 0) itens.push([false, "Fazer o treino do seu setor", `${feitas(eu)} de ${T.f.length} fases. Leva uns 10 minutos`]);
  else if (eu.existe) {
    itens.push([eu.treino_ok, daFaixa ? `Fazer o treino da faixa ${alvo}` : "Fazer o treino de outro setor", daFaixa ? `Acertar ${treinoDe(daFaixa).min}%` : "Você escolhe qual"]);
    itens.push([eu.prova_ok, "Mostrar na prática", `Com ${ou(eu.quem)}, durante o turno`]);
    itens.push([eu.meses >= eu.meta, `${eu.meta} meses de treinamento`, `Você já tem ${eu.meses}. Este mês: ${quantos(d.mes.noites, "noite", "noites")}, e o mês vale com ${d.mes.meta}`]);
    if (eu.setores != null) itens.push([eu.setores >= eu.setores_total, "Treino de todos os setores", `Você já fez ${eu.setores} de ${eu.setores_total}`]);
    if (eu.bons != null) itens.push([eu.bons >= eu.bons_meta, "Bater as metas do Placar", `${eu.bons_meta} meses bons nos últimos ${eu.bons_janela}. Você já tem ${eu.bons}`]);
    itens.push([eu.em_dia, "Treino da semana em dia", "Pode faltar uma semana a cada quatro"]);
  }
  const linha = (t) => (
    <button key={t.treino} className="fase" onClick={() => abrir(t.treino)}><span {...cap(TREINOS[t.treino].d)} /><span><b>{TREINOS[t.treino].n}</b><small>{t.ok ? "Completo" : `${feitas(t)} de ${TREINOS[t.treino].f.length} fases`}</small></span><span>{t.ok && <Bola ok />}</span></button>
  );
  return (
    <>
      <div className="hero kg"><div><p style={{ margin: "0 0 4px" }}>Olá!</p><h1>{d.nome}</h1><p>{cargo}<br /><b>Faixa {FX[f][0].toLowerCase()}</b></p></div><div {...cap(kong(f))} /></div>
      <Ouvir alvo={meio} chave="casa" />

      {d.aula && <CartaoAula a={d.aula} ir={ir} />}
      {d.aula && d.aula.feitas < AULAS.length && <CartaoLembrete />}

      {(s.perguntas || s.feito || s.comeca) && (
        <section className="card faixa-bloco"><h2>Treino da semana</h2>
          {s.perguntas && <><p>{s.tema}. São {s.perguntas.length} perguntas rápidas.</p><button className="big" style={{ marginTop: 12 }} onClick={() => ir("semana")}>Fazer agora</button></>}
          {s.feito && <p>Feito! Você acertou {s.feito.acertos} de {s.feito.total}. Terça-feira tem outro.</p>}
          {s.comeca && <p>Começa na terça-feira, {s.comeca.split("-").reverse().slice(0, 2).join("/")}.</p>}
        </section>
      )}

      {eu.faixa < 4 && (
        <section className="card faixa-bloco">
          <div className="falta-topo"><h2>Para a faixa {alvo}</h2><span {...cap(laco(alvo))} /></div>
          {itens.map(([ok, a, b]) => <div key={a} className="item"><Bola ok={ok} /><p><b>{a}</b><small>{b}</small></p></div>)}
          {eu.faixa > 0 && !eu.existe && <p>O treino da faixa verde do seu setor está sendo preparado. Enquanto isso, faça o treino da semana.</p>}
          {eu.faixa === 0 && <button className="big" style={{ marginTop: 12 }} onClick={() => abrir(eu.treino)}>{feitas(eu) ? "Continuar o treino" : "Fazer o treino"}</button>}
          {eu.existe && !eu.treino_ok && daFaixa && <button className="big" style={{ marginTop: 12 }} onClick={() => abrir(daFaixa)}>Fazer o treino da faixa {alvo}</button>}
          {eu.existe && !eu.treino_ok && !daFaixa && (
            <>
              {aprendendo && <button className="big" style={{ marginTop: 12 }} onClick={() => abrir(aprendendo.treino)}>Continuar: {nomeTreino(aprendendo.treino)}</button>}
              <button className={aprendendo ? "ghost escuro" : "big"} style={{ marginTop: 12 }} onClick={() => ir("setores")}>{aprendendo ? "Escolher outro setor" : "Escolher o setor"}</button>
            </>
          )}
        </section>
      )}
      {eu.faixa === 4 && <section className="card faixa-bloco"><h2>Você é faixa preta!</h2><p>Agora você ajuda os novos a subir.</p></section>}

      {obrigatorios.length > 0 && <><h2 className="sub">Também é seu</h2>{obrigatorios.map(linha)}</>}
      {opcionais.length > 0 && <><h2 className="sub">Os outros setores</h2><p>{opcionais.filter((t) => t.ok).length} de {opcionais.length} completos. Faça no seu ritmo.</p>{opcionais.map(linha)}</>}

      <h2 className="sub">A escada</h2>
      {[...ORDEM].reverse().map((k) => {
        const n = ORDEM.indexOf(k), aqui = n === eu.faixa;
        return <div key={k} className={`degrau ${n > eu.faixa ? "longe" : ""} ${aqui ? "aqui" : ""}`}><span {...cap(laco(k))} /><p><b>{FX[k][0]}</b><small>{DIZ[k]}</small></p><span>{aqui ? <b>Você</b> : n < eu.faixa ? <Bola ok /> : null}</span></div>;
      })}
      <button className="big claro" style={{ marginTop: 16 }} onClick={() => ir("carreira")}>Meu plano de carreira</button>
      {eu.faixa > 0 && <button className="big claro" style={{ marginTop: 10 }} onClick={() => abrir(eu.treino)}>Rever o treino do setor</button>}
    </>
  );
}

// A aula do dia: o que fazer agora, a missão de hoje ou o que vem amanhã.
function CartaoAula({ a, ir }) {
  const x = AULAS[a.feitas], ultima = AULAS[a.feitas - 1];
  return (
    <section className="card faixa-bloco"><h2>{!x ? "Você terminou as aulas!" : a.hoje && !a.pode ? "Aula de hoje: feita!" : "Aula de hoje"}</h2>
      {a.hoje && ultima?.m && <div className="fala" style={{ marginTop: 0, marginBottom: 12 }}><small>Missão de hoje</small>{ultima.m}</div>}
      {x && a.pode && <><p><b>{x.d}: {x.t.toLowerCase()}</b><br />{a.hoje ? "Você tem uma aula atrasada. Quer adiantar?" : `Aula ${a.feitas + 1} de ${AULAS.length}. Leva de 10 a 15 minutos.`}</p>
        <button className="big" style={{ marginTop: 12 }} onClick={() => ir("aula", { n: a.feitas })}>{a.hoje ? "Fazer mais uma" : "Fazer a aula"}</button></>}
      {x && !a.pode && <p>Próxima: {x.d.toLowerCase()}. Semana {Math.floor((a.feitas - 1) / SEMANA) + 1}, {(a.feitas - 1) % SEMANA + 1} de {SEMANA} aulas.</p>}
      {!x && <p>São {AULAS.length} aulas completas. Reveja sempre que precisar.</p>}
      {a.feitas > 0 && <button className="ghost escuro" style={{ marginTop: 8 }} onClick={() => ir("aulas")}>Rever as aulas</button>}
    </section>
  );
}

// O lembrete da aula vai para a agenda do próprio celular: a pessoa toca uma
// vez e confirma. iPhone abre o arquivo de api/lembrete.js; Android e computador
// abrem a Agenda do Google. Aqui só fica guardada a hora escolhida, neste aparelho.
const GUARDA = "kong.lembrete.aula";
const lerHora = () => { try { const h = window.localStorage.getItem(GUARDA); return /^\d{1,2}$/.test(h || "") ? Number(h) : null; } catch { return null; } };
const guardarHora = (h) => { try { window.localStorage.setItem(GUARDA, String(h)); } catch { /* sem memória no navegador, só não lembra a hora */ } };
const ehIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const hora = (h) => `${String(h).padStart(2, "0")}:00`;
const linkArquivo = (h) => `/api/lembrete?h=${h}`;
function linkGoogle(h) {
  const d = new Date(), dois = (n) => String(n).padStart(2, "0");
  if (d.getHours() >= h) d.setDate(d.getDate() + 1);
  if (d.getDay() === 1) d.setDate(d.getDate() + 1); // segunda não tem aula
  const dia = `${d.getFullYear()}${dois(d.getMonth() + 1)}${dois(d.getDate())}`;
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: "Aula do dia - Mr. Kong", dates: `${dia}T${dois(h)}0000/${dia}T${dois(h)}1500`, ctz: "America/Sao_Paulo",
    recur: "RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR,SA,SU", details: `Abra o Meu treino e faça a aula: ${window.location.origin}/#meutreino`,
  });
}

function CartaoLembrete() {
  const [salva, setSalva] = useState(lerHora);
  const [h, setH] = useState(salva ?? 16);
  const [mudando, setMudando] = useState(false);
  const iphone = ehIphone();
  // Dentro do ícone da tela de início não há botão de voltar: abre por fora.
  const janela = iphone && !window.navigator.standalone ? undefined : "_blank";
  const tocou = () => { guardarHora(h); setSalva(h); setMudando(false); };
  const link = { textAlign: "center", textDecoration: "none", boxSizing: "border-box", marginTop: 12, borderRadius: 14, minHeight: 48 };
  if (salva != null && !mudando) return (
    <section className="card faixa-bloco"><p><b>Lembrete das {hora(salva)}</b></p>
      <p style={{ marginTop: 2, fontSize: 14, color: "var(--soft)" }}>Não apareceu na agenda? Toque abaixo e faça de novo.</p>
      <button className="ghost escuro" onClick={() => setMudando(true)}>Mudar a hora ou refazer</button></section>
  );
  return (
    <section className="card faixa-bloco"><h2>Não esqueça a aula</h2>
      <p>O celular avisa você de terça a domingo, com o link da aula.</p>
      <label htmlFor="hora-lembrete" style={{ display: "block", marginTop: 12, fontWeight: 700 }}>Que horas avisar?</label>
      <select id="hora-lembrete" value={h} onChange={(e) => setH(Number(e.target.value))}
        style={{ width: "100%", height: 48, marginTop: 6, background: "#fff", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 12, font: "inherit", fontSize: 17, padding: "0 12px" }}>
        {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{hora(i)}</option>)}
      </select>
      <a className="big" style={link} href={iphone ? linkArquivo(h) : linkGoogle(h)} target={janela} rel="noopener" onClick={tocou}>Me lembrar todo dia</a>
      {mudando && (
        <>
          <p style={{ marginTop: 12, fontSize: 14, color: "var(--soft)" }}>Se já existe um lembrete na agenda, apague o antigo para não tocar duas vezes.</p>
          <a href={iphone ? linkGoogle(h) : linkArquivo(h)} target="_blank" rel="noopener" onClick={tocou}
            style={{ display: "block", textAlign: "center", color: "var(--ink)", padding: "12px 0" }}>{iphone ? "Usar a Agenda do Google" : "Não funcionou? Tentar de outro jeito"}</a>
          <button className="ghost escuro" onClick={() => setMudando(false)}>Cancelar</button>
        </>
      )}
    </section>
  );
}

// Também aparece na gestão (Treinamentos › Plano de carreira).
export function Degraus({ onde }) {
  return (
    <>
      {CARREIRA.map(([a, k, b, c], i) => (
        <div key={a} style={{ background: "#fff", color: "#231a18", border: "1px solid #e9dfce", borderRadius: 14, padding: 16, marginTop: 10, outline: i === onde ? "4px solid #ffc23d" : 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}><b style={{ fontSize: 19 }}>{i + 1}. {a}</b>
            {i === onde ? <b style={{ background: "#ffe7ac", color: "#5f4300", borderRadius: 7, padding: "2px 9px", fontSize: 13 }}>Você está aqui</b> : <span {...cap(laco(k))} />}</div>
          <p style={{ margin: "6px 0 0" }}><b>{i ? "Para chegar:" : "Aqui você cresce:"}</b> {b}</p>
          <p style={{ margin: "4px 0 0", fontSize: 14, color: "#6e6458" }}>{c}</p>
        </div>
      ))}
      <p style={{ margin: "14px 0 0" }}>A faixa abre a porta. A vaga depende da casa precisar, e a regra é igual para todos.</p>
    </>
  );
}

const CSS_FAIXA = `
.tk .hero.kg{margin-bottom:8px}
.tk .hero.kg .kong{height:210px;margin-bottom:0}
.tk .faixa-bloco{margin-top:12px}
.tk .faixa-bloco h2{font-size:24px;margin-bottom:6px}
.tk .falta-topo{display:flex;justify-content:space-between;align-items:center;gap:10px}
.tk .item{display:grid;grid-template-columns:34px minmax(0,1fr);gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.tk .item small,.tk .degrau small{display:block;font-size:14px}
.tk .item small{color:var(--soft)}
.tk .sub{font-size:24px;margin:24px 0 2px}
.tk .degrau{display:grid;grid-template-columns:84px minmax(0,1fr) auto;gap:12px;align-items:center;background:var(--cream);color:var(--ink);border-radius:14px;padding:12px 14px;margin-top:8px}
.tk .degrau.longe{background:var(--deep);color:#f3cdbf}
.tk .degrau.aqui{outline:4px solid var(--ched)}
.tk .ghost.escuro{color:var(--ink);width:100%}
`;

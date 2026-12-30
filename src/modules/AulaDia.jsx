// ===== src/modules/AulaDia.jsx =====
//
// A aula diária da liderança: como foi a missão de ontem, o tema do dia,
// um exercício, as perguntas (as do dia e as que voltam para fixar) e a
// missão do turno. O conteúdo está em src/lib/aulas.js (migração 302).
// revisar: abre só para ver, sem gravar nada.
import React, { useState, useRef, useEffect, useMemo } from "react";
import Ouvir from "./Ouvir";
import { misturar } from "./TreinoJogo";
import { AULAS, SEMANA, perguntasDa } from "../lib/aulas";

const MISSAO = [["sim", "Fiz"], ["parte", "Fiz uma parte"], ["nao", "Não consegui"]];

export default function AulaDia({ n, revisar = false, aoSalvar, aoSair }) {
  const a = AULAS[n];
  const passos = useMemo(() => {
    const qs = perguntasDa(n).map((q) => ({ v: "q", q, m: misturar([0, 1, 2]) }));
    const ontem = !revisar && n > 0 && AULAS[n - 1].m ? [{ v: "ontem", texto: AULAS[n - 1].m }] : [];
    return a.q
      ? [...ontem, ...a.c.map((h) => ({ v: "c", h })), { v: "e", texto: a.e }, ...qs, { v: "fim" }]
      : [...ontem, ...qs, { v: "r", l: a.r }, { v: "fim" }];
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [r, setR] = useState(null);
  const [certas, setCertas] = useState(0);
  const [missao, setMissao] = useState(null);
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState("");      // "" | enviando | ok | erro
  const [erro, setErro] = useState("");
  const cartao = useRef(null);
  const p = passos[i], total = passos.filter((x) => x.v === "q").length;
  useEffect(() => { window.scrollTo(0, 0); const h = cartao.current?.querySelector("h2"); if (h) { h.tabIndex = -1; h.style.outline = "none"; h.focus({ preventScroll: true }); } }, [i]);

  const enviar = async () => {
    if (revisar) return;
    setEstado("enviando"); setErro("");
    try { await aoSalvar({ aula: n + 1, acertos: certas, total, texto: texto.trim(), missao }); setEstado("ok"); } catch (e) { setErro(e.message); setEstado("erro"); }
  };
  const seguir = () => { const x = i + 1; setR(null); setI(x); if (passos[x].v === "fim") enviar(); };
  const caixa = (rotulo) => (
    <label style={{ display: "block", marginTop: 14, fontWeight: 700 }}>{rotulo}
      <textarea value={texto} maxLength={2000} rows={5} onChange={(e) => setTexto(e.target.value)} />
      <small style={{ display: "block", fontWeight: 400, color: "var(--soft)" }}>{revisar ? "Aqui é só para ver: nada é gravado." : "O Clécio consegue ler o que você escrever."}</small></label>
  );
  const pronto = p.v === "q" ? r != null : p.v === "ontem" ? missao != null : true;

  return (
    <>
      <style>{CSS_AULA}</style>
      <div className="top"><span>{a.d}: aula {n + 1} de {AULAS.length}</span><button className="ghost" onClick={aoSair}>Sair</button></div>
      <div className="bar"><i style={{ width: `${Math.round((i / (passos.length - 1)) * 100)}%` }} /></div>
      <Ouvir alvo={cartao} chave={`${i}-${r == null ? 0 : 1}`} so={r == null ? undefined : ".res"} />
      <section ref={cartao} key={i} className="card pop">
        {p.v === "ontem" && (
          <><h2 className="m">Como foi a última missão?</h2><p>{p.texto}</p>
            {MISSAO.map(([k, t]) => <button key={k} className={`op ${missao === k ? "sel" : ""}`} aria-pressed={missao === k} onClick={() => setMissao(k)}>{t}</button>)}
            {missao && missao !== "sim" && <div className="fala">Tudo bem. Tente de novo hoje, junto com a missão nova.</div>}</>
        )}
        {p.v === "c" && <div dangerouslySetInnerHTML={{ __html: p.h }} />}
        {p.v === "e" && <><h2>Treine agora</h2><p>{p.texto}</p>{caixa("Escreva aqui")}</>}
        {p.v === "r" && (
          <><h2>Pare e pense</h2>{p.l.map((x, k) => <div key={x} className="letra"><i>{k + 1}</i><span>{x}</span></div>)}
            {caixa("Minhas respostas e a minha meta da próxima semana")}</>
        )}
        {p.v === "q" && (
          <>
            {p.q.de && <p style={{ color: "#1f6b45", fontWeight: 700, marginBottom: 6 }}>Para fixar: {p.q.de}</p>}
            <h2 className="m">{p.q.p}</h2>
            {p.m.map((o) => <button key={o} className={`op ${r == null ? "" : o === 0 ? "ok" : o === r ? "no" : ""}`} disabled={r != null} onClick={() => { setR(o); if (o === 0) setCertas(certas + 1); }}>{p.q.o[o]}</button>)}
            {r != null && <div className={`res ${r === 0 ? "" : "no"}`} role="status"><b>{r === 0 ? "Boa!" : "Quase."}</b>{r !== 0 && "O melhor ficou em verde. "}{p.q.x}</div>}
          </>
        )}
        {p.v === "fim" && (
          <>
            <h2>{revisar || estado === "ok" ? "Aula feita!" : estado === "erro" ? "Falta salvar" : "Salvando…"}</h2>
            <p>Você acertou <b>{certas} de {total}</b>.</p>
            {a.m ? <div className="fala"><small>Missão de hoje</small>{a.m}</div>
              : <div className="fala"><small>Para fechar a semana</small>Dez minutos com o Clécio: uma vitória, uma dificuldade e a sua meta.</div>}
            {estado === "erro" && <div className="res no" role="alert"><b>A aula ainda não foi salva.</b>{erro}</div>}
          </>
        )}
      </section>
      {p.v !== "fim"
        ? (p.v !== "q" || r != null) && <button className="big" style={{ marginTop: 14 }} disabled={!pronto} onClick={seguir}>{passos[i + 1].v === "fim" ? "Terminar" : "Continuar"}</button>
        : <button className="big" style={{ marginTop: 14 }} disabled={estado === "enviando"} onClick={() => (estado === "erro" ? enviar() : aoSair())}>{estado === "erro" ? "Salvar de novo" : "Fechar a aula"}</button>}
    </>
  );
}

// Lista de aulas, para rever as feitas ou, na gestão, ver todas.
export function ListaAulas({ ate = AULAS.length, abrir }) {
  const num = { font: '400 24px/1 "Lilita One",Rubik,sans-serif', color: "#b9232b", textAlign: "center" };
  const semanas = Array.from({ length: Math.ceil(ate / SEMANA) }, (_, s) => s);
  return semanas.map((s) => (
    <div key={s}><h2 className="sub">Semana {s + 1}</h2>
      {AULAS.slice(s * SEMANA, Math.min(ate, (s + 1) * SEMANA)).map((x, k) => (
        <button key={x.t} className="fase aula" onClick={() => abrir(s * SEMANA + k)}><b style={num}>{s * SEMANA + k + 1}</b><span><b>{x.t}</b><small>{x.d}</small></span><span /></button>
      ))}</div>
  ));
}

const CSS_AULA = `
.tk textarea{display:block;width:100%;margin:6px 0;border:2px solid var(--line);border-radius:14px;padding:12px 14px;background:#fff;color:#34140f;font:inherit;font-weight:400;resize:vertical}
.tk .op.sel{background:#fff0c9;border-color:#c98a00;font-weight:700}
`;

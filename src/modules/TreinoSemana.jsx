// ===== src/modules/TreinoSemana.jsx =====
//
// O treino da semana: 3 perguntas curtas, com o botão de ouvir. Vale a
// primeira resposta. Quem escolhe as perguntas e confere é o banco
// (migração 294); aqui só se embaralha a posição das respostas.
import React, { useState, useRef, useEffect } from "react";
import Ouvir from "./Ouvir";
import { misturar } from "./TreinoJogo";

export default function TreinoSemana({ tema, perguntas, aoSalvar, aoSair }) {
  const [lista] = useState(() => perguntas.map((q) => ({ ...q, m: misturar(q.o.map((_, i) => i)) })));
  const [i, setI] = useState(0);
  const [r, setR] = useState(null);
  const [dadas, setDadas] = useState([]);
  const [fim, setFim] = useState(null); // { estado: enviando | erro | ok }
  const cartao = useRef(null);
  useEffect(() => { window.scrollTo(0, 0); const h = cartao.current?.querySelector("h2"); if (h) { h.tabIndex = -1; h.style.outline = "none"; h.focus({ preventScroll: true }); } }, [i, fim?.estado]);

  const enviar = async (l) => {
    setFim({ estado: "enviando" });
    try { setFim({ estado: "ok", ...(await aoSalvar(l)) }); } catch (e) { setFim({ estado: "erro", texto: e.message }); }
  };
  const acertos = dadas.filter((d) => d.o === 0).length;

  if (fim) {
    return (
      <>
        {fim.estado === "ok" && <Ouvir alvo={cartao} chave="fim" />}
        <section ref={cartao} className="card cracha pop">
          <h2>{fim.estado === "ok" ? "Treino da semana feito!" : fim.estado === "erro" ? "Falta salvar" : "Salvando…"}</h2>
          {fim.estado === "ok" && <p>Você acertou <b>{acertos} de {lista.length}</b>. {acertos < lista.length ? "A que você errou volta outra semana." : "Semana que vem tem mais."}</p>}
          {fim.estado === "erro" && <div className="res no" role="alert"><b>Suas respostas ainda não foram salvas.</b>{fim.texto}</div>}
        </section>
        <button className="big" style={{ marginTop: 14 }} disabled={fim.estado === "enviando"} onClick={() => (fim.estado === "erro" ? enviar(dadas) : aoSair())}>{fim.estado === "erro" ? "Salvar de novo" : "Ver a minha faixa"}</button>
      </>
    );
  }
  const q = lista[i];
  return (
    <>
      <div className="top"><span>Treino da semana: {tema.toLowerCase()}</span><button className="ghost" onClick={aoSair}>Sair</button></div>
      <div className="bar"><i style={{ width: `${Math.round((i / lista.length) * 100)}%` }} /></div>
      <Ouvir alvo={cartao} chave={`${i}-${r == null ? 0 : 1}`} so={r == null ? undefined : ".res"} />
      <section ref={cartao} key={i} className="card pop">
        {q.rev && <p style={{ color: "#1f6b45", fontWeight: 700, marginBottom: 6 }}>Revisão: essa você errou antes</p>}
        <h2 className="m">{q.p}</h2>
        {q.m.map((o) => (
          <button key={o} className={`op ${r == null ? "" : o === 0 ? "ok" : o === r ? "no" : ""}`} disabled={r != null} onClick={() => { setR(o); setDadas([...dadas, { id: q.id, o }]); }}>{q.o[o]}</button>
        ))}
        {r != null && (
          <>
            <div className={`res ${r === 0 ? "" : "no"}`} role="status"><b>{r === 0 ? "Boa!" : "Quase."}</b>{r !== 0 && "O melhor ficou em verde. "}{q.x}</div>
            <button className="big" style={{ marginTop: 14 }} onClick={() => { if (i < lista.length - 1) { setI(i + 1); setR(null); } else enviar(dadas); }}>{i < lista.length - 1 ? "Continuar" : "Terminar"}</button>
          </>
        )}
      </section>
    </>
  );
}

// ===== src/modules/TreinoJogo.jsx =====
//
// O jogo de um treino: fases, cartões, perguntas e crachá. É a mesma tela
// no celular da equipe (TreinoPublico) e na revisão da gestão
// (Treinamentos).
//
// O conteúdo mora em src/lib/treinos.js e, o das faixas, em
// src/lib/faixas.js (um treino de faixa tem uma fase só). A nota que vale é a que o banco
// calcula: aqui só vai o número de acertos de primeira.
import React, { useState, useEffect, useRef } from "react";
import { B, NOME, PROMO, COLA, COM_COLA, lanche, reais } from "../lib/treinos";
import { treinoDe } from "../lib/faixas";
import Ouvir from "./Ouvir";

const cap = (t) => ({ dangerouslySetInnerHTML: { __html: t } }); // só texto escrito em treinos.js

export function misturar(lista) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Embaralha as respostas, para ninguém decorar a posição.
function preparar(q) {
  const n = { ...q };
  if (n.o) { const m = misturar(n.o.map((_, i) => i)); n.w = m.indexOf(q.w); n.o = m.map((i) => q.o[i]); }
  if (n.t === "fig") { const m = misturar(n.f.map((_, i) => i)); n.w = m.indexOf(q.w); n.f = m.map((i) => q.f[i]); }
  if (n.t === "ordem") { do { n.m = misturar(n.l); } while (n.m.every((x, i) => x === n.l[i])); }
  if (n.t === "escolhe") n.m = misturar([...n.certo, ...n.ex]);
  return n;
}
const semAcento = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// A noite vale pelo dia em que abriu: antes das 5h ainda é ontem.
function diaDaNoite() { const d = new Date(); d.setHours(d.getHours() - 5); return d.getDay(); }

// notas: { [fase]: melhor nota }. aoTerminar(fase, acertos) grava e devolve
// { nota } — ou lança erro, e a tela oferece tentar de novo.
export default function TreinoJogo({ treino, notas, aoTerminar, nome, revisar, aoSair, rotuloSair }) {
  const T = treinoDe(treino);
  const PASSA = T.min || 70;
  const deFaixa = !!T.faixa; // abre direto na aula e volta para a escada
  const [v, setV] = useState(deFaixa ? "aula" : "casa"); // casa | aula | jogar | fim | cracha | cola
  const [f, setF] = useState(0);
  const [c, setC] = useState(0);
  const [fila, setFila] = useState([]);
  const [i, setI] = useState(0);
  const [acertos, setAcertos] = useState(0);
  const [r, setR] = useState(null);
  const [sel, setSel] = useState([]);
  const [conta, setConta] = useState(0);
  const [envio, setEnvio] = useState({ estado: "ok" }); // enviando | erro | ok
  const tela = useRef(null);
  const cartao = useRef(null);

  useEffect(() => {
    if (document.getElementById("letras-treino")) return;
    const l = document.createElement("link");
    l.id = "letras-treino"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=Lilita+One&family=Rubik:wght@400;500;700&display=swap";
    document.head.appendChild(l);
  }, []);
  // Trocou de tela: volta para o topo e leva o leitor de tela junto.
  useEffect(() => {
    window.scrollTo(0, 0);
    const h = tela.current?.querySelector("h1,h2");
    if (h) { h.tabIndex = -1; h.style.outline = "none"; h.focus({ preventScroll: true }); }
  }, [v, f, c, i]);
  useEffect(() => { if (r) tela.current?.querySelector(".seguir")?.scrollIntoView({ block: "nearest" }); }, [r]);

  const fases = T.f;
  const fase = fases[f];
  const passou = (n) => (notas[n] ?? 0) >= PASSA;
  const todas = fases.every((_, n) => passou(n));
  const final = Math.round(fases.reduce((a, _, n) => a + (notas[n] || 0), 0) / fases.length);
  const desenho = (x) => x.des || lanche(x.k);

  const casa = () => (deFaixa ? aoSair() : setV("casa"));
  const abrirFase = (n) => { setF(n); setC(0); setV("aula"); };
  const comecar = () => { setFila(fase.qs.map(preparar)); setI(0); setAcertos(0); setR(null); setSel([]); setConta(0); setV("jogar"); };
  const marcar = (ok, escolhida) => {
    const Q = fila[i];
    if (!Q.rev) {
      if (ok) setAcertos((n) => n + 1);
      else if (!fase.vivo) setFila((l) => [...l, { ...preparar(fase.qs[i]), rev: true }]);
    }
    if (ok && Q.v) setConta((x) => Math.round((x + Q.v) * 100) / 100);
    setR({ ok, i: escolhida });
  };
  const enviar = async () => {
    setV("fim"); setEnvio({ estado: "enviando" });
    try { const x = await aoTerminar(f, acertos); setEnvio({ estado: "ok", nota: x.nota }); }
    catch (e) { setEnvio({ estado: "erro", texto: e.message }); }
  };
  const seguir = () => { if (i < fila.length - 1) { setI(i + 1); setR(null); setSel([]); } else enviar(); };
  const tocar = (k) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  const cabeca = (feito, total) => (
    <>
      <div className="top"><span>{fase.n}</span><button className="ghost" onClick={casa}>Sair</button></div>
      <div className="bar"><i style={{ width: `${Math.round((feito / total) * 100)}%` }} /></div>
    </>
  );
  const totalPassos = fase.cards.length + fase.qs.length;

  let corpo = null;
  if (v === "casa") {
    const px = fases.findIndex((_, n) => !passou(n));
    const feitas = fases.filter((_, n) => passou(n)).length;
    corpo = (
      <>
        <div className="hero">
          <div>
            {nome && <p style={{ margin: "0 0 6px" }}>Olá, {nome}!</p>}
            <h1>{T.n}</h1>
            <p>{revisar ? T.s : todas ? "Treino completo. Volte quando quiser revisar." : "Seu treino é obrigatório. Leva uns 10 minutos."}</p>
          </div>
          <div {...cap(T.d)} />
        </div>
        <button className="big" onClick={() => (px < 0 ? setV("cracha") : abrirFase(px))}>
          {px < 0 ? "Ver o crachá" : feitas ? `Continuar: fase ${px + 1}` : "Começar o treino"}
        </button>
        {fases.map((x, n) => (
          <button key={n} className="fase" disabled={!(revisar || n === 0 || passou(n - 1) || n in notas)} onClick={() => abrirFase(n)}>
            <span {...cap(desenho(x))} />
            <span><b>{x.n}</b><small>{x.d}</small></span>
            <span className="st">{n in notas ? `${notas[n]}%` : ""}</span>
          </button>
        ))}
        {COM_COLA.includes(treino) && <button className="big claro" style={{ marginTop: 14 }} onClick={() => setV("cola")}>Cola do cardápio</button>}
        <p className="rod">Cada fase abre com 70% de acerto na anterior. Pode repetir quantas vezes quiser.</p>
        {aoSair && <button className="ghost" onClick={aoSair}>{rotuloSair}</button>}
      </>
    );
  }

  if (v === "aula") {
    const ultimo = c === fase.cards.length - 1;
    corpo = (
      <>
        {cabeca(c, totalPassos)}
        <Ouvir alvo={cartao} chave={`a${f}-${c}`} />
        <section ref={cartao} key={`${f}-${c}`} className="card pop" {...cap(fase.cards[c])} />
        <div className="act">
          {c > 0 && <button className="ghost" onClick={() => setC(c - 1)}>Voltar</button>}
          <button className="big" onClick={() => (ultimo ? comecar() : setC(c + 1))}>{ultimo ? (fase.vivo ? "Começar" : "Ir para o desafio") : "Próximo"}</button>
        </div>
      </>
    );
  }

  if (v === "jogar" && fila[i]) {
    const Q = fila[i];
    const cor = (n) => (r ? (n === Q.w ? "ok" : n === r.i ? "no" : "") : "");
    const opcoes = (l) => l.map((o, n) => (
      <button key={n} className={`op ${cor(n)}`} disabled={!!r} onClick={() => marcar(n === Q.w, n)}>{o}</button>
    ));
    const fichas = (l, certo, rot) => (
      <div className="chips">
        {l.map((k) => {
          const s = sel.includes(k), ok = certo.includes(k);
          return <button key={k} aria-pressed={s} disabled={!!r} className={r ? (s && ok ? "good" : s ? "bad" : ok ? "miss" : "") : ""} onClick={() => tocar(k)}>{rot(k)}</button>;
        })}
      </div>
    );
    const conferir = (texto, certo, pronto) => !r && (
      <button className="big" style={{ marginTop: 14 }} disabled={!pronto}
        onClick={() => marcar(Q.t === "ordem" ? certo.every((x, n) => sel[n] === x) : certo.length === sel.length && certo.every((x) => sel.includes(x)))}>{texto}</button>
    );
    const camadas = Object.keys(NOME);
    const unicos = Q.t === "monta" ? [...new Set(Q.c)] : [];
    corpo = (
      <>
        {cabeca(fase.cards.length + Math.min(i, fase.qs.length), totalPassos)}
        {fase.vivo && (
          <div className="conta"><span>{fase.vivo === "conta" ? "Conta da mesa 7" : "Situações resolvidas"}</span><b>{fase.vivo === "conta" ? reais(conta) : `${acertos} de ${fase.qs.length}`}</b></div>
        )}
        <Ouvir alvo={cartao} chave={`q${i}-${r ? 1 : 0}`} so={r ? ".res" : undefined} />
        <section ref={cartao} key={i} className="card pop">
          {Q.rev && <p style={{ color: "#1f6b45", fontWeight: 700, marginBottom: 6 }}>Revisão: essa você errou antes</p>}
          {Q.t === "quiz" && <><h2 className="m">{Q.p}</h2>{opcoes(Q.o)}</>}
          {Q.t === "fig" && (
            <><h2 className="m">{Q.p}</h2><div className="figs">{Q.f.map((k, n) => (
              <button key={k} className={`op ${cor(n)}`} disabled={!!r} onClick={() => marcar(n === Q.w, n)}><span {...cap(lanche(B[k].c))} />{B[k].n}</button>
            ))}</div></>
          )}
          {Q.t === "mesa" && <><h2 className="m">O que você faz?</h2><p className="cli">{Q.c}</p>{opcoes(Q.o)}</>}
          {Q.t === "lado" && (
            <>{Q.k && <div {...cap(lanche(B[Q.k].c, "pic"))} />}<h2 style={{ textAlign: "center" }}>{Q.h}</h2><div className="lados">{opcoes(Q.l)}</div></>
          )}
          {Q.t === "monta" && (
            <>
              <h2 className="m">Monte: {Q.h}</h2><p>Toque nos {unicos.length} ingredientes, além do pão.</p>
              <div {...cap(lanche(r ? Q.c : [...sel].sort((a, b) => camadas.indexOf(a) - camadas.indexOf(b)), "pic"))} />
              {fichas([...unicos, ...Q.ex].sort((a, b) => NOME[a].localeCompare(NOME[b])), unicos, (k) => NOME[k])}
              {conferir("Servir", unicos, sel.length > 0)}
            </>
          )}
          {Q.t === "escolhe" && (
            <><h2 className="m">{Q.p}</h2><p>Marque {Q.certo.length} opções.</p>{fichas(Q.m, Q.certo, (k) => k)}{conferir("Conferir", Q.certo, sel.length > 0)}</>
          )}
          {Q.t === "ordem" && (
            <>
              <h2 className="m">{Q.p}</h2><p>Toque na sequência certa. Para desfazer, toque de novo.</p>
              <ol className="seq">
                {(r ? Q.l : Q.m).map((k) => {
                  const n = sel.indexOf(k), certo = Q.l.indexOf(k);
                  return <li key={k}><button disabled={!!r} className={r ? (n === certo ? "good" : "bad") : n >= 0 ? "on" : ""} onClick={() => tocar(k)}><i>{r ? certo + 1 : n >= 0 ? n + 1 : ""}</i>{k}</button></li>;
                })}
              </ol>
              {conferir("Conferir", Q.l, sel.length === Q.l.length)}
            </>
          )}
          {r && (
            <>
              <div className={`res ${r.ok ? "" : "no"}`} role="status"><b>{r.ok ? "Boa!" : "Quase."}</b>{!r.ok && (Q.o || Q.f) ? "O melhor ficou em verde. " : ""}{Q.x}</div>
              <button className="big seguir" style={{ marginTop: 14 }} onClick={seguir}>Continuar</button>
            </>
          )}
        </section>
      </>
    );
  }

  if (v === "fim") {
    const nota = Math.round((acertos / fase.qs.length) * 100);
    const ok = nota >= PASSA;
    const ultima = f === fases.length - 1;
    corpo = (
      <>
        <section className="card cracha pop">
          <div {...cap(desenho(fase))} />
          <h2>{ok ? (deFaixa ? "Treino feito!" : "Fase vencida!") : "Faltou pouco"}</h2>
          <p>Você acertou <b>{acertos} de {fase.qs.length}</b> de primeira.</p>
          {fase.vivo === "conta" && <p>Sua mesa fechou em <b>{reais(conta)}</b>. {conta >= 169.9 ? "Sem oferecer a batata e a sobremesa, seriam R$ 122,96." : "A mesa completa chegaria a R$ 169,94."}</p>}
          {!ok && <p>Você precisa de {PASSA}% para {deFaixa ? "passar" : "avançar"}. Reveja os cartões e tente de novo.</p>}
          {envio.estado === "erro" && <div className="res no" role="alert"><b>A nota ainda não foi salva.</b>{envio.texto}</div>}
        </section>
        <div className="act">
          {envio.estado === "erro" ? <button className="big" onClick={enviar}>Salvar de novo</button>
            : envio.estado === "enviando" ? <button className="big" disabled>Salvando a nota…</button>
              : (
                <>
                  {ok && !deFaixa && <button className="ghost" onClick={casa}>Início</button>}
                  <button className="big" onClick={() => (ok && deFaixa ? aoSair() : !ok ? abrirFase(f) : todas ? setV("cracha") : ultima ? setV("casa") : abrirFase(f + 1))}>
                    {!ok ? "Tentar de novo" : deFaixa ? (revisar ? "Voltar" : "Ver a minha faixa") : todas ? "Ver a nota final" : ultima ? "Voltar às fases" : "Próxima fase"}
                  </button>
                </>
              )}
        </div>
      </>
    );
  }

  if (v === "cracha") {
    corpo = (
      <>
        <section className="card cracha pop">
          <div {...cap(T.d)} />
          <h2>{T.c}</h2>
          <p>{nome || "Seu teste"}, treino de {T.n.toLowerCase()} completo</p>
          <p className="selo">{final}%</p><p>Nota final</p>
          <ul className="ing" style={{ justifyContent: "center" }}>{fases.map((x, n) => <li key={n}>{x.n}: <b>{notas[n]}%</b></li>)}</ul>
        </section>
        <p style={{ margin: "16px 0", textAlign: "center" }}>{revisar ? "Este é só o seu teste. Não entra na lista da equipe." : "A gerente já recebeu a sua nota no painel."}</p>
        <button className="big" onClick={() => (aoSair && !revisar ? aoSair() : setV("casa"))}>{aoSair && !revisar ? "Ver a minha faixa" : "Concluir"}</button>
      </>
    );
  }
  if (v === "cola") corpo = <Cola aoVoltar={() => setV("casa")} />;

  return <div className="tk" ref={tela}><style>{CSS}</style><div className="tk-meio">{corpo}</div></div>;
}

// Consulta rápida durante o turno: promoção da noite e cardápio com busca.
function Cola({ aoVoltar }) {
  const [busca, setBusca] = useState("");
  const d = diaDaNoite(), p = PROMO[d], b = semAcento(busca.trim());
  const grupos = COLA.map(([t, l]) => [t, l.filter((x) => !b || semAcento(`${t} ${x.join(" ")}`).includes(b))]).filter(([, l]) => l.length);
  return (
    <>
      <div className="top"><h1 style={{ fontSize: 28 }}>Cola do cardápio</h1><button className="ghost" onClick={aoVoltar}>Voltar</button></div>
      <div className="hoje"><b>{p ? p[0] : ["Domingo", "Segunda: fechado"][d] || "Sábado"}</b>{p ? p[1] : d === 1 ? "A casa abre de terça a domingo, às 17h." : "Sem promoção de lanche hoje. Ofereça fritas + bebida por R$ 14,99."}</div>
      <input id="cola-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar: bacon, frango, Nutella…" aria-label="Buscar no cardápio" />
      {grupos.map(([t, l]) => (
        <section key={t} className="card" style={{ marginTop: 14 }}><h2 className="m">{t}</h2>
          {l.map((x) => <div key={x[0]} className="row"><b>{x[0]}</b><span>{x[1]}</span>{x[2] && <small>{x[2]}</small>}</div>)}
        </section>
      ))}
      {!grupos.length && <p style={{ marginTop: 18 }}>Nada encontrado. Tente o nome de um ingrediente, como “bacon”.</p>}
      <p className="rod">Preços do cardápio digital em 26/12/2026.</p>
    </>
  );
}

export const CSS = `
.tk{--cream:#fff6e6;--leaf:#1f6b45;--ched:#ffc23d;min-height:100vh;min-height:100dvh;background:#b9232b;color:var(--cream);font:16px/1.5 Rubik,'Inter',system-ui,sans-serif;-webkit-text-size-adjust:100%}
.tk-meio{max-width:640px;margin:0 auto;padding:max(16px,env(safe-area-inset-top)) 16px max(48px,env(safe-area-inset-bottom))}
.tk *{box-sizing:border-box;min-width:0}
.tk h1,.tk h2,.tk h3,.tk p{margin:0}
.tk button,.tk input{font:inherit;color:inherit}
.tk button{cursor:pointer;border:0}
.tk{--red:#b9232b;--deep:#7d1219;--ink:#34140f;--line:#ecd9bd;--soft:#7a5548}
.tk :focus-visible{outline-color:var(--ched)}
.tk button{min-height:48px;border-radius:14px}
.tk h1,.tk h2,.tk h3{font-family:"Lilita One",Rubik,sans-serif;font-weight:400;line-height:1.08;text-wrap:balance}
.tk .card{background:var(--cream);color:var(--ink);border-radius:22px;padding:20px}
.tk .card h2{font-size:30px;margin-bottom:10px}
.tk .card p+p{margin-top:10px}
.tk .big{display:block;width:100%;background:var(--ched);color:#34140f;font-weight:700;font-size:18px;padding:12px 18px}
.tk .big:disabled{opacity:.45;cursor:default}
.tk .ghost{background:transparent;color:var(--cream);text-decoration:underline;text-underline-offset:4px;padding:0 10px}
.tk .pop{animation:tkpop .28s ease-out}
.tk .hero{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:8px;align-items:center;margin:4px 0 18px}
.tk .hero h1{font-size:clamp(32px,9.5vw,50px)}
.tk .hero p{margin-top:10px}
.tk .hero svg{width:100%;height:auto;max-height:210px}
.tk .fase{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:12px;align-items:center;width:100%;text-align:left;background:var(--cream);color:var(--ink);padding:12px 14px;margin-top:10px}
.tk .fase:disabled{background:var(--deep);color:#f3cdbf;cursor:default}
.tk .fase b{display:block;font:400 20px/1.15 "Lilita One",Rubik,sans-serif}
.tk .fase small{font-size:14px}
.tk .fase svg{width:52px;height:52px}
.tk .st{color:#8a4b00;font-size:15px;font-weight:700}
.tk .bar{height:10px;background:var(--deep);border-radius:9px;overflow:hidden;margin:4px 0 16px}
.tk .bar i{display:block;height:100%;background:var(--ched);border-radius:9px}
.tk .top{display:flex;justify-content:space-between;align-items:center;font-weight:500}
.tk .fala{background:#fbe3bd;border-radius:16px;padding:14px 16px;margin-top:14px;font-weight:500}
.tk .fala small{display:block;font-weight:400;font-size:14px;color:var(--soft)}
.tk .duo{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:6px 0 12px}
.tk .duo>div{background:#fbe9cb;border-radius:16px;padding:12px;text-align:center}
.tk .duo svg{width:100%;height:130px}
.tk .duo strong{display:block;font:400 24px/1.1 "Lilita One",Rubik,sans-serif;color:var(--red);margin-bottom:4px}
.tk .pic{display:block;width:100%;height:200px;margin:0 auto 6px}
.tk ul.ing{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.tk ul.ing li{background:#fbe3bd;border-radius:9px;padding:4px 10px;font-size:15px}
.tk .seg{margin-top:12px;font-weight:700;color:var(--leaf)}
.tk .row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:9px 0;border-top:1px solid var(--line)}
.tk .row b{font-weight:500}
.tk .row span{font-weight:700;text-align:right;max-width:46vw}
.tk .row small{grid-column:1/-1;font-size:14px;color:var(--soft)}
.tk .letra{display:grid;grid-template-columns:44px minmax(0,1fr);gap:12px;padding:9px 0;border-top:1px solid var(--line)}
.tk .letra i{font:400 36px/1 "Lilita One",Rubik,sans-serif;color:var(--red);text-align:center}
.tk .act{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;margin-top:14px}
.tk .act .big{grid-column:2}
.tk .act .big:only-child{grid-column:1/-1}
.tk .op{display:block;width:100%;text-align:left;background:#fff;color:var(--ink);border:2px solid var(--line);padding:12px 14px;margin-top:10px}
.tk .op.ok{background:#d9f0dd;border-color:var(--leaf)}
.tk .op.no{background:#fbd6d0;border-color:var(--red)}
.tk .op:disabled{cursor:default}
.tk .lados{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tk .lados .op{text-align:center;font-weight:700}
.tk .chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.tk .chips button{background:#fff;border:2px solid var(--line);padding:6px 13px;min-height:44px}
.tk .chips button[aria-pressed=true]{background:var(--ched);border-color:#c98a00;font-weight:500}
.tk .chips .miss{border:2px dashed var(--red)}
.tk .chips .bad{background:#fbd6d0!important;border-color:var(--red);text-decoration:line-through}
.tk .chips .good{background:#d9f0dd!important;border-color:var(--leaf)}
.tk .seq{margin:12px 0 0;padding:0;list-style:none}
.tk .seq button{display:grid;grid-template-columns:30px minmax(0,1fr);gap:10px;align-items:center;width:100%;text-align:left;background:#fff;border:2px solid var(--line);padding:8px 12px;margin-top:8px}
.tk .seq i{width:30px;height:30px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-style:normal;font-weight:700}
.tk .seq .on{background:#fff0c9;border-color:#c98a00}
.tk .seq .good{background:#d9f0dd;border-color:var(--leaf)}
.tk .seq .bad{background:#fbd6d0;border-color:var(--red)}
.tk .res{border-radius:16px;padding:14px 16px;margin-top:14px;background:#d9f0dd;color:#123d27}
.tk .res.no{background:#fbd6d0;color:#5d0f12}
.tk .res b{display:block}
.tk .conta{display:flex;justify-content:space-between;align-items:baseline;background:var(--deep);border-radius:14px;padding:10px 16px;margin-bottom:12px}
.tk .conta b{font:400 26px/1 "Lilita One",Rubik,sans-serif;color:var(--ched)}
.tk .cli{font-size:19px;line-height:1.35;font-weight:500;background:#fbe3bd;border-radius:18px 18px 18px 4px;padding:14px 16px;margin:10px 0 4px}
.tk .cracha{text-align:center}
.tk .cracha>svg{height:180px;width:100%}
.tk .selo{font:400 64px/1 "Lilita One",Rubik,sans-serif;color:var(--red);margin:10px 0 0!important}
.tk .rod{font-size:14px;margin-top:18px;color:#ffe3d0}
@keyframes tkpop{from{transform:translateY(10px);opacity:.3}to{transform:none;opacity:1}}
.tk .card h2.m{font-size:25px}
.tk .cracha>div>svg{height:180px;width:100%}
.tk .claro{background:var(--cream)}
.tk .hoje{background:var(--ched);color:#34140f;border-radius:18px;padding:14px 18px;margin:12px 0}
.tk .hoje b{display:block;font:400 22px/1.2 "Lilita One",Rubik,sans-serif}
.tk input{width:100%;min-height:48px;border:2px solid var(--line);border-radius:14px;padding:0 14px;background:#fff;color:#34140f}
/* ouvir, desenhos para escolher e faixas */
.tk .ouvir{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.tk .ouvir button{display:inline-flex;align-items:center;gap:8px;background:#1f6b45;color:#fff;font-weight:700;padding:0 18px}
.tk .ouvir label{display:inline-flex;align-items:center;gap:8px;min-height:44px}
.tk .ouvir input{width:22px;min-height:22px;height:22px;accent-color:#1f6b45}
.tk .figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:10px}
.tk .figs .op{text-align:center;font-weight:700}
.tk .figs svg{display:block;width:100%;height:96px;margin-bottom:4px}
.tk .kong{display:block;height:230px;width:auto;margin:0 auto 8px;max-width:100%;object-fit:contain}
.tk .fx{width:84px;height:30px;flex:none}
@media (prefers-reduced-motion:reduce){.tk *{animation:none!important;transition:none!important}}
`;

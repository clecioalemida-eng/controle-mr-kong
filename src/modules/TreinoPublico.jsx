// ===== src/modules/TreinoPublico.jsx =====
//
// O que abre no celular da equipe: #treino/<código da pessoa>.
//
// Sem login. O código é só dela e não dá acesso a mais nada do painel: o
// banco responde duas coisas, os treinos dela e a gravação da nota
// (migração 292).
import React, { useState, useEffect, useCallback } from "react";
import { supabase } from "../lib/supabaseClient";
import { TREINOS } from "../lib/treinos";
import TreinoJogo from "./TreinoJogo";

const MOTIVOS = {
  link: "Este link não vale mais. Peça um novo para a gerente.",
  ordem: "Faça antes a fase anterior.",
  dados: "O treino mudou. Feche e abra o link de novo.",
};

export default function TreinoPublico({ token }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(null);

  const carregar = useCallback(async () => {
    setErro("");
    const { data, error } = await supabase.rpc("treino_abrir", { p_token: token });
    if (error) { setErro("Sem conexão. Confira a internet e tente de novo."); return; }
    if (!data.ok) { setErro(MOTIVOS.link); return; }
    const treinos = data.treinos.filter((t) => TREINOS[t.treino]);
    setD({ ...data, treinos });
    if (treinos.length === 1) setAberto(treinos[0].treino);
  }, [token]);
  useEffect(() => { carregar(); }, [carregar]);

  const atual = d?.treinos.find((t) => t.treino === aberto);
  if (atual) {
    return (
      <TreinoJogo key={aberto} treino={aberto} notas={atual.notas} nome={d.nome}
        aoSair={d.treinos.length > 1 ? () => setAberto(null) : null} rotuloSair="Ver meus treinos"
        aoTerminar={async (fase, acertos) => {
          const { data, error } = await supabase.rpc("treino_salvar", { p_token: token, p_treino: aberto, p_fase: fase, p_acertos: acertos });
          if (error) throw new Error("Confira a internet e toque em Salvar de novo.");
          if (!data.ok) throw new Error(MOTIVOS[data.motivo] || "Tente de novo.");
          setD((x) => ({ ...x, treinos: x.treinos.map((t) => (t.treino === aberto ? { ...t, notas: { ...t.notas, [fase]: data.melhor } } : t)) }));
          return data;
        }} />
    );
  }

  return (
    <div style={fundo}>
      <div style={{ maxWidth: 480, margin: "0 auto" }}>
        <img src="/icons/logo-full.png" alt="Mr. Kong" style={{ display: "block", width: 170, margin: "0 auto 22px", background: "#FFF6E6", borderRadius: 18, padding: 12, boxSizing: "border-box" }} />
        {erro && <div role="alert" style={caixa}><p style={{ margin: "0 0 14px" }}>{erro}</p><button onClick={carregar} style={botao}>Tentar de novo</button></div>}
        {!erro && !d && <p style={{ textAlign: "center" }}>Abrindo seu treino…</p>}
        {d && !d.treinos.length && <div style={caixa}>Oi, {d.nome}! Ainda não há treino para o seu setor. Fale com a gerente.</div>}
        {d && d.treinos.length > 1 && (
          <>
            <h1 style={{ fontSize: 28, margin: "0 0 14px" }}>Oi, {d.nome}! Estes são os seus treinos.</h1>
            {d.treinos.map((t) => {
              const f = TREINOS[t.treino].f, ok = f.filter((_, i) => (t.notas[i] ?? 0) >= 70).length;
              return (
                <button key={t.treino} onClick={() => setAberto(t.treino)} style={{ ...caixa, width: "100%", border: 0, font: "inherit", textAlign: "left", display: "grid", gridTemplateColumns: "76px minmax(0,1fr)", gap: 14, alignItems: "center", marginBottom: 12, cursor: "pointer" }}>
                  <span dangerouslySetInnerHTML={{ __html: TREINOS[t.treino].d }} />
                  <span><b style={{ fontSize: 19 }}>{TREINOS[t.treino].n}</b><br />{ok === f.length ? "Completo" : `${ok} de ${f.length} fases`}</span>
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

const fundo = { minHeight: "100dvh", boxSizing: "border-box", padding: "32px 16px", background: "#B9232B", color: "#FFF6E6", font: "17px/1.5 'Rubik','Inter',system-ui,sans-serif" };
const caixa = { background: "#FFF6E6", color: "#34140F", borderRadius: 20, padding: 18, boxSizing: "border-box" };
const botao = { width: "100%", minHeight: 48, border: 0, borderRadius: 14, background: "#FFC23D", color: "#34140F", font: "inherit", fontWeight: 700, cursor: "pointer" };

// ===== src/modules/MeuTreino.jsx =====
//
// "Meu treino" dentro do painel: a mesma tela do link, para quem entra com
// login. Quem liga o login à pessoa é a gestão, em Treinamentos › Equipe.
import React, { useState, useEffect } from "react";
import { ChevronLeft, Loader2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import TreinoPublico from "./TreinoPublico";

export default function MeuTreino({ onVoltar }) {
  const [token, setToken] = useState(undefined);
  const [erro, setErro] = useState("");
  useEffect(() => {
    supabase.rpc("treino_meu").then(({ data, error }) => { if (error) setErro("Não deu para abrir. Confira a internet e tente de novo."); setToken(data || null); });
  }, []);
  if (token) return <TreinoPublico token={token} aoVoltar={onVoltar} />;
  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", color: "#231A18", background: "#FBF6EC", minHeight: "100vh", padding: 20, boxSizing: "border-box" }}>
      <div className="app-shell">
        <button onClick={onVoltar} aria-label="Voltar" style={{ width: 44, height: 44, borderRadius: 8, border: "1px solid #E9DFCE", background: "#FFFFFF", cursor: "pointer" }}><ChevronLeft size={18} /></button>
        <p style={{ marginTop: 18, lineHeight: 1.5 }}>{token === undefined ? <><Loader2 size={16} /> Abrindo seu treino…</> : erro || "Seu login ainda não está ligado ao seu nome. Peça para a gerente ligar em Treinamentos, no ajuste do seu nome."}</p>
      </div>
    </div>
  );
}

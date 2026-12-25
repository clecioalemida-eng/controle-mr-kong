// ===== src/modules/Ponto.jsx =====
//
// Módulo Ponto: a porta de entrada e as abas.
//   Bater ponto      → a tela do tablet (rosto ou PIN)
//   Registros        → o dia de cada um, correção e conferência de foto
//   Conferência      → quem usou o PIN e se era a pessoa
//   Rostos e PIN     → cadastro da equipe
//
// Quem só tem "Bater ponto" (a conta do tablet) cai direto na câmera, em
// tela cheia e sem abas.
import React, { useState, useEffect, useCallback } from "react";
import { ChevronLeft } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeVer, podeEditar } from "../lib/permissoes";
import PontoBater from "./PontoBater";
import PontoRegistros from "./PontoRegistros";
import PontoConferencia from "./PontoConferencia";
import PontoRostos from "./PontoRostos";

const ABAS = [
  { chave: "bater", label: "Bater ponto", perm: "ponto.bater" },
  { chave: "registros", label: "Registros", perm: "ponto.registros" },
  { chave: "rostos", label: "Rostos e PIN", perm: "ponto.rostos" },
];

export default function Ponto({ permissoes, abaInicial, onAba, onVoltar, onAbrirTela }) {
  // Conferência não é por cargo: só quem está na lista do administrativo
  // (Clécio e Cristiane) recebe o número. Para os outros vem vazio e a aba
  // nem aparece.
  const [aConferir, setAConferir] = useState(null);
  const base = ABAS.filter((a) => podeVer(permissoes, a.perm));
  const abas = aConferir == null ? base : [...base.filter((a) => a.chave !== "rostos"),
    { chave: "conferencia", label: "Conferência" }, ...base.filter((a) => a.chave === "rostos")];
  const soBater = abas.length === 1 && abas[0].chave === "bater";
  const [aba, setAbaInterna] = useState(() => {
    if (abas.some((a) => a.chave === abaInicial)) return abaInicial;
    if (abaInicial === "conferencia" && !soBater) return "conferencia";
    return soBater ? "bater" : (abas.find((a) => a.chave !== "bater") || abas[0])?.chave;
  });
  const setAba = (a) => { setAbaInterna(a); if (onAba) onAba(a, null); };

  const contar = useCallback(async () => {
    if (soBater) return;
    const { data, error } = await supabase.rpc("ponto_a_conferir");
    setAConferir(error ? null : data);
  }, [soBater]);
  useEffect(() => { contar(); }, [contar, aba]);

  if (aba === "bater" && abas.some((a) => a.chave === "bater")) {
    return <PontoBater onSair={soBater ? onVoltar : () => setAba(abas.find((a) => a.chave !== "bater").chave)} />;
  }

  return (
    <div style={pagina}>
      <div className="app-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <button onClick={onVoltar} style={botaoIcone} aria-label="Voltar"><ChevronLeft size={18} /></button>
          <div style={{ fontWeight: 800, fontSize: 17, color: "#22231F" }}>Ponto</div>
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
          {abas.map((a) => (
            <button key={a.chave} onClick={() => setAba(a.chave)}
              style={{ ...botaoAba, ...(aba === a.chave ? { background: "#C72B2E", borderColor: "#C72B2E", color: "#FFFFFF" } : {}) }}>
              {a.label}{a.chave === "conferencia" && aConferir > 0 ? ` (${aConferir})` : ""}
            </button>
          ))}
        </div>
        {aba === "registros" && <PontoRegistros editar={podeEditar(permissoes, "ponto.registros")}
          onAbrirEscala={podeVer(permissoes, "gente.escala") ? () => onAbrirTela("gente", "premiacao") : null}
          onConferir={aConferir == null ? null : () => setAba("conferencia")} />}
        {aba === "conferencia" && <PontoConferencia onMudou={contar} />}
        {aba === "rostos" && <PontoRostos editar={podeEditar(permissoes, "ponto.rostos")} />}
      </div>
    </div>
  );
}

const pagina = { fontFamily: "'Inter', system-ui, sans-serif", background: "#F6F1E7", padding: 20, minHeight: "100vh", boxSizing: "border-box" };
const botaoIcone = {
  width: 44, height: 44, borderRadius: 8, border: "1px solid #E8E2D2", background: "#FFFFFF",
  display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#22231F",
};
const botaoAba = {
  minHeight: 44, padding: "0 16px", borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#E8E2D2", background: "#FFFFFF",
  color: "#5E5B4F", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
};

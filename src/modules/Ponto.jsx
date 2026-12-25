// ===== src/modules/Ponto.jsx =====
//
// Módulo Ponto: a porta de entrada e as três abas.
//   Bater ponto      → a tela do tablet (rosto ou PIN)
//   Registros        → o dia de cada um, correção e conferência de foto
//   Rostos e PIN     → cadastro da equipe
//
// Quem só tem "Bater ponto" (a conta do tablet) cai direto na câmera, em
// tela cheia e sem abas.
import React, { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { podeVer, podeEditar } from "../lib/permissoes";
import PontoBater from "./PontoBater";
import PontoRegistros from "./PontoRegistros";
import PontoRostos from "./PontoRostos";

const ABAS = [
  { chave: "bater", label: "Bater ponto", perm: "ponto.bater" },
  { chave: "registros", label: "Registros", perm: "ponto.registros" },
  { chave: "rostos", label: "Rostos e PIN", perm: "ponto.rostos" },
];

export default function Ponto({ permissoes, abaInicial, onAba, onVoltar, onAbrirTela }) {
  const abas = ABAS.filter((a) => podeVer(permissoes, a.perm));
  const soBater = abas.length === 1 && abas[0].chave === "bater";
  const [aba, setAbaInterna] = useState(() => {
    if (abas.some((a) => a.chave === abaInicial)) return abaInicial;
    return soBater ? "bater" : (abas.find((a) => a.chave !== "bater") || abas[0])?.chave;
  });
  const setAba = (a) => { setAbaInterna(a); if (onAba) onAba(a, null); };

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
              {a.label}
            </button>
          ))}
        </div>
        {aba === "registros" && <PontoRegistros editar={podeEditar(permissoes, "ponto.registros")}
          onAbrirEscala={podeVer(permissoes, "gente.escala") ? () => onAbrirTela("gente", "premiacao") : null} />}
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

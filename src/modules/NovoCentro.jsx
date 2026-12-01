// ===== NovoCentro.jsx =====
// O "+ Criar novo centro" dos menus de "não é estoque": na fila "Arrumar o
// cadastro" (Supply Chain) e no "Não é insumo" da conferência de notas.
//
// Cria o centro na mesma lista do DRE → Listas → Centros de custo, e já
// devolve o centro criado para a tela usar no item que estava aberto.

import React, { useState } from "react";
import { criarCentroDespesa } from "../lib/centrosCusto";

// onCriado({ centro, lista }) — centro = { valor, rotulo }; lista = centros atualizados
// modo "linha": a última linha de um menu; modo "pilula": ao lado das pílulas
export default function NovoCentro({ onCriado, modo = "linha" }) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  const [gravando, setGravando] = useState(false);

  const criar = async () => {
    if (gravando) return;
    setGravando(true); setErro("");
    try {
      const r = await criarCentroDespesa(nome);
      setAberto(false); setNome("");
      await onCriado(r);
    } catch (e) {
      setErro(e?.message || String(e));
    }
    setGravando(false);
  };

  if (!aberto) {
    return modo === "pilula" ? (
      <button onClick={(e) => { e.stopPropagation(); setAberto(true); }}
        style={{ fontSize: 12, borderRadius: 999, padding: "5px 11px", cursor: "pointer", fontFamily: "inherit",
                 border: "1px dashed #8A8778", background: "#FFFFFF", color: "#22231F" }}>
        + Novo centro
      </button>
    ) : (
      <div onClick={(e) => { e.stopPropagation(); setAberto(true); }}
        style={{ borderTop: "1px solid #EFE9DA", marginTop: 4, padding: "8px 12px 6px", fontSize: 12.5, fontWeight: 700, color: "#22231F", cursor: "pointer" }}>
        + Criar novo centro
      </div>
    );
  }

  return (
    <div onClick={(e) => e.stopPropagation()}
      style={modo === "pilula"
        ? { width: "100%", marginTop: 4 }
        : { borderTop: "1px solid #EFE9DA", marginTop: 4, padding: "8px 12px 6px" }}>
      {modo !== "pilula" && <div style={{ fontSize: 12.5, fontWeight: 700, color: "#22231F", marginBottom: 6 }}>+ Criar novo centro</div>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <input autoFocus value={nome} placeholder="Ex.: Limpeza e higiene" disabled={gravando}
          onChange={(e) => { setNome(e.target.value); setErro(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") criar(); if (e.key === "Escape") setAberto(false); }}
          style={{ flex: 1, minWidth: 150, padding: "6px 9px", borderRadius: 7, border: "1px solid #C9C2AE", fontSize: 12.5, fontFamily: "inherit" }} />
        <button onClick={criar} disabled={gravando}
          style={{ background: "#22231F", color: "#F3EFE3", border: "none", borderRadius: 7, padding: "6px 11px", fontSize: 11.5, fontWeight: 700,
                   cursor: gravando ? "default" : "pointer", opacity: gravando ? 0.5 : 1, fontFamily: "inherit" }}>
          {gravando ? "Criando…" : "Criar e usar"}
        </button>
        <button onClick={() => { setAberto(false); setErro(""); }}
          style={{ background: "none", border: "none", color: "#8A8778", fontSize: 11.5, cursor: "pointer", fontFamily: "inherit" }}>
          cancelar
        </button>
      </div>
      {erro
        ? <div style={{ fontSize: 11.5, color: "#A32D2D", marginTop: 6 }}>{erro}</div>
        : <div style={{ fontSize: 11, color: "#8A8778", marginTop: 6 }}>Entra na lista do DRE → Listas e já vale para o Contas a pagar.</div>}
    </div>
  );
}

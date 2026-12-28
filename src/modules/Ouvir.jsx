// ===== src/modules/Ouvir.jsx =====
//
// Botão que lê a tela em voz alta, com a voz do próprio aparelho. Nada é
// enviado para fora. "Ler sozinho" vale até a pessoa desmarcar, neste
// aparelho.
import React, { useState, useEffect, useCallback } from "react";
import { Volume2, Square } from "lucide-react";

const TEM = typeof window !== "undefined" && "speechSynthesis" in window;
let sozinho = false;
try { sozinho = localStorage.getItem("treino-ler-sozinho") === "1"; } catch { /* sem armazenamento */ }

const BLOCOS = "h1,h2,h3,p,li,.row,.letra,.duo>div,.op,.chips button,.fala,.res";
function textos(raiz, so) {
  const els = [...raiz.querySelectorAll(so || BLOCOS)];
  return els.filter((e) => !els.some((o) => o !== e && o.contains(e))).map((e) => (e.innerText || "")
    // Siglas viram palavra: "O.R.A." é lida "ora".
    .replace(/(?:[A-ZÀ-Ü]\.){2,}/g, (m) => m.replace(/\./g, "").toLowerCase())
    .replace(/\n+/g, ". ").replace(/−/g, "menos ").replace(/(\d) ?g\b/g, "$1 gramas").replace(/(\d) ?ml\b/g, "$1 mililitros").replace(/(\d) ?min\b/g, "$1 minutos").trim()).filter(Boolean);
}

// alvo: ref do que será lido. chave: muda quando a tela muda. so: seletor
// do que "Ler sozinho" lê (a resposta, por exemplo).
export default function Ouvir({ alvo, chave, so }) {
  const [auto, setAuto] = useState(sozinho);
  const [falando, setFalando] = useState(false);
  const falar = useCallback((sel) => {
    if (!TEM || !alvo.current) return;
    const s = window.speechSynthesis;
    s.cancel();
    const l = textos(alvo.current, sel);
    if (!l.length) return;
    const voz = s.getVoices().find((v) => /^pt[-_]BR/i.test(v.lang));
    l.forEach((t, i) => {
      const u = new SpeechSynthesisUtterance(t);
      u.lang = "pt-BR"; u.rate = 0.95; if (voz) u.voice = voz;
      if (i === l.length - 1) { u.onend = () => setFalando(false); }
      u.onerror = () => setFalando(false);
      s.speak(u);
    });
    setFalando(true);
  }, [alvo]);
  // Mudou a tela: para a leitura antiga e, se for o caso, lê a nova.
  useEffect(() => {
    if (!TEM) return undefined;
    if (sozinho) falar(so); else setFalando(false);
    return () => window.speechSynthesis.cancel();
  }, [chave, so, falar]);
  if (!TEM) return null;
  const parar = () => { window.speechSynthesis.cancel(); setFalando(false); };
  return (
    <div className="ouvir">
      <button type="button" onClick={() => (falando ? parar() : falar())}>{falando ? <Square size={18} /> : <Volume2 size={20} />}{falando ? "Parar" : "Ouvir"}</button>
      <label><input type="checkbox" checked={auto} onChange={(e) => {
        sozinho = e.target.checked; setAuto(sozinho);
        try { localStorage.setItem("treino-ler-sozinho", sozinho ? "1" : "0"); } catch { /* sem armazenamento */ }
        if (sozinho) falar(so); else parar();
      }} />Ler sozinho</label>
    </div>
  );
}

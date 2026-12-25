// ===== src/modules/PontoRostos.jsx =====
//
// Cadastro do ponto: três fotos (frente, um lado, outro lado), PIN e o
// termo assinado. As fotos NÃO são guardadas: cada uma vira uma lista de
// números, e só ela vai para o banco. Quem não assinar o termo usa só PIN.
import React, { useState, useEffect, useRef, useCallback } from "react";
import { Loader2, Check, ChevronLeft } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { prepararRosto, lerRosto, abrirCamera, tirarFoto } from "../lib/rosto";

const POSES = [["De frente", "Olhe reto para a câmera"], ["Um lado", "Vire um pouco o rosto para um lado"], ["Outro lado", "Vire um pouco para o outro lado"]];
const PROBLEMA = { sem_rosto: "Não achei o rosto. Centralize e tente de novo.", varios: "Tem mais de uma pessoa na foto.", longe: "Chegue mais perto da câmera." };
const CARGO = { garcom: "Garçom", interno: "Equipe interna", caixa: "Caixa", bar: "Bar", chapa: "Chapa", espeteiro: "Espeteiro", cozinha: "Cozinha", limpeza: "Limpeza", gerente: "Gerente" };

export default function PontoRostos({ editar }) {
  const [equipe, setEquipe] = useState(null);
  const [erro, setErro] = useState("");
  const [pessoa, setPessoa] = useState(null);
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("ponto_pessoas");
    if (error) setErro(error.message);
    setEquipe(data || []);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (pessoa) return <Cadastro pessoa={pessoa} onFim={() => { setPessoa(null); carregar(); }} />;
  if (!equipe) return <div style={cartao}><Loader2 size={16} /> Carregando…</div>;
  const prontos = equipe.filter((p) => p.tem_pin).length;
  return (
    <div>
      {erro && <div role="alert" style={caixaErro}>{erro}</div>}
      <div style={{ fontSize: 14, color: "#5E5B4F", marginBottom: 10 }}><b style={{ color: "#22231F" }}>{prontos} de {equipe.length}</b> já podem bater ponto</div>
      <div style={{ ...cartao, padding: 0 }}>
        {equipe.map((p, i) => (
          <div key={p.pessoa_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #F0EBDD" : "none" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{p.nome}</div>
              <div style={{ fontSize: 13, color: p.tem_pin ? "#5E5B4F" : "#8E2420" }}>
                {CARGO[p.papel] || ""} · {p.fotos > 0 ? "rosto e PIN" : p.tem_pin ? "só PIN" : "sem cadastro"}
              </div>
            </div>
            {editar && <button onClick={() => setPessoa(p)} style={p.tem_pin ? botao : botaoEscuro}>{p.tem_pin ? "Mudar" : "Cadastrar"}</button>}
          </div>
        ))}
        {equipe.length === 0 && <div style={{ padding: 14, fontSize: 14 }}>Cadastre as pessoas em Gente e Gestão primeiro.</div>}
      </div>
    </div>
  );
}

function Cadastro({ pessoa, onFim }) {
  const video = useRef(null);
  const [fotos, setFotos] = useState([null, null, null]); // { descritor, url }
  const [termo, setTermo] = useState(false);
  const [pin, setPin] = useState("");
  const [camera, setCamera] = useState("fechada"); // fechada | abrindo | aberta
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const fluxo = useRef(null);
  const vivo = useRef(true);
  const vez = fotos.findIndex((f) => !f);
  const parar = () => { fluxo.current?.getTracks().forEach((t) => t.stop()); fluxo.current = null; };
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; parar(); }; }, []);
  // Tirou as três: solta a câmera.
  useEffect(() => { if (vez === -1) { parar(); setCamera("fechada"); } }, [vez]);

  const abrir = async () => {
    setErro(""); setCamera("abrindo");
    try {
      const f = await abrirCamera();
      if (!vivo.current) { f.getTracks().forEach((t) => t.stop()); return; }
      fluxo.current = f;
      video.current.srcObject = f;
      await video.current.play();
      await prepararRosto();
      if (vivo.current) setCamera("aberta");
    } catch (e) { parar(); if (vivo.current) { setErro(e.message || String(e)); setCamera("fechada"); } }
  };
  const fotografar = async () => {
    setOcupado(true); setErro("");
    try {
      const r = await lerRosto(video.current);
      if (r.situacao !== "ok") { setErro(PROBLEMA[r.situacao]); return; }
      // As três precisam ser da mesma pessoa.
      const base = fotos.find(Boolean);
      if (base && Math.sqrt(base.descritor.reduce((s, v, i) => s + (v - r.descritor[i]) ** 2, 0)) > 0.55) {
        setErro("Esta foto ficou diferente das outras. Vire menos o rosto e tente de novo."); return;
      }
      const blob = await tirarFoto(video.current);
      setFotos((a) => a.map((f, i) => (i === vez ? { descritor: r.descritor, url: URL.createObjectURL(blob) } : f)));
    } catch (e) { setErro(e.message || String(e)); } finally { setOcupado(false); }
  };
  const tiradas = fotos.filter(Boolean);
  const salvar = async () => {
    setErro("");
    if (tiradas.length > 0 && tiradas.length < 3) { setErro("Tire as três fotos ou apague as que tirou."); return; }
    if (tiradas.length === 3 && !termo) { setErro("Marque que a pessoa assinou o termo, ou apague as fotos e use só o PIN."); return; }
    if (!pessoa.tem_pin && pin.length !== 4) { setErro("Crie um PIN de 4 números."); return; }
    if (pin && pin.length !== 4) { setErro("O PIN precisa ter 4 números."); return; }
    if (tiradas.length === 0 && !pin) { onFim(); return; }
    setOcupado(true);
    const { error } = await supabase.rpc("ponto_salvar_cadastro", {
      p_pessoa: pessoa.pessoa_id, p_descritores: tiradas.map((f) => f.descritor), p_pin: pin || null, p_termo: termo,
    });
    setOcupado(false);
    if (error) { setErro(error.message); return; }
    onFim();
  };
  const apagarRosto = async () => {
    if (!window.confirm(`Apagar o rosto de ${pessoa.nome}? Ela passa a bater só com PIN.`)) return;
    const { error } = await supabase.rpc("ponto_apagar_rosto", { p_pessoa: pessoa.pessoa_id });
    if (error) { setErro(error.message); return; }
    onFim();
  };

  return (
    <div style={{ maxWidth: 480, display: "grid", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button onClick={onFim} style={{ ...botao, padding: "0 12px" }} aria-label="Voltar para a lista"><ChevronLeft size={18} /></button>
        <div><b style={{ fontSize: 18 }}>{pessoa.nome}</b><div style={{ fontSize: 13, color: "#5E5B4F" }}>{CARGO[pessoa.papel] || ""}</div></div>
      </div>
      <div style={{ ...cartao, display: "grid", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, textAlign: "center", fontSize: 13 }}>
          {POSES.map(([nome], i) => (
            <div key={nome}>
              <div style={{ aspectRatio: "3 / 4", borderRadius: 10, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", color: "#6E6A5C",
                border: fotos[i] ? "2px solid #185FA5" : i === vez && camera === "aberta" ? "2px solid #C72B2E" : "2px dashed #CFC7B2" }}>
                {fotos[i] ? <img src={fotos[i].url} alt={nome} style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }} /> : i + 1}
              </div>
              <div style={{ marginTop: 4 }}>{nome}</div>
            </div>
          ))}
        </div>
        <video ref={video} playsInline muted style={{ width: "100%", maxHeight: 300, objectFit: "cover", borderRadius: 10, transform: "scaleX(-1)", display: camera === "fechada" ? "none" : "block", background: "#231A18" }} />
        {camera === "abrindo" && <div style={{ fontSize: 14 }}>Preparando a câmera…</div>}
        {camera === "aberta" && vez >= 0 && (
          <>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{POSES[vez][1]}</div>
            <button onClick={fotografar} disabled={ocupado} style={botaoEscuro}>{ocupado ? "Olhando…" : `Tirar foto ${vez + 1} de 3`}</button>
          </>
        )}
        {camera === "fechada" && vez >= 0 && <button onClick={abrir} style={botaoEscuro}>{pessoa.fotos > 0 ? "Tirar fotos novas" : "Abrir a câmera"}</button>}
        {tiradas.length > 0 && <button onClick={() => setFotos([null, null, null])} style={botao}>Apagar as fotos e recomeçar</button>}
        <label htmlFor="ponto-termo" style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.45 }}>
          <input id="ponto-termo" type="checkbox" checked={termo} onChange={(e) => setTermo(e.target.checked)} style={{ width: 24, height: 24, margin: 0, flex: "none", accentColor: "#C72B2E" }} />
          A pessoa recebeu e assinou o termo sobre o uso do rosto no ponto. Sem o termo, ela usa só o PIN.
        </label>
      </div>
      <label htmlFor="ponto-novo-pin" style={{ ...cartao, fontSize: 14, fontWeight: 700 }}>{pessoa.tem_pin ? "Trocar o PIN (deixe em branco para manter)" : "PIN de 4 números"}
        <input id="ponto-novo-pin" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          placeholder="A própria pessoa digita" style={campo} />
      </label>
      {erro && <div role="alert" style={caixaErro}>{erro}</div>}
      <button onClick={salvar} disabled={ocupado} style={{ ...botaoEscuro, background: "#C72B2E", borderColor: "#C72B2E", minHeight: 54, fontSize: 17, display: "flex", gap: 8, alignItems: "center", justifyContent: "center" }}><Check size={18} /> Salvar cadastro</button>
      {pessoa.fotos > 0 && <button onClick={apagarRosto} style={{ ...botao, color: "#8E2420" }}>Apagar o rosto cadastrado</button>}
    </div>
  );
}

const cartao = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, color: "#22231F" };
const campo = { display: "block", width: "100%", boxSizing: "border-box", height: 48, marginTop: 6, padding: "0 12px", borderRadius: 8, border: "1px solid #CFC7B2", fontSize: 17, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit" };
const botao = { minHeight: 44, padding: "0 14px", borderRadius: 8, border: "1px solid #CFC7B2", background: "#FFFFFF", color: "#22231F", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const botaoEscuro = { ...botao, background: "#22231F", borderColor: "#22231F", color: "#FFFFFF" };
const caixaErro = { background: "#FBE9E7", border: "1px solid #E0A29C", color: "#7A1F1B", borderRadius: 10, padding: "10px 12px", fontSize: 14, lineHeight: 1.45 };

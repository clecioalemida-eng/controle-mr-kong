// ===== src/modules/PontoRegistros.jsx =====
//
// O ponto do dia: batidas de cada um, horas trabalhadas, correção e
// conferência das batidas por PIN.
//
// Fechou as batidas, as horas já vão para a Escala do dia (Gente e
// Gestão), que calcula o valor pela Matriz de cargos. Aqui não se mexe em
// dinheiro.
import React, { useState, useEffect, useCallback } from "react";
import { ChevronLeft, ChevronRight, Loader2, Pencil, Camera } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const BATIDAS = [["entrada", "Entrada"], ["saida_intervalo", "Saída intervalo"], ["volta", "Volta"], ["saida", "Saída"]];
const NOME = Object.fromEntries(BATIDAS);
const CARGO = { garcom: "Garçom", interno: "Equipe interna", caixa: "Caixa", bar: "Bar", chapa: "Chapa", espeteiro: "Espeteiro", cozinha: "Cozinha", limpeza: "Limpeza", gerente: "Gerente" };
const p2 = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hhmm = (m) => (m == null ? "—" : `${Math.floor(m / 60)}h${p2(m % 60)}`);
// A noite vale pelo dia em que abriu: antes das 5h ainda é ontem.
function noiteDeHoje() { const d = new Date(); d.setHours(d.getHours() - 5); return iso(d); }
function andar(dia, n) { const [a, m, d] = dia.split("-").map(Number); return iso(new Date(a, m - 1, d + n)); }

export default function PontoRegistros({ editar, onAbrirEscala, onConferir }) {
  const [dia, setDia] = useState(noiteDeHoje());
  const [linhas, setLinhas] = useState([]);
  const [equipe, setEquipe] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [corrigindo, setCorrigindo] = useState(null); // { pessoa_id, nome, tipo, hora, motivo }
  const [salvando, setSalvando] = useState(false);
  const [foto, setFoto] = useState(null);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro("");
    const [r, e] = await Promise.all([supabase.rpc("ponto_do_dia", { p_dia: dia }), supabase.rpc("ponto_pessoas")]);
    if (r.error) setErro(r.error.message);
    setLinhas([...(r.data || [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })));
    setEquipe(e.data || []);
    setCarregando(false);
  }, [dia]);
  useEffect(() => { setCorrigindo(null); carregar(); }, [carregar]);

  const verFoto = async (l, b) => {
    const { data, error } = await supabase.storage.from("ponto-fotos").createSignedUrl(b.foto, 120);
    if (error) { setErro("Não consegui abrir a foto: " + error.message); return; }
    setFoto({ url: data.signedUrl, nome: l.nome, batida: b });
  };
  const conferir = async (b) => {
    const { error } = await supabase.rpc("ponto_conferir", { p_batida: b.id });
    setFoto(null);
    if (error) { setErro(error.message); return; }
    carregar();
  };
  const salvar = async (apagar) => {
    const c = corrigindo;
    if (!c.pessoa_id) { setErro("Escolha a pessoa."); return; }
    if (!apagar && !c.hora) { setErro("Informe o horário."); return; }
    setSalvando(true); setErro("");
    const { error } = await supabase.rpc("ponto_corrigir", {
      p_pessoa: c.pessoa_id, p_dia: dia, p_tipo: c.tipo, p_hora: apagar ? null : c.hora, p_motivo: c.motivo,
    });
    setSalvando(false);
    if (error) { setErro(error.message); return; }
    setCorrigindo(null); carregar();
  };

  const fechado = linhas.some((l) => l.fechado);
  const passou = dia < noiteDeHoje();
  const completos = linhas.filter((l) => l.trabalhado_min != null);
  const total = completos.reduce((s, l) => s + l.trabalhado_min, 0);

  const formulario = corrigindo && (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #E8E2D2", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {corrigindo.avulsa && (
          <label style={rotulo}>Pessoa
            <select id="ponto-pessoa" value={corrigindo.pessoa_id} onChange={(e) => setCorrigindo({ ...corrigindo, pessoa_id: e.target.value })} style={campo}>
              <option value="">Escolha…</option>
              {equipe.map((p) => <option key={p.pessoa_id} value={p.pessoa_id}>{p.nome}</option>)}
            </select>
          </label>
        )}
        <label style={rotulo}>Batida
          <select id="ponto-batida" value={corrigindo.tipo} onChange={(e) => {
            const l = linhas.find((x) => x.pessoa_id === corrigindo.pessoa_id);
            setCorrigindo({ ...corrigindo, tipo: e.target.value, hora: l?.[e.target.value] || "" });
          }} style={campo}>
            {BATIDAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </label>
        <label style={rotulo}>Horário certo
          <input id="ponto-horario" type="time" value={corrigindo.hora} onChange={(e) => setCorrigindo({ ...corrigindo, hora: e.target.value })} style={campo} />
        </label>
      </div>
      <label style={rotulo}>Motivo
        <input id="ponto-motivo" value={corrigindo.motivo} placeholder="Ex.: esqueceu de bater" onChange={(e) => setCorrigindo({ ...corrigindo, motivo: e.target.value })} style={campo} />
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={() => salvar(false)} disabled={salvando} style={botaoEscuro}>{salvando ? "Salvando…" : "Salvar correção"}</button>
        {linhas.find((x) => x.pessoa_id === corrigindo.pessoa_id)?.[corrigindo.tipo] && (
          <button onClick={() => salvar(true)} disabled={salvando} style={{ ...botao, color: "#8E2420" }}>Apagar esta batida</button>
        )}
        <button onClick={() => { setCorrigindo(null); setErro(""); }} style={botao}>Cancelar</button>
      </div>
    </div>
  );

  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <button onClick={() => setDia(andar(dia, -1))} style={{ ...botao, padding: "0 12px" }} aria-label="Dia anterior"><ChevronLeft size={18} /></button>
        <input id="ponto-dia" type="date" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} style={{ ...campo, width: 160, marginTop: 0 }} aria-label="Dia" />
        <button onClick={() => setDia(andar(dia, 1))} disabled={dia >= noiteDeHoje()} style={{ ...botao, padding: "0 12px", opacity: dia >= noiteDeHoje() ? 0.4 : 1 }} aria-label="Próximo dia"><ChevronRight size={18} /></button>
        <span style={{ flex: 1 }} />
        {onAbrirEscala && <button onClick={onAbrirEscala} style={botao}>Abrir a Escala do dia</button>}
      </div>

      {erro && <div role="alert" style={caixaErro}>{erro}</div>}
      {fechado && <div style={{ ...caixaErro, background: "#EAF1F8", borderColor: "#9DBDDC", color: "#123F6E" }}>Este dia já foi fechado na Escala do dia. Mudança de horário agora é feita por lá.</div>}

      {carregando ? <div style={{ ...cartao, display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={16} /> Carregando…</div> : (
        <>
          {linhas.length > 0 && (
            <div style={{ fontSize: 14, color: "#5E5B4F", marginBottom: 10 }}>
              <b style={{ color: "#22231F" }}>{hhmm(total)}</b> trabalhadas · {completos.length} de {linhas.length} com o ponto completo
            </div>
          )}
          <div style={{ display: "grid", gap: 10 }}>
            {linhas.map((l) => {
              const falta = passou && l.trabalhado_min == null;
              const pins = l.batidas.filter((b) => b.metodo === "pin" && !b.conferida);
              return (
                <div key={l.pessoa_id} style={{ ...cartao, ...(falta ? { background: "#FFF3D6", borderColor: "#E3B75A" } : {}) }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                    <div><b style={{ fontSize: 16 }}>{l.nome}</b> <span style={{ color: "#6E6A5C", fontSize: 13 }}>{CARGO[l.papel] || ""}</span></div>
                    <b style={{ fontSize: 20, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{hhmm(l.trabalhado_min)}</b>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
                    {BATIDAS.map(([k, n]) => {
                      const b = l.batidas.find((x) => x.tipo === k);
                      return (
                        <div key={k}>
                          <div style={{ fontSize: 12, color: "#6E6A5C" }}>{n}</div>
                          <div style={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{l[k] || "—"}</div>
                          {b?.foto && <button onClick={() => verFoto(l, b)} style={linkFoto} aria-label={`Foto de ${l.nome}, ${n}`}><Camera size={14} /> foto</button>}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ fontSize: 13, color: "#5E5B4F", marginTop: 8, lineHeight: 1.5 }}>
                    {l.intervalo_min != null && <>Intervalo de {hhmm(l.intervalo_min)}{l.intervalo_min > 180 ? <b style={{ color: "#8E2420" }}> — muito longo, confira se esqueceu a volta</b> : null}. </>}
                    {falta && <b style={{ color: "#7A4B00" }}>Falta batida: as horas só entram na Escala do dia depois de corrigir. </b>}
                    {l.batidas.some((b) => !b.foto && b.metodo !== "manual") && <>Tem batida sem foto. </>}
                  </div>
                  {onConferir && pins.length > 0 && <div style={{ fontSize: 13, color: "#7A4B00", fontWeight: 700, marginTop: 4 }}>Bateu com PIN: {pins.map((b) => NOME[b.tipo].toLowerCase()).join(", ")}. <button onClick={onConferir} style={{ ...linkFoto, display: "inline", padding: "6px 0" }}>Conferir agora</button></div>}
                  {l.correcoes.map((c, i) => (
                    <div key={i} style={{ fontSize: 12, color: "#6E6A5C", marginTop: 4 }}>
                      {NOME[c.tipo]}: {c.antes || "sem batida"} → {c.depois || "apagada"} · {c.motivo} · {c.por || "?"}, {c.em}
                    </div>
                  ))}
                  {editar && !l.fechado && corrigindo?.pessoa_id !== l.pessoa_id && (
                    <button onClick={() => { setErro(""); const t = (l.trabalhado_min == null && (["entrada", "saida"].find((k) => !l[k]) || (l.saida_intervalo ? "volta" : "saida_intervalo"))) || "entrada"; setCorrigindo({ pessoa_id: l.pessoa_id, tipo: t, hora: l[t] || "", motivo: "" }); }}
                      style={{ ...botao, marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6 }}><Pencil size={14} /> Corrigir horário</button>
                  )}
                  {corrigindo && !corrigindo.avulsa && corrigindo.pessoa_id === l.pessoa_id && formulario}
                </div>
              );
            })}
            {linhas.length === 0 && <div style={{ ...cartao, color: "#5E5B4F", fontSize: 14 }}>Ninguém bateu ponto neste dia.</div>}
            {editar && !fechado && (corrigindo?.avulsa
              ? <div style={cartao}><b>Lançar uma batida à mão</b>{formulario}</div>
              : <button onClick={() => { setErro(""); setCorrigindo({ avulsa: true, pessoa_id: "", tipo: "entrada", hora: "", motivo: "" }); }} style={botao}>Lançar batida de quem não bateu</button>)}
          </div>
        </>
      )}

      {foto && (
        <div onClick={() => setFoto(null)} style={fundoFoto}>
          <div role="dialog" aria-label="Foto da batida" onClick={(e) => e.stopPropagation()} style={{ ...cartao, maxWidth: 380, width: "100%" }}>
            <img src={foto.url} alt={`Foto da batida de ${foto.nome}`} style={{ width: "100%", borderRadius: 8, display: "block" }} />
            <div style={{ margin: "10px 0", fontSize: 14 }}><b>{foto.nome}</b> · {NOME[foto.batida.tipo]} às {foto.batida.hora} · {foto.batida.metodo === "pin" ? "PIN" : foto.batida.metodo === "manual" ? "corrigida" : "rosto"}</div>
            <div style={{ display: "flex", gap: 8 }}>
              {onConferir && foto.batida.metodo === "pin" && !foto.batida.conferida && <button onClick={() => conferir(foto.batida)} style={botaoEscuro}>É essa pessoa</button>}
              <button onClick={() => setFoto(null)} style={botao}>Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const cartao = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, color: "#22231F" };
const rotulo = { fontSize: 13, color: "#5E5B4F", flex: "1 1 130px", minWidth: 0 };
const campo = { display: "block", width: "100%", boxSizing: "border-box", height: 44, marginTop: 4, padding: "0 10px", borderRadius: 8, border: "1px solid #CFC7B2", fontSize: 16, background: "#FFFFFF", color: "#22231F", fontFamily: "inherit" };
const botao = { minHeight: 44, padding: "0 14px", borderRadius: 8, border: "1px solid #CFC7B2", background: "#FFFFFF", color: "#22231F", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const botaoEscuro = { ...botao, background: "#22231F", borderColor: "#22231F", color: "#FFFFFF" };
const linkFoto = { background: "none", border: "none", padding: "8px 0", color: "#185FA5", fontSize: 13, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, fontFamily: "inherit" };
const caixaErro = { background: "#FBE9E7", border: "1px solid #E0A29C", color: "#7A1F1B", borderRadius: 10, padding: "10px 12px", fontSize: 14, marginBottom: 12, lineHeight: 1.45 };
const fundoFoto = { position: "fixed", inset: 0, background: "rgba(35,26,24,.7)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 };

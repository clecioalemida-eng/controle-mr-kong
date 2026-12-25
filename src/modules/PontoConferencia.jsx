// ===== src/modules/PontoConferencia.jsx =====
//
// Quem usou o PIN, e se era mesmo a pessoa (migração 291).
//
// O painel compara a foto do PIN com o rosto cadastrado do dono do PIN. O
// que confere não aparece para conferir, só na contagem do mês. O resto a
// administrativo (Clécio e Cristiane) decide: é a pessoa, ou anula. O
// painel nunca anula sozinho, e a gerente não vê esta aba.
import React, { useState, useEffect, useCallback } from "react";
import { ChevronLeft, ChevronRight, Loader2, Camera } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const NOME = { entrada: "Entrada", saida_intervalo: "Saída para o intervalo", volta: "Volta do intervalo", saida: "Saída" };
const CARGO = { garcom: "garçom", interno: "equipe interna", caixa: "caixa", bar: "bar", chapa: "chapa", espeteiro: "espeteiro", cozinha: "cozinha", limpeza: "limpeza", gerente: "gerente" };
const CASO = {
  nao_confere: ["O rosto da foto não parece ser de quem é o PIN", "Abra a foto e confira. Foto escura ou de lado também pode dar este aviso."],
  sem_rosto: ["Não aparece rosto na foto", "A câmera estava tampada ou a pessoa saiu da frente."],
  varios: ["Tem mais de uma pessoa na foto", "Não dá para saber qual delas digitou o PIN."],
  sem_camera: ["A câmera não estava funcionando", "Sem foto para comparar. Confirme com quem estava na hora."],
  sem_cadastro: ["Sem rosto cadastrado para comparar", "Esta pessoa usa só o PIN. Confira pela foto."],
};
const SEM_CASO = ["Ainda não foi comparada", "Batida de antes da conferência automática. Confira pela foto."];
const p2 = (n) => String(n).padStart(2, "0");
const br = (dia) => dia.split("-").reverse().slice(0, 2).join("/");
function mesAtual() { const d = new Date(); d.setHours(d.getHours() - 5); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-01`; }
function andar(mes, n) { const [a, m] = mes.split("-").map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-01`; }
function nomeMes(mes) { const [a, m] = mes.split("-").map(Number); return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); }

export default function PontoConferencia({ onMudou }) {
  const [mes, setMes] = useState(mesAtual());
  const [dados, setDados] = useState(null);
  const [fotos, setFotos] = useState({}); // caminho -> endereço temporário
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(null);
  const [grande, setGrande] = useState(null);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("ponto_conferencia", { p_mes: mes });
    if (error) { setErro(/find the function|does not exist/i.test(error.message) ? "Falta rodar a migração 291 no Supabase." : error.message); setDados({ pendentes: [], resumo: [], anuladas: [] }); return; }
    setDados(data);
    const caminhos = [...data.pendentes, ...data.anuladas].map((b) => b.foto).filter(Boolean);
    if (caminhos.length === 0) return;
    const { data: links } = await supabase.storage.from("ponto-fotos").createSignedUrls(caminhos, 3600);
    setFotos(Object.fromEntries((links || []).filter((l) => l.signedUrl).map((l) => [l.path, l.signedUrl])));
  }, [mes]);
  useEffect(() => { carregar(); }, [carregar]);

  const decidir = async (b, anular) => {
    if (anular && !window.confirm(`Anular a batida de ${b.nome} (${NOME[b.tipo].toLowerCase()}, ${b.hora})? As horas ficam em aberto até você lançar o horário certo em Registros.`)) return;
    setOcupado(b.id); setErro("");
    const { error } = await supabase.rpc(anular ? "ponto_anular" : "ponto_conferir", { p_batida: b.id });
    setOcupado(null);
    if (error) { setErro(error.message); return; }
    await carregar(); onMudou?.();
  };

  if (!dados) return <div style={cartao}><Loader2 size={16} /> Carregando…</div>;
  const n = dados.pendentes.length;
  const soma = (c) => dados.resumo.reduce((s, r) => s + r[c], 0);
  return (
    <div style={{ color: "#22231F" }}>
      <h2 style={titulo}>{n === 0 ? "Nenhuma batida para conferir" : n === 1 ? "1 batida com PIN para conferir" : `${n} batidas com PIN para conferir`}</h2>
      <p style={apoio}>O painel compara a foto do PIN com o rosto cadastrado. A batida já está valendo; anule só se não for a pessoa.</p>
      {erro && <div role="alert" style={caixaErro}>{erro}</div>}
      <div style={{ display: "grid", gap: 10 }}>
        {dados.pendentes.map((b) => {
          const [tit, exp] = CASO[b.situacao] || SEM_CASO;
          const ruim = b.situacao === "nao_confere";
          return (
            <div key={b.id} style={{ ...cartao, display: "flex", flexWrap: "wrap", gap: 14, background: ruim ? "#FBE4E1" : "#FFF3D6", borderColor: ruim ? "#E0A29C" : "#E3B75A" }}>
              {fotos[b.foto]
                ? <button onClick={() => setGrande({ url: fotos[b.foto], nome: b.nome })} style={{ padding: 0, border: 0, background: "none", cursor: "pointer", flex: "none" }} aria-label={`Ampliar a foto de ${b.nome}`}>
                    <img src={fotos[b.foto]} alt={`Foto tirada na batida de ${b.nome}`} style={quadro} /></button>
                : <div style={{ ...quadro, background: "#E8E2D2", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 4, fontSize: 13, color: "#5E5B4F" }}><Camera size={18} />sem foto</div>}
              <div style={{ flex: "1 1 200px", minWidth: 0, fontSize: 14, lineHeight: 1.45 }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{b.nome}, {CARGO[b.papel] || ""}</div>
                <div style={{ color: "#5E5B4F" }}>{NOME[b.tipo]} às {b.hora}, noite de {br(b.dia)}</div>
                <div style={{ marginTop: 6, fontSize: 16, fontWeight: 700, color: ruim ? "#8F1713" : "#6E4300" }}>{tit}</div>
                <div>{exp}</div>
                {b.fechado && <div style={{ marginTop: 4 }}>Este dia já foi fechado: se não for a pessoa, corrija na Escala do dia.</div>}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                  <button disabled={ocupado === b.id} onClick={() => decidir(b, false)} style={botao}>É essa pessoa</button>
                  {!b.fechado && <button disabled={ocupado === b.id} onClick={() => decidir(b, true)} style={{ ...botao, background: "#B3201B", borderColor: "#B3201B", color: "#FFFFFF" }}>Não é, anular</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "26px 0 10px" }}>
        <h2 style={{ ...titulo, flex: "1 1 220px" }}>Uso do PIN em {nomeMes(mes)}</h2>
        <button onClick={() => setMes(andar(mes, -1))} style={{ ...botao, padding: "0 12px" }} aria-label="Mês anterior"><ChevronLeft size={18} /></button>
        <button onClick={() => setMes(andar(mes, 1))} disabled={mes >= mesAtual()} style={{ ...botao, padding: "0 12px", opacity: mes >= mesAtual() ? 0.4 : 1 }} aria-label="Próximo mês"><ChevronRight size={18} /></button>
      </div>
      {dados.resumo.length === 0 ? <div style={{ ...cartao, fontSize: 14, color: "#5E5B4F" }}>Ninguém bateu ponto neste mês.</div> : (
        <div style={{ ...cartao, padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, fontVariantNumeric: "tabular-nums" }}>
            <thead><tr>{["Pessoa", "Batidas", "Rosto", "PIN", "Não conferem"].map((t, i) => <th key={t} scope="col" style={{ ...celula, textAlign: i ? "right" : "left", color: "#5E5B4F", fontSize: 13 }}>{t}</th>)}</tr></thead>
            <tbody>
              {dados.resumo.map((r) => (
                <tr key={r.nome}><th scope="row" style={{ ...celula, textAlign: "left" }}>{r.nome}</th>
                  <td style={num}>{r.batidas}</td><td style={num}>{r.rosto}</td><td style={num}>{r.pin}</td>
                  <td style={{ ...num, ...(r.nao_confere ? { color: "#8F1713", fontWeight: 800 } : {}) }}>{r.nao_confere}</td></tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row" style={{ ...celula, textAlign: "left" }}>Total</th>{["batidas", "rosto", "pin", "nao_confere"].map((c) => <td key={c} style={{ ...num, fontWeight: 800 }}>{soma(c)}</td>)}</tr></tfoot>
          </table>
        </div>
      )}
      {dados.anuladas.length > 0 && (
        <div style={{ ...cartao, marginTop: 10, fontSize: 14, lineHeight: 1.6 }}>
          <b>Anuladas no mês</b>
          {dados.anuladas.map((a, i) => (
            <div key={i}>{a.nome}: {NOME[a.tipo].toLowerCase()} às {a.hora}, noite de {br(a.dia)}. Anulada por {a.por || "?"} em {a.em}.
              {fotos[a.foto] && <button onClick={() => setGrande({ url: fotos[a.foto], nome: a.nome })} style={{ background: "none", border: 0, padding: "8px 6px", color: "#185FA5", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>Ver foto</button>}</div>
          ))}
        </div>
      )}
      {grande && (
        <div onClick={() => setGrande(null)} style={{ position: "fixed", inset: 0, background: "rgba(35,26,24,.75)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 50 }}>
          <div role="dialog" aria-label="Foto da batida" onClick={(e) => e.stopPropagation()} style={{ ...cartao, maxWidth: 460, width: "100%" }}>
            <img src={grande.url} alt={`Foto da batida de ${grande.nome}`} style={{ width: "100%", borderRadius: 8, display: "block", marginBottom: 10 }} />
            <button onClick={() => setGrande(null)} style={{ ...botao, width: "100%" }}>Fechar</button>
          </div>
        </div>
      )}
    </div>
  );
}

const titulo = { margin: 0, fontSize: 21, lineHeight: 1.2, fontWeight: 800 };
const apoio = { margin: "4px 0 14px", fontSize: 14, lineHeight: 1.45, color: "#5E5B4F" };
const cartao = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, color: "#22231F" };
const quadro = { width: 120, height: 120, objectFit: "cover", borderRadius: 10, display: "block", flex: "none" };
const botao = { minHeight: 44, padding: "0 14px", borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#22231F", background: "#FFFFFF", color: "#22231F", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const celula = { padding: "10px 8px", borderBottom: "1px solid #F0EBDD" };
const num = { ...celula, textAlign: "right" };
const caixaErro = { background: "#FBE9E7", border: "1px solid #E0A29C", color: "#7A1F1B", borderRadius: 10, padding: "10px 12px", fontSize: 14, marginBottom: 12, lineHeight: 1.45 };

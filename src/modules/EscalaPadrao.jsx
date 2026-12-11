// ===== EscalaPadrao.jsx =====
// Gente e Gestão › Previsão de escala — as partes da escala padrão.
//
//   PainelPadrao  vai dentro da Previsão de escala, no dia escolhido:
//                 - botão "Usar escala padrão" do dia da semana
//                 - vagas de diarista abertas, esperando a pessoa
//                 - quadro do dia: uma linha por posto, com quem cobre
//                   cada intervalo
//                 - quem cobre cada intervalo (a gerente escolhe)
//   EditorPadrao  só administrador: monta a escala padrão de cada dia da
//                 semana (posto, registrado ou vaga, horário, intervalo e
//                 quem cobre)
//
// Tabelas (migração 241): escala_padrao, vagas_escala, coberturas_intervalo.
//
// Registrado com horário na Jornada: o horário do dia vai para
// escala_jornada, como já acontece na Previsão. Se a Jornada diz que ele
// está de FOLGA nesse dia, a escala padrão não mexe na folga: o posto dele
// vira vaga de diarista.
import React, { useState, useEffect } from "react";
import { Check, Plus, Trash2, Copy, Wand2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { planoDoDia, lerData } from "./Jornada";

const PAPEL_LABEL = { garcom: "Salão", caixa: "Caixa", bar: "Bar", chapa: "Chapa", cozinha: "Cozinha", limpeza: "Limpeza", gerente: "Gerência", espeteiro: "Espetinho", interno: "Equipe interna" };
const PAPEIS = ["gerente", "caixa", "chapa", "cozinha", "espeteiro", "bar", "garcom", "limpeza"];
const ORDEM = Object.fromEntries(PAPEIS.map((p, i) => [p, i]));
const DIAS_LONGO = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const DIAS_EDITOR = [2, 3, 4, 5, 6, 0, 1];
const EIXO_INI = 17 * 60, EIXO_FIM = 27 * 60;
const PICO = { 0: [18, 23], 2: [20, 24], 3: [20, 24], 4: [20, 24], 5: [21, 26], 6: [19, 26] };

const p2 = (n) => String(n).padStart(2, "0");
function minutos(t) { if (!t) return null; const [h, m] = String(t).split(":").map(Number); return Number.isNaN(h) ? null : h * 60 + (m || 0); }
function minNoite(t) { const m = minutos(t); return m == null ? null : (m < 12 * 60 ? m + 1440 : m); }
function hhmm(min) { return min == null ? "" : `${p2(Math.floor(min / 60) % 24)}:${p2(Math.round(min % 60))}`; }
function hora5(t) { return t ? String(t).slice(0, 5) : ""; }
function primeiroNome(n) { return String(n || "").split(" ")[0]; }
function jornadaAtiva(p) { return p?.tipo_contrato === "registrado" && !!p.jornada_entrada && !!p.jornada_saida; }
const pc = (m) => `${Math.max(0, Math.min(100, (m - EIXO_INI) / (EIXO_FIM - EIXO_INI) * 100))}%`;
const larg = (a, b) => `${Math.max(0, (Math.min(b, EIXO_FIM) - Math.max(a, EIXO_INI)) / (EIXO_FIM - EIXO_INI) * 100)}%`;
// Janela da noite de um horário (entrada, saída e intervalo em minutos da noite).
function janela(l) {
  const e = minNoite(l.entrada), s0 = minNoite(l.saida);
  const s = s0 <= e ? s0 + 1440 : s0;
  const i1 = l.intervalo_inicio ? minNoite(l.intervalo_inicio) : null;
  const i2 = l.intervalo_fim ? minNoite(l.intervalo_fim) : null;
  return { e, s, i1, i2: i1 != null && i2 != null && i2 < i1 ? i2 + 1440 : i2 };
}
const presente = (x, a, b) => x.e <= a && b <= x.s && !(x.i1 != null && x.i1 < b && x.i2 > a);

// ===========================================================================
// Dentro da Previsão de escala
// ===========================================================================
export function PainelPadrao({ dia, turnos, pessoas, presencas, ajustes, cal, padrao, vagas, coberturas,
  editavel, ocupado, setOcupado, aoMudar, setErro, confirmarMudanca, voltarParaRascunho }) {
  const dow = lerData(dia).getDay();
  const linhas = padrao.filter((l) => l.dia_semana === dow).sort((a, b) => a.ordem - b.ordem);
  const vagasDia = vagas.filter((v) => v.dia === dia).sort((a, b) => (ORDEM[a.papel] ?? 99) - (ORDEM[b.papel] ?? 99));
  const cob = Object.fromEntries(coberturas.filter((c) => c.dia === dia).map((c) => [c.pessoa_id, c]));
  const nomeDia = DIAS_LONGO[dow];

  // Os postos do dia: quem está escalado (com horário) e as vagas abertas.
  const postos = [
    ...turnos.filter((t) => !t.semHorario).map((t) => ({
      tipo: "pessoa", id: t.p.id, papel: t.papel, nome: primeiroNome(t.p.nome), nomeTodo: t.p.nome,
      vinculo: t.p.tipo_contrato, e: t.e, s: t.s, i1: t.i1, i2: t.i2,
    })),
    ...vagasDia.map((v) => ({ tipo: "vaga", id: v.chave, papel: v.papel, nome: v.rotulo, vaga: v, ...janela(v) })),
  ].sort((a, b) => (ORDEM[a.papel] ?? 99) - (ORDEM[b.papel] ?? 99) || (a.vinculo === "registrado" ? -1 : 0) - (b.vinculo === "registrado" ? -1 : 0) || a.e - b.e);
  const doId = (tipo, id) => postos.find((x) => x.tipo === tipo && x.id === id);
  const quemCobre = (pessoaId) => {
    const c = cob[pessoaId];
    if (!c) return null;
    if (c.cobre_pessoa_id) return doId("pessoa", c.cobre_pessoa_id) || null;
    if (c.cobre_vaga_chave) return doId("vaga", c.cobre_vaga_chave) || null;
    return null;
  };

  // ----- usar a escala padrão -----
  const aplicar = async () => {
    if (!linhas.length) return;
    if (!confirmarMudanca(dia)) return;
    if (!window.confirm(`Usar a escala padrão de ${nomeDia} em ${p2(lerData(dia).getDate())}/${p2(lerData(dia).getMonth() + 1)}?\n\n` +
      "Os registrados ficam com o horário e o intervalo do padrão (quem está de folga na Jornada continua de folga, e o posto vira vaga). " +
      "As vagas de diarista do dia são refeitas. Diaristas que você já escalou continuam.")) return;
    setOcupado(true); setErro("");
    try {
      const jornada = [], previsao = [], novasVagas = [], quem = {};
      const agora = new Date().toISOString();
      linhas.forEach((l) => {
        const h = { entrada: hora5(l.entrada), intervalo_inicio: l.intervalo_inicio ? hora5(l.intervalo_inicio) : null, intervalo_fim: l.intervalo_fim ? hora5(l.intervalo_fim) : null, saida: hora5(l.saida) };
        const p = l.pessoa_id ? pessoas.find((x) => x.id === l.pessoa_id) : null;
        const folga = p && jornadaAtiva(p) && planoDoDia(p, dia, ajustes, cal).folga;
        if (p && !folga) {
          const papelDia = l.papel !== p.papel ? l.papel : null;
          if (jornadaAtiva(p)) jornada.push({ pessoa_id: p.id, dia, folga: false, ...h, papel_no_dia: papelDia, atualizado_em: agora });
          else previsao.push({ pessoa_id: p.id, dia, ...h, papel_no_dia: papelDia });
          quem[l.chave] = { pessoa: p.id };
        } else {
          novasVagas.push({ dia, chave: l.chave, papel: l.papel, rotulo: folga ? `${l.rotulo} (folga de ${primeiroNome(p.nome)})` : l.rotulo, ...h });
          quem[l.chave] = { vaga: l.chave };
        }
      });
      const coberturasNovas = linhas.filter((l) => quem[l.chave]?.pessoa && l.intervalo_inicio).map((l) => {
        const alvo = l.cobre_chave ? quem[l.cobre_chave] : null;
        return { dia, pessoa_id: quem[l.chave].pessoa, cobre_pessoa_id: alvo?.pessoa || null, cobre_vaga_chave: alvo?.vaga || null, atualizado_em: agora };
      });
      const passos = [
        () => supabase.from("vagas_escala").delete().eq("dia", dia),
        () => (novasVagas.length ? supabase.from("vagas_escala").insert(novasVagas) : null),
        () => (jornada.length ? supabase.from("escala_jornada").upsert(jornada, { onConflict: "pessoa_id,dia" }) : null),
        () => (previsao.length ? supabase.from("previsoes_escala").upsert(previsao, { onConflict: "pessoa_id,dia" }) : null),
        () => (coberturasNovas.length ? supabase.from("coberturas_intervalo").upsert(coberturasNovas, { onConflict: "dia,pessoa_id" }) : null),
      ];
      for (const passo of passos) {
        const r = await passo();
        if (r?.error) throw r.error;
      }
      await voltarParaRascunho(dia);
    } catch (e) {
      setErro(/vagas_escala|coberturas_intervalo/.test(e.message || "") ? "Falta rodar a migração 241 no Supabase." : (e.message || String(e)));
    }
    setOcupado(false);
    aoMudar();
  };

  // ----- preencher uma vaga -----
  const escalados = new Set(turnos.map((t) => t.p.id));
  const candidatos = (v) => pessoas
    .filter((p) => !escalados.has(p.id) && !jornadaAtiva(p) && p.tipo_contrato !== "registrado")
    .map((p) => {
      const daFuncao = presencas.filter((x) => x.pessoa_id === p.id && (x.papel_no_dia || p.papel) === v.papel);
      return { p, noDia: daFuncao.filter((x) => lerData(x.dia).getDay() === dow).length, total: daFuncao.length, mesmo: p.papel === v.papel };
    })
    .filter((c) => c.mesmo || c.total > 0)
    .sort((a, b) => b.noDia - a.noDia || b.total - a.total || a.p.nome.localeCompare(b.p.nome, "pt-BR"));
  const preencher = async (v, pessoaId) => {
    const p = pessoas.find((x) => x.id === pessoaId);
    if (!p || !confirmarMudanca(dia)) return;
    setOcupado(true); setErro("");
    try {
      const r1 = await supabase.from("previsoes_escala").upsert({
        pessoa_id: p.id, dia, entrada: hora5(v.entrada), intervalo_inicio: v.intervalo_inicio ? hora5(v.intervalo_inicio) : null,
        intervalo_fim: v.intervalo_fim ? hora5(v.intervalo_fim) : null, saida: hora5(v.saida), papel_no_dia: p.papel !== v.papel ? v.papel : null,
      }, { onConflict: "pessoa_id,dia" });
      if (r1.error) throw r1.error;
      const r2 = await supabase.from("coberturas_intervalo").update({ cobre_pessoa_id: p.id, cobre_vaga_chave: null, atualizado_em: new Date().toISOString() })
        .eq("dia", dia).eq("cobre_vaga_chave", v.chave);
      if (r2.error) throw r2.error;
      const r3 = await supabase.from("vagas_escala").delete().eq("id", v.id);
      if (r3.error) throw r3.error;
      await voltarParaRascunho(dia);
    } catch (e) { setErro(e.message || String(e)); }
    setOcupado(false);
    aoMudar();
  };
  const tirarVaga = async (v) => {
    if (!window.confirm(`Tirar a vaga "${v.rotulo}" deste dia?`) || !confirmarMudanca(dia)) return;
    setOcupado(true);
    await supabase.from("coberturas_intervalo").update({ cobre_vaga_chave: null }).eq("dia", dia).eq("cobre_vaga_chave", v.chave);
    const { error } = await supabase.from("vagas_escala").delete().eq("id", v.id);
    if (error) setErro(error.message); else await voltarParaRascunho(dia);
    setOcupado(false);
    aoMudar();
  };

  // ----- quem cobre cada intervalo -----
  const comIntervalo = postos.filter((x) => x.tipo === "pessoa" && x.i1 != null && x.i2 - x.i1 >= 30).sort((a, b) => a.i1 - b.i1);
  const opcoes = (x) => postos.filter((o) => !(o.tipo === x.tipo && o.id === x.id) && presente(o, x.i1, x.i2));
  const valorDe = (x) => {
    const c = cob[x.id];
    if (c?.cobre_pessoa_id) return `p:${c.cobre_pessoa_id}`;
    if (c?.cobre_vaga_chave) return `v:${c.cobre_vaga_chave}`;
    return "";
  };
  const escolher = async (x, valor) => {
    if (!confirmarMudanca(dia)) return;
    setOcupado(true);
    const { error } = await supabase.from("coberturas_intervalo").upsert({
      dia, pessoa_id: x.id, cobre_pessoa_id: valor.startsWith("p:") ? valor.slice(2) : null,
      cobre_vaga_chave: valor.startsWith("v:") ? valor.slice(2) : null, atualizado_em: new Date().toISOString(),
    }, { onConflict: "dia,pessoa_id" });
    if (error) setErro(/coberturas_intervalo/.test(error.message) ? "Falta rodar a migração 241 no Supabase." : error.message);
    else await voltarParaRascunho(dia);
    setOcupado(false);
    aoMudar();
  };
  // Avisos: alguém cobrindo dois postos ao mesmo tempo, ou cobrindo quando não está na casa.
  const avisos = [];
  comIntervalo.forEach((x, i) => {
    const c = quemCobre(x.id);
    if (!c) return;
    if (!presente(c, x.i1, x.i2)) avisos.push(`${c.nome} não está no posto das ${hhmm(x.i1)} às ${hhmm(x.i2)} para cobrir ${x.nome}.`);
    comIntervalo.slice(i + 1).forEach((y) => {
      const d = quemCobre(y.id);
      if (d && d.tipo === c.tipo && d.id === c.id && x.i1 < y.i2 && y.i1 < x.i2) avisos.push(`${c.nome} está cobrindo ${x.nome} e ${y.nome} ao mesmo tempo.`);
    });
  });
  const semCobertura = comIntervalo.filter((x) => !quemCobre(x.id));

  // ----- desenho do quadro -----
  const [pi, pf] = PICO[dow] || [20, 24];
  const pico = <i style={{ position: "absolute", top: -4, bottom: -4, left: pc(pi * 60), width: larg(pi * 60, pf * 60), background: "#FFF3C4" }} />;
  const faixa = (cor, a, b, texto, chave, tracejado) => (
    <div key={chave} title={`${hhmm(a)}–${hhmm(b)}`} style={{
      position: "absolute", top: 3, height: 24, left: pc(a), width: larg(a, b), borderRadius: 5, overflow: "hidden", whiteSpace: "nowrap",
      fontSize: 11.5, fontWeight: tracejado ? 400 : 700, lineHeight: "24px", padding: "0 6px", boxSizing: "border-box",
      ...(tracejado ? { border: "1.5px dashed #8A8778", color: "#5F5E5A", background: "#FFFFFF" } : { background: cor, color: "#FFFFFF" }),
      ...(cor === COR_COBRE ? { boxShadow: "inset 0 0 0 2px #FFFFFF" } : {}),
    }}>{texto}</div>
  );
  const linhaDoQuadro = (x) => {
    const fora = [];
    if (x.i1 != null) {
      const c = x.tipo === "pessoa" ? quemCobre(x.id) : null;
      fora.push({ a: x.i1, b: x.i2, cobre: c, intervalo: true });
    }
    // Janelas em que esta pessoa (ou vaga) está cobrindo outro posto.
    comIntervalo.forEach((y) => {
      const c = quemCobre(y.id);
      if (c && c.tipo === x.tipo && c.id === x.id) fora.push({ a: y.i1, b: y.i2, vai: PAPEL_LABEL[y.papel] || y.papel });
    });
    fora.sort((a, b) => a.a - b.a);
    const cor = x.tipo === "vaga" ? null : x.vinculo === "registrado" ? COR_REG : COR_DIA;
    const rot = x.tipo === "vaga" ? "vaga" : x.nome;
    const out = [];
    let t = x.e;
    fora.forEach((f, k) => {
      const a = Math.max(f.a, t);
      if (a > t) out.push(faixa(cor, t, a, rot, `t${k}`, x.tipo === "vaga"));
      if (f.b > a) {
        if (f.intervalo && f.cobre) out.push(faixa(COR_COBRE, a, f.b, `${f.cobre.tipo === "vaga" ? "vaga" : f.cobre.nome} cobre`, `f${k}`));
        else out.push(faixa(null, a, f.b, f.intervalo ? (x.i2 - x.i1 >= 30 ? "intervalo" : "") : `→ ${String(f.vai).toLowerCase()}`, `f${k}`, true));
      }
      t = Math.max(t, f.b);
    });
    if (x.s > t) out.push(faixa(cor, t, x.s, rot, "fim", x.tipo === "vaga"));
    return out;
  };

  return (
    <>
      {/* Escala padrão */}
      <div style={titulo}>Escala padrão de {nomeDia}</div>
      <div style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 12.5 }}>
          {linhas.length
            ? <>{linhas.filter((l) => l.pessoa_id).length} registrado(s) e {linhas.filter((l) => !l.pessoa_id).length} vaga(s) de diarista. <span style={pequeno}>Quem está de folga na Jornada continua de folga, e o posto vira vaga.</span></>
            : <span style={pequeno}>Ainda não tem escala padrão para {nomeDia}. Um administrador monta em “Escala padrão da semana”, no fim da tela.</span>}
        </div>
        {linhas.length > 0 && <button disabled={!editavel || ocupado} onClick={aplicar} style={btnPrimario}><Wand2 size={14} /> Usar escala padrão de {nomeDia}</button>}
      </div>

      {/* Vagas */}
      {vagasDia.length > 0 && (
        <>
          <div style={titulo}>Vagas de diarista · {vagasDia.length}</div>
          <div style={{ ...card, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 8 }}>
            {vagasDia.map((v) => {
              const lista = candidatos(v);
              return (
                <div key={v.id} style={{ border: "1px dashed #B9B2A5", borderRadius: 8, padding: "8px 10px", display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <b style={{ fontSize: 13 }}>{v.rotulo}</b>
                    <button disabled={!editavel || ocupado} onClick={() => tirarVaga(v)} style={{ ...linkBtn, color: "#8A8778" }} title="Tirar a vaga"><Trash2 size={13} /></button>
                  </div>
                  <span style={pequeno}>{hora5(v.entrada)} às {hora5(v.saida)}{v.intervalo_inicio ? ` · pausa ${hora5(v.intervalo_inicio)}` : ""}</span>
                  <select disabled={!editavel || ocupado} value="" onChange={(e) => e.target.value && preencher(v, e.target.value)} style={{ ...inp, width: "100%" }}>
                    <option value="">Escolher pessoa…</option>
                    {lista.map((c) => <option key={c.p.id} value={c.p.id}>{c.p.nome} ({c.noDia} {DIAS_LONGO[dow]}s · {c.total} noites)</option>)}
                  </select>
                </div>
              );
            })}
            <div style={{ ...pequeno, gridColumn: "1 / -1" }}>A lista mostra primeiro quem mais trabalhou nessa função nesse dia da semana. Com vaga aberta não dá pra enviar pra aprovação.</div>
          </div>
        </>
      )}

      {/* Quadro do dia */}
      {postos.length > 0 && (
        <>
          <div style={titulo}>Quadro do dia · quem está em cada posto</div>
          <div style={{ ...card, overflowX: "auto" }}>
            <div style={{ minWidth: 680 }}>
              <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 8, fontSize: 10.5, color: "#8A8778", marginBottom: 2 }}>
                <div />
                <div style={{ position: "relative", height: 14 }}>
                  {[17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27].map((h) => <span key={h} style={{ position: "absolute", left: pc(h * 60), transform: "translateX(-50%)" }}>{p2(h % 24)}h</span>)}
                </div>
              </div>
              {postos.map((x) => (
                <div key={`${x.tipo}-${x.id}`} style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 8, alignItems: "center", borderTop: "1px solid #F0EBDD", padding: "3px 0" }}>
                  <div style={{ fontSize: 12, lineHeight: 1.2 }}>
                    <b>{PAPEL_LABEL[x.papel] || x.papel}</b>
                    <div style={pequeno}>{x.tipo === "vaga" ? "vaga de diarista" : `${x.nome} · ${x.vinculo}`}</div>
                  </div>
                  <div style={{ position: "relative", height: 30 }}>{pico}{linhaDoQuadro(x)}</div>
                </div>
              ))}
              <div style={{ ...pequeno, marginTop: 8, display: "flex", gap: 14, flexWrap: "wrap" }}>
                <span><i style={{ ...leg, background: COR_REG }} />registrado</span>
                <span><i style={{ ...leg, background: COR_DIA }} />diarista</span>
                <span><i style={{ ...leg, background: COR_COBRE }} />cobrindo intervalo</span>
                <span><i style={{ ...leg, border: "1.5px dashed #8A8778" }} />fora do posto ou vaga</span>
                <span><i style={{ ...leg, background: "#FFF3C4" }} />pico</span>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Quem cobre */}
      {comIntervalo.length > 0 && (
        <>
          <div style={titulo}>Quem cobre cada intervalo</div>
          <div style={card}>
            {comIntervalo.map((x) => (
              <div key={x.id} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) minmax(0,230px)", gap: 10, alignItems: "center", padding: "6px 0", borderBottom: "1px solid #F0EBDD", fontSize: 12.5 }}>
                <b style={{ whiteSpace: "nowrap" }}>{hhmm(x.i1)}–{hhmm(x.i2)}</b>
                <span>{x.nome} sai {x.papel === "garcom" ? "do salão" : `de ${(PAPEL_LABEL[x.papel] || x.papel).toLowerCase()}`}</span>
                <select disabled={!editavel || ocupado} value={valorDe(x)} onChange={(e) => escolher(x, e.target.value)} style={{ ...inp, width: "100%" }}>
                  <option value="">Ninguém cobre</option>
                  {opcoes(x).map((o) => <option key={`${o.tipo}-${o.id}`} value={`${o.tipo === "vaga" ? "v" : "p"}:${o.id}`}>{o.tipo === "vaga" ? `Vaga: ${o.nome}` : `${o.nome} (${(PAPEL_LABEL[o.papel] || o.papel).toLowerCase()})`} cobre</option>)}
                </select>
              </div>
            ))}
            {avisos.map((a, i) => <div key={i} style={{ ...caixaAlerta, marginTop: 8 }}>{a}</div>)}
            {!avisos.length && semCobertura.length === 0 && <div style={{ fontSize: 12.5, color: "#1F6B42", marginTop: 8 }}>Todos os intervalos têm alguém cobrindo.</div>}
            {!avisos.length && semCobertura.length > 0 && <div style={{ ...pequeno, marginTop: 8 }}>Sem cobertura: {semCobertura.map((x) => x.nome).join(", ")}. Se for de propósito (movimento fraco), tudo bem.</div>}
            <div style={{ ...pequeno, marginTop: 6 }}>A lista só mostra quem está na casa e fora do próprio intervalo nesse horário. Pausas de 15 min dos diaristas: o colega do setor segura.</div>
          </div>
        </>
      )}
    </>
  );
}

// ===========================================================================
// Editor da escala padrão (só administrador)
// ===========================================================================
export function EditorPadrao({ padrao, pessoas, aoMudar, setErro }) {
  const [dow, setDow] = useState(2);
  const [linhas, setLinhas] = useState([]);
  const [mudou, setMudou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const registrados = pessoas.filter((p) => p.tipo_contrato === "registrado");

  useEffect(() => {
    setLinhas(padrao.filter((l) => l.dia_semana === dow).sort((a, b) => a.ordem - b.ordem)
      .map((l) => ({ ...l, entrada: hora5(l.entrada), saida: hora5(l.saida), intervalo_inicio: hora5(l.intervalo_inicio), intervalo_fim: hora5(l.intervalo_fim) })));
    setMudou(false);
  }, [dow, padrao]);

  const mexer = (i, campo, v) => { setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, [campo]: v } : l))); setMudou(true); };
  const nova = () => {
    setLinhas((ls) => [...ls, { dia_semana: dow, chave: `p${Date.now().toString(36)}`, ordem: ls.length + 1, papel: "garcom", rotulo: "Salão", pessoa_id: null, entrada: "19:00", intervalo_inicio: "", intervalo_fim: "", saida: "01:00", cobre_chave: null }]);
    setMudou(true);
  };
  const tirar = (i) => {
    const ch = linhas[i].chave;
    setLinhas((ls) => ls.filter((_, k) => k !== i).map((l) => (l.cobre_chave === ch ? { ...l, cobre_chave: null } : l)));
    setMudou(true);
  };
  const copiarDe = (origem) => {
    if (origem === "") return;
    const o = Number(origem);
    if (linhas.length && !window.confirm(`Trocar a escala de ${DIAS_LONGO[dow]} pela de ${DIAS_LONGO[o]}?`)) return;
    setLinhas(padrao.filter((l) => l.dia_semana === o).sort((a, b) => a.ordem - b.ordem)
      .map((l) => ({ ...l, dia_semana: dow, entrada: hora5(l.entrada), saida: hora5(l.saida), intervalo_inicio: hora5(l.intervalo_inicio), intervalo_fim: hora5(l.intervalo_fim) })));
    setMudou(true);
  };
  const salvar = async () => {
    const ruim = linhas.find((l) => !l.rotulo.trim() || !l.entrada || !l.saida || (!!l.intervalo_inicio !== !!l.intervalo_fim));
    if (ruim) { setErro(`Confira o posto "${ruim.rotulo || "sem nome"}": precisa de nome, entrada e saída, e o intervalo com início e fim.`); return; }
    setSalvando(true); setErro("");
    const agora = new Date().toISOString();
    const r1 = await supabase.from("escala_padrao").delete().eq("dia_semana", dow);
    const r2 = r1.error ? r1 : linhas.length
      ? await supabase.from("escala_padrao").insert(linhas.map((l, i) => ({
        dia_semana: dow, chave: l.chave, ordem: i + 1, papel: l.papel, rotulo: l.rotulo.trim(), pessoa_id: l.pessoa_id || null,
        entrada: l.entrada, intervalo_inicio: l.intervalo_inicio || null, intervalo_fim: l.intervalo_fim || null, saida: l.saida,
        cobre_chave: l.cobre_chave || null, atualizado_em: agora,
      }))) : { error: null };
    setSalvando(false);
    if (r2.error) { setErro(/escala_padrao/.test(r2.error.message) ? "Falta rodar a migração 241 no Supabase." : r2.error.message); return; }
    setMudou(false);
    aoMudar();
  };

  const nomeLinha = (l) => (l.pessoa_id ? primeiroNome(pessoas.find((p) => p.id === l.pessoa_id)?.nome) : `Vaga: ${l.rotulo}`);

  return (
    <div style={{ ...card, marginTop: 8 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {DIAS_EDITOR.map((d) => (
          <button key={d} onClick={() => (!mudou || window.confirm("Sair sem salvar?")) && setDow(d)}
            style={{ ...btn, ...(d === dow ? { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" } : {}) }}>
            {DIAS_LONGO[d].slice(0, 3)} <span style={{ fontWeight: 400, fontSize: 11 }}>· {padrao.filter((l) => l.dia_semana === d).length}</span>
          </button>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 860, fontSize: 12 }}>
          <thead>
            <tr style={{ color: "#8A8778", textAlign: "left" }}>
              <th style={th}>Posto (nome na tela)</th><th style={th}>Função</th><th style={th}>Quem</th>
              <th style={th}>Entra</th><th style={th}>Intervalo</th><th style={th}>Sai</th><th style={th}>Quem cobre o intervalo</th><th style={th} />
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={l.chave} style={{ borderTop: "1px solid #F0EBDD" }}>
                <td style={td}><input value={l.rotulo} onChange={(e) => mexer(i, "rotulo", e.target.value)} style={{ ...inp, width: 150 }} /></td>
                <td style={td}>
                  <select value={l.papel} onChange={(e) => mexer(i, "papel", e.target.value)} style={inp}>
                    {PAPEIS.map((p) => <option key={p} value={p}>{PAPEL_LABEL[p]}</option>)}
                  </select>
                </td>
                <td style={td}>
                  <select value={l.pessoa_id || ""} onChange={(e) => mexer(i, "pessoa_id", e.target.value || null)} style={{ ...inp, width: 150 }}>
                    <option value="">Vaga de diarista</option>
                    {registrados.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                  </select>
                </td>
                <td style={td}><input type="time" value={l.entrada} onChange={(e) => mexer(i, "entrada", e.target.value)} style={inp} /></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  <input type="time" value={l.intervalo_inicio} onChange={(e) => mexer(i, "intervalo_inicio", e.target.value)} style={inp} /> às{" "}
                  <input type="time" value={l.intervalo_fim} onChange={(e) => mexer(i, "intervalo_fim", e.target.value)} style={inp} />
                </td>
                <td style={td}><input type="time" value={l.saida} onChange={(e) => mexer(i, "saida", e.target.value)} style={inp} /></td>
                <td style={td}>
                  <select value={l.cobre_chave || ""} onChange={(e) => mexer(i, "cobre_chave", e.target.value || null)} disabled={!l.intervalo_inicio} style={{ ...inp, width: 150 }}>
                    <option value="">Ninguém</option>
                    {linhas.filter((o) => o.chave !== l.chave).map((o) => <option key={o.chave} value={o.chave}>{nomeLinha(o)}</option>)}
                  </select>
                </td>
                <td style={td}><button onClick={() => tirar(i)} style={{ ...linkBtn, color: "#A32D2D" }} title="Tirar o posto"><Trash2 size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!linhas.length && <div style={{ ...pequeno, padding: "8px 0" }}>Nenhum posto em {DIAS_LONGO[dow]}.{dow === 1 ? " Segunda a casa costuma ficar fechada." : ""}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
        <button onClick={nova} style={btn}><Plus size={14} /> Incluir posto</button>
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          <Copy size={13} color="#8A8778" />
          <select value="" onChange={(e) => copiarDe(e.target.value)} style={inp}>
            <option value="">Copiar de outro dia…</option>
            {DIAS_EDITOR.filter((d) => d !== dow && padrao.some((l) => l.dia_semana === d)).map((d) => <option key={d} value={d}>{DIAS_LONGO[d]}</option>)}
          </select>
        </span>
        <button disabled={!mudou || salvando} onClick={salvar} style={{ ...btnPrimario, marginLeft: "auto", opacity: !mudou || salvando ? 0.5 : 1 }}><Check size={14} /> Salvar {DIAS_LONGO[dow]}</button>
      </div>
      <div style={{ ...pequeno, marginTop: 8 }}>Registrado: escolha o nome. Diarista: deixe “Vaga de diarista” — no dia, a gerente escolhe a pessoa. Mudar aqui não mexe nos dias que já usaram a escala padrão; só nos próximos.</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilos (iguais aos da Previsão de escala)
// ---------------------------------------------------------------------------
const COR_REG = "#C8202E", COR_DIA = "#4A3A31", COR_COBRE = "#1F6FB2";
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 12 };
const titulo = { fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", margin: "18px 0 8px" };
const pequeno = { fontSize: 11, color: "#8A8778" };
const caixaAlerta = { borderLeft: "3px solid #A32D2D", background: "#E5484D0D", borderRadius: 6, padding: "8px 10px", fontSize: 12.5, marginBottom: 6, lineHeight: 1.5 };
const inp = { padding: "6px 8px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 12.5, background: "#FFFFFF", color: "#22231F" };
const btn = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "7px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 5, alignItems: "center" };
const btnPrimario = { ...btn, background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const linkBtn = { background: "none", border: "none", color: "#8A6A0F", fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0, display: "inline-flex", gap: 4, alignItems: "center" };
const leg = { display: "inline-block", width: 18, height: 10, borderRadius: 3, marginRight: 5, verticalAlign: "middle" };
const th = { padding: "4px 6px", fontWeight: 700, fontSize: 10.5, textTransform: "uppercase" };
const td = { padding: "5px 6px", verticalAlign: "middle" };

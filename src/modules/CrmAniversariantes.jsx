import React, { useState, useEffect, useMemo } from "react";
import { Phone, MessageCircle, ChevronDown, ChevronUp, Download, Users, Loader2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// ---------------------------------------------------------------------------
// Faixa "Aniversariantes do mês" no topo do CRM
//
// Aparece nas quatro abas do CRM (Atendimento, Clientes, Treinar o agente e
// Campanhas). Mostra quem faz aniversário hoje, quem faz nos próximos 7 dias
// e o mês inteiro num calendário. Monta sozinha pelo mês de hoje em Rio
// Verde: em janeiro mostra janeiro.
//
// Não precisa de migração nova: usa a coluna clientes.aniversario_mes
// (migração 131). Ano 1900 no aniversário quer dizer "ano não informado"
// (é assim que o agente grava quando o cliente diz só dia e mês).
//
// Recolher vale só para o dia: no dia seguinte a faixa volta aberta, para
// ninguém esquecer dela.
//
// O botão "Conversa" só acende para quem escreveu nas últimas 24h: fora da
// janela a loja não pode mandar texto livre pelo número oficial.
// ---------------------------------------------------------------------------

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const CABECALHO_CAL = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];

const SEGMENTOS = {
  vip:        { nome: "VIP",        fundo: "#FBEFC4", cor: "#6B4E00", ordem: 0 },
  recorrente: { nome: "Recorrente", fundo: "#E0EFE3", cor: "#1F5134", ordem: 1 },
  em_risco:   { nome: "Em risco",   fundo: "#FBE3DC", cor: "#8A2E1F", ordem: 2 },
  novo:       { nome: "Novo",       fundo: "#E4ECF7", cor: "#244C7A", ordem: 3 },
  perdido:    { nome: "Perdido",    fundo: "#ECEAE3", cor: "#4A574D", ordem: 4 },
  cadastro:   { nome: "Cadastro",   fundo: "#F1ECE0", cor: "#6B6758", ordem: 5 },
};

const CHAVE_RECOLHIDA = "crm_aniversariantes_recolhida_em";
const JANELA_24H = 24 * 60 * 60 * 1000;

// Hoje em Rio Verde, como { ano, mes (1-12), dia }.
function hojeSP() {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()).split("-").map(Number);
  return { ano: p[0], mes: p[1], dia: p[2] };
}

const ehBissexto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;

// Data do aniversário dentro do ano pedido (29/02 vira 28/02 em ano comum).
function aniversarioNoAno(iso, ano) {
  const [, m, d] = iso.split("-").map(Number);
  const dia = m === 2 && d === 29 && !ehBissexto(ano) ? 28 : d;
  return new Date(Date.UTC(ano, m - 1, dia));
}

function idade(iso, ano) {
  const nasc = Number(iso.slice(0, 4));
  if (!nasc || nasc <= 1900 || nasc > ano - 3) return null;
  return ano - nasc;
}

function formataTelefone(t) {
  const d = String(t || "").replace(/\D/g, "");
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return d ? `+${d}` : "";
}

function telefoneLigar(t) {
  const d = String(t || "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return `tel:+${d.startsWith("55") ? d : `55${d}`}`;
}

function iniciais(nome) {
  const partes = String(nome || "?").trim().split(/\s+/);
  return ((partes[0]?.[0] || "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase() || "?";
}

// Nome com a primeira letra de cada palavra maiúscula ("JOÃO DA SILVA" →
// "João da Silva"), só para exibir.
function nomeBonito(nome) {
  const minusculas = new Set(["da", "de", "do", "das", "dos", "e"]);
  return String(nome || "").trim().toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && minusculas.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

const ordemSegmento = (c) => SEGMENTOS[c.segmento]?.ordem ?? 9;
const porImportancia = (a, b) => ordemSegmento(a) - ordemSegmento(b)
  || (Number(b.pedidos) || 0) - (Number(a.pedidos) || 0)
  || String(a.nome).localeCompare(String(b.nome), "pt-BR");

export default function CrmAniversariantes({ onVerLista, onAbrirConversa }) {
  const hoje = useMemo(hojeSP, []);
  const textoHoje = `${hoje.ano}-${String(hoje.mes).padStart(2, "0")}-${String(hoje.dia).padStart(2, "0")}`;
  const [clientes, setClientes] = useState(null);
  const [conversaPorCliente, setConversaPorCliente] = useState({});
  const [erro, setErro] = useState("");
  const [recolhida, setRecolhida] = useState(() => {
    try { return localStorage.getItem(CHAVE_RECOLHIDA) === textoHoje; } catch { return false; }
  });
  const [diaEscolhido, setDiaEscolhido] = useState(null);
  const [verTodosSemana, setVerTodosSemana] = useState(false);
  const [baixando, setBaixando] = useState(false);

  const mesSeguinte = hoje.mes === 12 ? 1 : hoje.mes + 1;

  useEffect(() => {
    let vivo = true;
    (async () => {
      // Mês atual e o seguinte: "próximos 7 dias" pode passar da virada do mês.
      const { data, error } = await supabase
        .from("clientes")
        .select("id, nome, telefone, segmento, pedidos, favorito, aniversario, aceita_mensagens, aniversario_mes")
        .in("aniversario_mes", [hoje.mes, mesSeguinte])
        .not("aniversario", "is", null)
        .limit(2000);
      if (!vivo) return;
      if (error) { setErro(error.message); setClientes([]); return; }
      setClientes(data || []);

      // Quem escreveu nas últimas 24h pode receber resposta pelo painel.
      const ids = (data || []).map((c) => c.id);
      if (!ids.length) return;
      const desde = new Date(Date.now() - JANELA_24H).toISOString();
      const { data: conv } = await supabase
        .from("wa_conversas")
        .select("id, cliente_id, ultima_msg_cliente_em")
        .in("cliente_id", ids)
        .gte("ultima_msg_cliente_em", desde);
      if (!vivo) return;
      const mapa = {};
      for (const c of conv || []) {
        const atual = mapa[c.cliente_id];
        if (!atual || c.ultima_msg_cliente_em > atual.ultima_msg_cliente_em) mapa[c.cliente_id] = c;
      }
      setConversaPorCliente(mapa);
    })();
    return () => { vivo = false; };
  }, [hoje.mes, mesSeguinte]);

  // Separa o mês atual, hoje e os próximos 7 dias.
  const dados = useMemo(() => {
    if (!clientes) return null;
    const baseHoje = Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia);
    const doMes = [];
    const deHoje = [];
    const proximos = [];
    const porDia = {};
    for (const c of clientes) {
      const anoAniv = c.aniversario_mes < hoje.mes ? hoje.ano + 1 : hoje.ano;
      const data = aniversarioNoAno(c.aniversario, anoAniv);
      const dif = Math.round((data.getTime() - baseHoje) / 86400000);
      const item = { ...c, data, dif, dia: data.getUTCDate(), idadeFaz: idade(c.aniversario, anoAniv) };
      if (c.aniversario_mes === hoje.mes) {
        doMes.push(item);
        (porDia[item.dia] = porDia[item.dia] || []).push(item);
      }
      if (dif === 0) deHoje.push(item);
      else if (dif > 0 && dif <= 7) proximos.push(item);
    }
    deHoje.sort(porImportancia);
    proximos.sort((a, b) => a.dif - b.dif || porImportancia(a, b));
    Object.values(porDia).forEach((l) => l.sort(porImportancia));
    return {
      doMes, deHoje, proximos, porDia,
      passaram: doMes.filter((c) => c.dia < hoje.dia).length,
      aindaVem: doMes.filter((c) => c.dia > hoje.dia).length,
      aceitam: doMes.filter((c) => c.aceita_mensagens === true).length,
    };
  }, [clientes, hoje]);

  const recolher = () => {
    try { localStorage.setItem(CHAVE_RECOLHIDA, textoHoje); } catch { /* sem armazenamento */ }
    setRecolhida(true);
  };
  const abrir = () => {
    try { localStorage.removeItem(CHAVE_RECOLHIDA); } catch { /* sem armazenamento */ }
    setRecolhida(false);
  };

  // Arquivo no formato do público personalizado da Meta, só com os
  // aniversariantes do mês. É o jeito de levar a promoção a quem não aceitou
  // mensagem: anúncio, não disparo.
  const baixarParaMeta = () => {
    if (!dados?.doMes.length) return;
    setBaixando(true);
    const linhas = [];
    for (const c of dados.doMes) {
      const d = String(c.telefone || "").replace(/\D/g, "");
      if (d.length < 10) continue;
      const primeiro = String(c.nome ?? "").trim().split(/\s+/)[0] ?? "";
      linhas.push(`+${d.startsWith("55") ? d : `55${d}`},${primeiro.toLowerCase().replace(/[",]/g, "")},br`);
    }
    const csv = ["phone,fn,country", ...linhas].join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `mr-kong-aniversariantes-${NOMES_MES[hoje.mes - 1]}-${hoje.ano}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBaixando(false);
  };

  if (erro) return null; // sem a migração 131 a faixa só não aparece
  if (!dados) {
    return (
      <div style={{ ...faixaMini, opacity: 0.7 }}>
        <Loader2 size={14} className="girar" /> Procurando os aniversariantes do mês…
      </div>
    );
  }
  if (!dados.doMes.length && !dados.proximos.length) return null;

  const nomeMes = NOMES_MES[hoje.mes - 1];
  const NomeMes = nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1);
  const nomesHoje = dados.deHoje.map((c) => nomeBonito(c.nome));
  const listaNomesHoje = nomesHoje.length <= 1 ? nomesHoje.join("")
    : `${nomesHoje.slice(0, -1).join(", ")} e ${nomesHoje[nomesHoje.length - 1]}`;

  // ---- faixa recolhida: uma linha só -----------------------------------
  if (recolhida) {
    return (
      <div style={faixaMini}>
        <span style={{ fontSize: 16 }}>🎂</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          {dados.deHoje.length
            ? <b>Hoje: {listaNomesHoje}</b>
            : <b>Ninguém faz aniversário hoje</b>}
          <span style={{ opacity: 0.8 }}> · {dados.proximos.length} nos próximos 7 dias · {dados.doMes.length} em {nomeMes}</span>
        </span>
        <button onClick={abrir} style={btnClaro}>Abrir <ChevronDown size={13} /></button>
      </div>
    );
  }

  // ---- calendário do mês ----------------------------------------------
  const diasNoMes = new Date(Date.UTC(hoje.ano, hoje.mes, 0)).getUTCDate();
  const semanaDia1 = new Date(Date.UTC(hoje.ano, hoje.mes - 1, 1)).getUTCDay(); // 0 = domingo
  const vazios = (semanaDia1 + 6) % 7; // calendário começa na segunda
  const celulas = [];
  for (let i = 0; i < vazios; i++) celulas.push(<div key={`v${i}`} />);
  for (let d = 1; d <= diasNoMes; d++) {
    const n = dados.porDia[d]?.length || 0;
    const ehSegunda = new Date(Date.UTC(hoje.ano, hoje.mes - 1, d)).getUTCDay() === 1;
    const passou = d < hoje.dia;
    const ehHoje = d === hoje.dia;
    const escolhido = d === diaEscolhido;
    let fundo = "#FFFFFF";
    if (!passou && n > 0) fundo = n <= 2 ? "#FFF1D6" : n <= 4 ? "#FFDDA8" : "#FFB877";
    if (ehSegunda) fundo = `repeating-linear-gradient(45deg, ${fundo}, ${fundo} 4px, #F6F1E7 4px, #F6F1E7 8px)`;
    if (ehHoje) fundo = "#FF8A5B";
    celulas.push(
      <button key={d} onClick={() => n && setDiaEscolhido(escolhido ? null : d)}
        title={ehSegunda ? "Segunda: loja fechada" : n ? `${n} aniversariante(s)` : ""}
        style={{
          ...celula, background: fundo, opacity: passou && !escolhido ? 0.4 : 1,
          cursor: n ? "pointer" : "default",
          outline: ehHoje ? "3px solid #C2410C" : escolhido ? "2px solid #22231F" : "none",
        }}>
        <span style={{ color: ehHoje ? "#FFFFFF" : "#8A8778" }}>{d}</span>
        {n > 0 && <b style={{ position: "absolute", right: 5, bottom: 2, fontSize: 14, color: ehHoje ? "#FFFFFF" : "#B5520F" }}>{n}</b>}
      </button>,
    );
  }

  const semanaVisivel = verTodosSemana ? dados.proximos : dados.proximos.slice(0, 4);

  return (
    <div style={faixa}>
      <span style={confete} aria-hidden>🎉</span>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>
            🎂 {NomeMes} é mês de festa: {dados.doMes.length} aniversariante{dados.doMes.length === 1 ? "" : "s"}
          </div>
          <div style={{ fontSize: 12.5, opacity: 0.85, marginTop: 2 }}>
            Promoção NIVER, no mês do aniversário: com 5 acompanhantes, o hambúrguer do aniversariante sai de graça; com 1 a 4, sai com 50% de desconto. Cada acompanhante precisa pedir o seu lanche.
          </div>
        </div>
        <button onClick={recolher} style={{ ...btnClaro, position: "relative", zIndex: 1 }}>
          Recolher <ChevronUp size={13} />
        </button>
      </div>

      <div className="crm-aniv-grade" style={grade}>
        {/* ---- hoje e próximos 7 dias ---- */}
        <div style={bloco}>
          <div style={tituloBloco}>
            🎉 Hoje · {DIAS_SEMANA[new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia)).getUTCDay()]}, {String(hoje.dia).padStart(2, "0")}/{String(hoje.mes).padStart(2, "0")}
            {" · "}{dados.deHoje.length} pessoa{dados.deHoje.length === 1 ? "" : "s"}
          </div>
          {dados.deHoje.length === 0 && (
            <div style={{ fontSize: 12.5, color: "#7A5A30", padding: "4px 0 6px" }}>Ninguém faz aniversário hoje.</div>
          )}
          {dados.deHoje.map((c) => (
            <Pessoa key={c.id} c={c} hoje conversa={conversaPorCliente[c.id]} onAbrirConversa={onAbrirConversa} />
          ))}

          <div style={{ ...tituloBloco, marginTop: 12 }}>
            Próximos 7 dias · {dados.proximos.length} pessoa{dados.proximos.length === 1 ? "" : "s"}
          </div>
          {dados.proximos.length === 0 && (
            <div style={{ fontSize: 12.5, color: "#7A5A30", padding: "4px 0" }}>Ninguém nos próximos 7 dias.</div>
          )}
          {semanaVisivel.map((c) => (
            <Pessoa key={c.id} c={c} conversa={conversaPorCliente[c.id]} onAbrirConversa={onAbrirConversa} />
          ))}
          {dados.proximos.length > 4 && (
            <button onClick={() => setVerTodosSemana(!verTodosSemana)} style={linkBtn}>
              {verTodosSemana ? "Mostrar menos" : `… e mais ${dados.proximos.length - 4}. Ver todos`}
            </button>
          )}
        </div>

        {/* ---- o mês inteiro ---- */}
        <div style={bloco}>
          <div style={tituloBloco}>O mês inteiro</div>
          <div style={calendario}>
            {CABECALHO_CAL.map((s) => <div key={s} style={cabCal}>{s}</div>)}
            {celulas}
          </div>
          <div style={{ fontSize: 11, color: "#7A5A30", marginTop: 6, lineHeight: 1.45 }}>
            Quanto mais laranja, mais gente fazendo aniversário. Toque num dia para ver os nomes. Segunda é listrada: loja fechada.
          </div>

          {diaEscolhido && dados.porDia[diaEscolhido] && (
            <div style={{ marginTop: 8, background: "#FFFFFF", borderRadius: 10, padding: "6px 10px" }}>
              <div style={{ ...tituloBloco, marginBottom: 2 }}>
                Dia {String(diaEscolhido).padStart(2, "0")}/{String(hoje.mes).padStart(2, "0")} · {dados.porDia[diaEscolhido].length}
              </div>
              {dados.porDia[diaEscolhido].map((c) => (
                <Pessoa key={c.id} c={c} conversa={conversaPorCliente[c.id]} onAbrirConversa={onAbrirConversa} semData />
              ))}
            </div>
          )}

          <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
            <Numero n={dados.passaram} rotulo="já passaram" />
            <Numero n={dados.deHoje.length} rotulo="hoje" />
            <Numero n={dados.aindaVem} rotulo="ainda vêm" />
            <Numero n={dados.aceitam} rotulo="aceitam mensagem" />
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button onClick={onVerLista} style={btnEscuro}>
          <Users size={14} /> Ver os {dados.doMes.length} na lista de Clientes
        </button>
        <button onClick={baixarParaMeta} disabled={baixando} style={btnClaro}>
          <Download size={14} /> Baixar para anúncio na Meta
        </button>
      </div>
    </div>
  );
}

function Pessoa({ c, hoje, conversa, onAbrirConversa, semData }) {
  const seg = SEGMENTOS[c.segmento] || SEGMENTOS.cadastro;
  const ligar = telefoneLigar(c.telefone);
  const pedidos = Number(c.pedidos) || 0;
  const partes = [];
  if (!hoje && !semData) {
    partes.push(`${DIAS_SEMANA[c.data.getUTCDay()]} ${String(c.dia).padStart(2, "0")}/${String(c.data.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  if (c.idadeFaz) partes.push(`faz ${c.idadeFaz} anos`);
  partes.push(pedidos ? `${pedidos} pedido${pedidos === 1 ? "" : "s"}` : "nunca pediu");
  if (c.favorito) partes.push(c.favorito);

  return (
    <div style={linhaPessoa}>
      <div style={{ ...avatar, background: hoje ? "#FF8A5B" : "#E8A33D" }}>{iniciais(c.nome)}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>
          {nomeBonito(c.nome)}
          <span style={{ ...tag, background: seg.fundo, color: seg.cor }}>{seg.nome}</span>
        </div>
        <div style={{ fontSize: 11.5, color: "#7A5A30", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {partes.join(" · ")}
        </div>
        <div style={{ fontSize: 11, color: "#9A7A50" }}>{formataTelefone(c.telefone)}</div>
      </div>
      <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
        {ligar && <a href={ligar} style={btnPessoa}><Phone size={12} /> Ligar</a>}
        {hoje && (
          <button
            onClick={() => conversa && onAbrirConversa?.(conversa.id)}
            disabled={!conversa}
            title={conversa ? "Abrir a conversa no Atendimento" : "Só para quem escreveu nas últimas 24h"}
            style={{ ...btnPessoa, opacity: conversa ? 1 : 0.45, cursor: conversa ? "pointer" : "not-allowed" }}>
            <MessageCircle size={12} /> Conversa
          </button>
        )}
      </div>
    </div>
  );
}

function Numero({ n, rotulo }) {
  return (
    <div style={{ background: "rgba(255,255,255,.85)", borderRadius: 10, padding: "6px 10px", fontSize: 11.5, color: "#6B3F00" }}>
      <b style={{ display: "block", fontSize: 19, color: "#8A2E1F" }}>{n}</b>{rotulo}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------
const faixa = {
  position: "relative", overflow: "hidden", borderRadius: 14, padding: 16, marginBottom: 16, color: "#3A1E00",
  background: "linear-gradient(135deg, #FFD66B 0%, #FFB347 55%, #FF8A5B 100%)",
  boxShadow: "0 6px 18px rgba(255,140,60,.28)",
};
const faixaMini = {
  display: "flex", alignItems: "center", gap: 10, borderRadius: 12, padding: "10px 14px", marginBottom: 16,
  color: "#3A1E00", fontSize: 13, background: "linear-gradient(90deg, #FFD66B, #FFB347)", flexWrap: "wrap",
};
const confete = {
  position: "absolute", right: 14, top: 4, fontSize: 54, opacity: 0.22, transform: "rotate(12deg)", pointerEvents: "none",
};
const grade = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 12, marginTop: 12 };
const bloco = { background: "rgba(255,255,255,.82)", borderRadius: 12, padding: 12, minWidth: 0 };
const tituloBloco = {
  fontSize: 11.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, color: "#8A4A00", marginBottom: 4,
};
const linhaPessoa = { display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: "1px solid #F3E3C8" };
const avatar = {
  width: 32, height: 32, borderRadius: "50%", color: "#FFFFFF", display: "flex", alignItems: "center",
  justifyContent: "center", fontWeight: 800, fontSize: 12, flexShrink: 0,
};
const tag = { fontSize: 9.5, fontWeight: 800, padding: "2px 6px", borderRadius: 999, marginLeft: 5, verticalAlign: "middle" };
const btnPessoa = {
  display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid #E8CFA6", background: "#FFFFFF",
  borderRadius: 8, padding: "5px 8px", fontSize: 11.5, fontWeight: 700, color: "#6B3F00",
  textDecoration: "none", cursor: "pointer", whiteSpace: "nowrap",
};
const calendario = { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 };
const cabCal = { fontSize: 10, fontWeight: 800, textAlign: "center", color: "#8A4A00" };
const celula = {
  position: "relative", height: 38, borderRadius: 7, border: "1px solid #F3E3C8", padding: "3px 4px",
  fontSize: 10.5, fontFamily: "inherit", textAlign: "left", display: "block", boxSizing: "border-box",
};
const btnEscuro = {
  display: "inline-flex", alignItems: "center", gap: 6, background: "#22231F", color: "#FFE9C7", border: "none",
  borderRadius: 9, padding: "8px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer",
};
const btnClaro = {
  display: "inline-flex", alignItems: "center", gap: 5, background: "rgba(255,255,255,.88)", color: "#6B3F00",
  border: "none", borderRadius: 9, padding: "7px 11px", fontSize: 12, fontWeight: 700, cursor: "pointer",
};
const linkBtn = {
  background: "none", border: "none", padding: "6px 0 0", fontSize: 12, fontWeight: 700, color: "#8A4A00",
  textDecoration: "underline", cursor: "pointer",
};

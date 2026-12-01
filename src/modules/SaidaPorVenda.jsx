// ===== SaidaPorVenda.jsx =====
// Supply Chain → Saída por venda (fase 2 do estoque, migração 223).
//
// Todo dia operacional que fecha, o que foi vendido vezes a ficha técnica
// sai do estoque: uma movimentação "venda" por insumo por dia. Quem faz a
// conta é o banco (baixar_vendas_dia); esta tela:
//   * ao abrir, baixa os dias que faltam (baixar_vendas_pendentes) — é a
//     garantia para quando o agendador das 6h não rodou;
//   * mostra quanto saiu, o que vendeu sem ficha (não baixou nada) e os
//     acertos de contagem, que agora querem dizer "sumiu sem venda";
//   * dia a dia, com "refazer" para quando uma ficha for corrigida;
//   * insumo por insumo: entrou, saiu, tem agora e para quantos dias dá,
//     com os pratos de onde saiu.

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, AlertTriangle, Search, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const ESCURO = "#22231F";
const CINZA = "#8A8778";
const VERMELHO = "#A32D2D";
const AMARELO = "#8A6A0F";

const PERIODOS = [
  { valor: 7, rotulo: "7 dias" },
  { valor: 15, rotulo: "15 dias" },
  { valor: 30, rotulo: "30 dias" },
];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function dataDe(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, d);
}
function diaCurto(iso) {
  const d = dataDe(iso);
  return `${SEMANA[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function brl(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}
function qtd(v, un) {
  const n = Number(v) || 0;
  const casas = Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2;
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: casas })}${un ? " " + un : ""}`;
}
function semAcento(t) {
  return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
// para quantos dias dá o que tem, pela média de saída do período
function dura(tem, porDia) {
  const t = Number(tem) || 0, p = Number(porDia) || 0;
  if (t <= 0) return { texto: "—", cor: CINZA };
  if (p <= 0) return { texto: "parado", cor: CINZA };
  const dias = t / p;
  if (dias < 1) return { texto: "menos de 1 dia", cor: VERMELHO };
  if (dias < 3) return { texto: `${Math.floor(dias)} dia${Math.floor(dias) > 1 ? "s" : ""}`, cor: AMARELO };
  if (dias > 60) return { texto: "mais de 60 dias", cor: CINZA };
  return { texto: `${Math.floor(dias)} dias`, cor: ESCURO };
}

export default function SaidaPorVenda({ irPara }) {
  const [periodo, setPeriodo] = useState(7);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [baixando, setBaixando] = useState(false);
  const [refazendo, setRefazendo] = useState(null);
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(null);      // insumo com os pratos abertos
  const [verSemFicha, setVerSemFicha] = useState(false);
  const [aviso, setAviso] = useState("");

  const faltaMigracao = (e) => /does not exist|schema cache|Could not find/i.test(e?.message || "");

  const carregar = useCallback(async (p) => {
    setCarregando(true); setErro("");
    const { data, error } = await supabase.rpc("saida_por_venda", { p_dias: p });
    setCarregando(false);
    if (error) {
      setErro(faltaMigracao(error) ? "Falta rodar a migração 223 no Supabase." : error.message);
      return;
    }
    setDados(data);
  }, []);

  // ao abrir: baixa o que falta, depois mostra
  useEffect(() => {
    (async () => {
      setBaixando(true);
      const { data: n, error } = await supabase.rpc("baixar_vendas_pendentes");
      setBaixando(false);
      if (!error && n > 0) setAviso(`${n} dia${n > 1 ? "s" : ""} baixado${n > 1 ? "s" : ""} agora.`);
      await carregar(periodo);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trocarPeriodo = (p) => { setPeriodo(p); carregar(p); };

  const refazer = async (dia) => {
    setRefazendo(dia); setErro(""); setAviso("");
    const { error } = await supabase.rpc("baixar_vendas_dia", { p_dia: dia });
    setRefazendo(null);
    if (error) { setErro(error.message); return; }
    setAviso(`${diaCurto(dia)} refeito com as fichas de agora.`);
    carregar(periodo);
  };

  const insumos = useMemo(() => {
    const termos = semAcento(busca).split(/\s+/).filter(Boolean);
    return (dados?.insumos || []).filter((i) => termos.every((t) => semAcento(i.nome).includes(t)));
  }, [dados, busca]);

  const negativos = (dados?.insumos || []).filter((i) => Number(i.tem) < 0).length;
  const diasBaixados = (dados?.dias || []).filter((d) => d.pedidos);

  if (carregando && !dados) {
    return (
      <div style={{ ...card, display: "flex", gap: 8, alignItems: "center", color: CINZA, fontSize: 13 }}>
        <Loader2 size={16} className="animate-spin" /> {baixando ? "Baixando as vendas dos dias que faltam…" : "Carregando…"}
      </div>
    );
  }
  if (erro && !dados) {
    return <div style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {erro}</div>;
  }
  if (!dados) return null;

  const inicio = dados.inicio_baixa;
  const nenhumDia = (dados.dias || []).length === 0;

  return (
    <div>
      {/* topo */}
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 800, color: ESCURO }}>O estoque baixa sozinho com a venda</div>
        <div style={explica}>
          Todo dia que fecha, o que foi vendido vezes a ficha técnica sai do estoque. Baixando desde {diaCurto(inicio)}
          {diasBaixados.length > 0 && <> · último dia baixado: {diaCurto(diasBaixados[0].dia)}</>}.
        </div>

        {nenhumDia ? (
          <div style={{ ...caixaBege, marginTop: 12 }}>
            A primeira baixa sai quando o dia {diaCurto(inicio)} fechar: o robô traz os pedidos às 4h e a baixa roda às 6h
            (ou quando alguém abrir esta aba). Até lá não há nada para mostrar.
          </div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
              {PERIODOS.map((p) => (
                <button key={p.valor} onClick={() => trocarPeriodo(p.valor)}
                  style={{ ...chip, ...(periodo === p.valor ? chipAtivo : {}) }}>{p.rotulo}</button>
              ))}
              {carregando && <Loader2 size={15} className="animate-spin" color={CINZA} style={{ alignSelf: "center" }} />}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginTop: 10 }}>
              <Numero titulo="Saiu por venda" valor={brl(dados.custo_baixado)} sub="custo das fichas" />
              <Numero titulo="Vendeu sem ficha" valor={brl(dados.venda_sem_ficha)} cor={Number(dados.venda_sem_ficha) > 0 ? AMARELO : ESCURO}
                sub={Number(dados.venda_sem_ficha) > 0 ? (verSemFicha ? "esconder itens" : "não baixou nada · ver itens") : "tudo tem ficha"}
                onClick={Number(dados.venda_sem_ficha) > 0 ? () => setVerSemFicha((v) => !v) : null} />
              <Numero titulo="Acertos de contagem" valor={brl(dados.acertos)} cor={Number(dados.acertos) < 0 ? VERMELHO : ESCURO}
                sub={Number(dados.acertos) < 0 ? "sumiu sem venda (perda)" : "contagens fechadas com ajuste"} />
            </div>
          </>
        )}

        {verSemFicha && (
          <div style={{ ...caixaBege, marginTop: 10 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Vendeu sem ficha: não baixou nada do estoque</div>
            {(dados.sem_ficha || []).map((s, k) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "3px 0" }}>
                <span>{s.nome} <span style={{ color: CINZA }}>· {qtd(s.qtd)} vendidos{s.tem_prato ? " · prato sem ficha" : " · sem prato"}</span></span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{brl(s.valor)}</span>
              </div>
            ))}
            {irPara && (
              <button onClick={() => irPara("fichas")} style={{ ...linkBtn, marginTop: 6 }}>
                Arrumar em Fichas técnicas → filtro "Vendidos sem ficha"
              </button>
            )}
          </div>
        )}
      </div>

      {erro && <div style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {erro}</div>}
      {aviso && <div style={avisoOk}>{aviso}</div>}

      {/* dia a dia */}
      {!nenhumDia && (
        <div style={card}>
          <div style={titulo}>Dia a dia</div>
          <div style={{ ...gradeDias, color: CINZA, fontSize: 11, borderBottom: "1px solid #EFE9DA", paddingBottom: 4 }}>
            <span>dia</span><span>pedidos</span><span>baixou</span><span>sem ficha</span><span />
          </div>
          {dados.dias.map((d) => {
            const fechado = dataDe(d.dia).getDay() === 1;
            return (
              <div key={d.dia} style={{ ...gradeDias, padding: "6px 0", borderBottom: "1px solid #F3EFE3", fontSize: 12.5 }}>
                <span>{diaCurto(d.dia)}</span>
                {d.pedidos ? (
                  <>
                    <span>{d.pedidos}</span>
                    <span>{brl(d.custo)}</span>
                    <span style={{ color: Number(d.sem_ficha) > 0 ? AMARELO : CINZA }}>{Number(d.sem_ficha) > 0 ? brl(d.sem_ficha) : "—"}</span>
                    <button onClick={() => refazer(d.dia)} disabled={!!refazendo} title="Baixar de novo com as fichas de agora"
                      style={{ ...linkBtn, color: CINZA, fontWeight: 400, display: "inline-flex", alignItems: "center", gap: 4, justifySelf: "end" }}>
                      <RefreshCw size={12} className={refazendo === d.dia ? "animate-spin" : ""} /> refazer
                    </button>
                  </>
                ) : (
                  <span style={{ gridColumn: "2 / -1", color: CINZA }}>
                    {fechado ? "segunda: casa fechada" : d.tem_pedido ? "baixando…" : "esperando os pedidos do CardápioWeb"}
                  </span>
                )}
              </div>
            );
          })}
          <div style={{ ...explica, marginTop: 8 }}>
            Corrigiu uma ficha? "refazer" baixa aquele dia de novo com a ficha de agora, sem duplicar.
          </div>
        </div>
      )}

      {/* insumo por insumo */}
      {!nenhumDia && (
        <div style={card}>
          <div style={titulo}>Insumo por insumo</div>
          <div style={explica}>
            Entrou = compras do período. Saiu = vendas. Tem agora = o que o sistema acha que tem. Clique no insumo para ver de quais pratos saiu.
          </div>
          {negativos > 0 && (
            <div style={{ ...caixaBege, marginTop: 8, color: AMARELO }}>
              {negativos} insumo{negativos > 1 ? "s estão" : " está"} com estoque negativo: o sistema não sabia quanto tinha quando a baixa
              começou. Conte e feche a contagem com "ajustar" (Checklist → contagem do setor) e o número passa a valer.
            </div>
          )}
          <div style={{ position: "relative", marginTop: 10 }}>
            <Search size={15} color={CINZA} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar insumo…"
              style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px 8px 32px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 13, fontFamily: "inherit" }} />
          </div>
          <div style={{ ...gradeInsumos, color: CINZA, fontSize: 11, borderBottom: "1px solid #EFE9DA", padding: "10px 0 4px" }}>
            <span>insumo</span><span>entrou</span><span>saiu</span><span>tem agora</span><span>dura</span>
          </div>
          {insumos.length === 0 && <div style={{ fontSize: 12.5, color: CINZA, padding: "10px 0" }}>Nenhum insumo saiu por venda nesse período.</div>}
          {insumos.map((i) => {
            const d = dura(i.tem, i.por_dia);
            const neg = Number(i.tem) < 0;
            const abrir = aberto === i.id;
            return (
              <div key={i.id} style={{ borderBottom: "1px solid #F3EFE3" }}>
                <div onClick={() => setAberto(abrir ? null : i.id)}
                  style={{ ...gradeInsumos, padding: "7px 0", fontSize: 12.5, cursor: "pointer", alignItems: "center" }}>
                  <span style={{ display: "flex", gap: 4, alignItems: "center", fontWeight: 600 }}>
                    {abrir ? <ChevronDown size={13} color={CINZA} /> : <ChevronRight size={13} color={CINZA} />}{i.nome}
                  </span>
                  <span>{Number(i.entrou) > 0 ? qtd(i.entrou, i.unidade) : "—"}</span>
                  <span>{qtd(i.saiu, i.unidade)}</span>
                  <span style={{ color: neg ? VERMELHO : ESCURO }}>{neg ? "negativo" : qtd(i.tem, i.unidade)}</span>
                  <span style={{ color: neg ? CINZA : d.cor }}>{neg ? "falta contar" : d.texto}</span>
                </div>
                {abrir && (
                  <div style={{ ...caixaBege, margin: "0 0 8px 18px" }}>
                    {(i.pratos || []).map((p, k) => (
                      <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "2px 0" }}>
                        <span>{p.prato} <span style={{ color: CINZA }}>· {qtd(p.pratos)} vendidos</span></span>
                        <span>{qtd(p.qtd, i.unidade)}</span>
                      </div>
                    ))}
                    <div style={{ color: CINZA, marginTop: 4 }}>
                      Saiu {brl(i.custo)} pelo custo médio · {qtd(i.por_dia, i.unidade)} por dia
                      {neg && <> · o sistema mostra {qtd(i.tem, i.unidade)}</>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Numero({ titulo, valor, sub, cor = ESCURO, onClick }) {
  return (
    <div onClick={onClick} style={{ background: "#F7F3E9", borderRadius: 10, padding: "10px 12px", cursor: onClick ? "pointer" : "default" }}>
      <div style={{ fontSize: 12, color: "#5C5A4E" }}>{titulo}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: cor, fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      <div style={{ fontSize: 11, color: onClick ? "#185FA5" : CINZA, lineHeight: 1.35 }}>{sub}</div>
    </div>
  );
}

const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, marginBottom: 12 };
const titulo = { fontSize: 14, fontWeight: 800, color: ESCURO, marginBottom: 6 };
const explica = { fontSize: 12, color: "#5C5A4E", lineHeight: 1.6, marginTop: 3 };
const caixaBege = { background: "#F7F3E9", borderRadius: 10, padding: "9px 11px", fontSize: 12, color: "#5C5A4E", lineHeight: 1.6 };
const chip = { border: "1px solid #E8E2D2", borderRadius: 999, padding: "6px 12px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", background: "#FFFFFF", color: ESCURO };
const chipAtivo = { background: ESCURO, color: "#F3EFE3", borderColor: ESCURO };
const linkBtn = { background: "none", border: "none", padding: 0, color: "#185FA5", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", textAlign: "left" };
const avisoErro = { display: "flex", gap: 8, background: "#FBEAEA", border: "1px solid #F0C9C9", color: VERMELHO, borderRadius: 10, padding: "10px 12px", fontSize: 13, marginBottom: 12 };
const avisoOk = { background: "#E4F2E9", border: "1px solid #BFE3CD", color: "#27500A", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, marginBottom: 12 };
const gradeDias = { display: "grid", gridTemplateColumns: "1.1fr 0.7fr 0.9fr 0.9fr 0.7fr", gap: 8 };
const gradeInsumos = { display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) 0.8fr 0.8fr 0.9fr 0.9fr", gap: 8 };

// ---------------------------------------------------------------------------
// MARGEM POR CANAL — Financeiro → Formação de preços (migração 244)
//
// Quanto cada app come da nossa margem, e quanto acrescentar pra compensar.
//
// Para cada app (iFood, Keeta, 99Food) o dono escolhe dois números:
//   taxa_pct      — quanto o app fica de cada venda (comissão + entrega);
//   acrescimo_pct — quanto o preço no app fica acima do nosso cardápio.
//
// E, produto a produto, a tela mostra três linhas por app:
//   Hoje     — o preço que está no app agora (último pedido que chegou por
//              ele, ou o digitado à mão), quanto está acima do nosso e a
//              margem que sobra. Com "ok", "falta R$" ou "sobra R$".
//   Deveria  — o preço que devolve o MESMO LUCRO EM REAIS do nosso
//              cardápio: preço ÷ (1 − taxa). Só depende da taxa.
//   Seu +%   — o preço com o acréscimo escolhido, e a margem que fica.
//
// Margem aqui é sempre sobre o preço de venda, igual ao resto da Formação
// de preços:  margem = (preço × (1 − taxa) − custo) ÷ preço.
//
// O custo é o da ficha técnica, que a Formação de preços já calculou e
// passa pronto em `pratos[].custo`. Produto sem ficha aparece, mas sem
// margem (custo zero daria margem falsa de 100%).
// ---------------------------------------------------------------------------
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Loader2, AlertTriangle, Search, Pencil, X, Check } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const CANAIS = [
  { chave: "ifood",  nome: "iFood",  padraoTaxa: 23, padraoAcresc: 30 },
  { chave: "keeta",  nome: "Keeta",  padraoTaxa: 15, padraoAcresc: 18 },
  { chave: "food99", nome: "99Food", padraoTaxa: 15, padraoAcresc: 18 },
];

const DIAS_PEDIDOS = 60;

// Diferença menor que isso entre "hoje" e "deveria" conta como ok: os
// preços terminam em ,99 e o arredondamento sozinho já mexe uns centavos.
const TOLERANCIA = 1;

function brl(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function pct0(v) {
  if (v === null || v === undefined || !isFinite(v)) return "—";
  return `${Math.round(v * 100)}%`;
}
function pctSinal(v) {
  if (v === null || v === undefined || !isFinite(v)) return "—";
  const r = Math.round(v * 100);
  return `${r > 0 ? "+" : ""}${r}%`;
}
function pct1(v) {
  return `${(Number(v) || 0).toFixed(1).replace(".", ",")}%`;
}
function semAcento(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function chaveNome(s) { return semAcento(s).trim().replace(/\s+/g, " "); }
function lerNumero(txt) {
  const n = parseFloat(String(txt).replace(/\s/g, "").replace("R$", "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return isFinite(n) ? n : null;
}
// Preço de cardápio termina em ,99: sobe pro real seguinte e tira um centavo.
function arredondar(v) { return Math.ceil(v - 0.001) - 0.01; }
function margem(preco, custo, taxa) {
  if (!preco) return null;
  return (preco * (1 - taxa) - custo) / preco;
}
function corMargem(m) {
  if (m === null || !isFinite(m)) return { background: "#F1ECDF", color: "#8A8778" };
  if (m >= 0.6) return { background: "#EAF6EF", color: "#2F8F5B" };
  if (m >= 0.45) return { background: "#FBF3D9", color: "#8A6A0F" };
  return { background: "#FBEAE6", color: "#B23A26" };
}

const FILTROS = [
  { chave: "nosapps", label: "Com preço em algum app" },
  { chave: "falta",   label: "Abaixo do que deveria" },
  { chave: "margem",  label: "Margem baixa em algum app" },
  { chave: "semapp",  label: "Sem preço em algum app" },
  { chave: "todos",   label: "Todos" },
];

export default function MargemCanais({ pratos, onErro, onRecado }) {
  const [regras, setRegras] = useState(() =>
    Object.fromEntries(CANAIS.map((c) => [c.chave, { taxa: c.padraoTaxa, acresc: c.padraoAcresc }])));
  const [textoRegras, setTextoRegras] = useState({});
  const [vendidos, setVendidos] = useState({});   // `${prato}|${canal}` -> { preco, vendido_em, vendas }
  const [manuais, setManuais] = useState({});     // `${prato}|${canal}` -> preco
  const [falta244, setFalta244] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("nosapps");
  const [corte, setCorte] = useState("45");
  const [editando, setEditando] = useState(null); // { chave, texto }
  const [salvando, setSalvando] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    const [rCanais, rVend, rMan] = await Promise.all([
      supabase.from("precos_canais").select("canal, taxa_pct, acrescimo_pct"),
      supabase.rpc("precos_apps_vendidos", { p_dias: DIAS_PEDIDOS }),
      supabase.from("precos_apps").select("prato_id, canal, preco"),
    ]);
    const faltou = [rCanais, rVend, rMan].some((r) =>
      r.error && /taxa_pct|acrescimo_pct|precos_apps|does not exist|schema cache|Could not find/i.test(r.error.message || ""));
    setFalta244(faltou);
    if (!faltou) {
      const erro = rCanais.error || rVend.error || rMan.error;
      if (erro && onErro) onErro(erro.message);
    }
    if (!rCanais.error && rCanais.data) {
      setRegras((atual) => {
        const novo = { ...atual };
        for (const c of rCanais.data) {
          if (!novo[c.canal]) continue;
          novo[c.canal] = {
            taxa: c.taxa_pct ?? novo[c.canal].taxa,
            acresc: c.acrescimo_pct ?? novo[c.canal].acresc,
          };
        }
        return novo;
      });
      setTextoRegras({});
    }
    const v = {};
    (rVend.data || []).forEach((l) => {
      v[`${l.prato_id}|${l.canal}`] = { preco: Number(l.preco), vendido_em: l.vendido_em, vendas: Number(l.vendas) || 0 };
    });
    setVendidos(v);
    const m = {};
    (rMan.data || []).forEach((l) => { m[`${l.prato_id}|${l.canal}`] = Number(l.preco); });
    setManuais(m);
    setCarregando(false);
  }, [onErro]);

  useEffect(() => { carregar(); }, [carregar]);

  // ---- gravar regra de um canal -----------------------------------------
  async function gravarRegra(canal, campo) {
    const chaveTexto = `${canal}|${campo}`;
    const texto = textoRegras[chaveTexto];
    if (texto === undefined) return;
    const n = lerNumero(texto);
    const limites = campo === "taxa" ? [0, 89] : [-50, 300];
    if (n === null || n < limites[0] || n > limites[1]) {
      onErro && onErro(campo === "taxa"
        ? "A taxa do app tem que ficar entre 0% e 89%."
        : "O acréscimo tem que ficar entre −50% e +300%.");
      setTextoRegras((t) => { const x = { ...t }; delete x[chaveTexto]; return x; });
      return;
    }
    setRegras((r) => ({ ...r, [canal]: { ...r[canal], [campo]: n } }));
    setTextoRegras((t) => { const x = { ...t }; delete x[chaveTexto]; return x; });
    if (falta244) return; // sem a 244, só vale na tela
    setSalvando(chaveTexto);
    const { error } = await supabase.from("precos_canais")
      .update({ [campo === "taxa" ? "taxa_pct" : "acrescimo_pct"]: n, atualizado_em: new Date().toISOString() })
      .eq("canal", canal);
    setSalvando("");
    if (error) onErro && onErro(error.message);
    else onRecado && onRecado(`${CANAIS.find((c) => c.chave === canal)?.nome}: ${campo === "taxa" ? "taxa" : "acréscimo"} gravado em ${pct1(n)}.`);
  }

  // ---- preço digitado à mão ----------------------------------------------
  async function gravarManual(pratoId, canal, texto) {
    const chave = `${pratoId}|${canal}`;
    setEditando(null);
    const limpo = String(texto || "").trim();
    setSalvando(chave);
    if (limpo === "") {
      const { error } = await supabase.from("precos_apps").delete().eq("prato_id", pratoId).eq("canal", canal);
      setSalvando("");
      if (error) { onErro && onErro(error.message); return; }
      setManuais((m) => { const x = { ...m }; delete x[chave]; return x; });
      return;
    }
    const n = lerNumero(limpo);
    if (n === null || n <= 0) { setSalvando(""); onErro && onErro("Preço inválido."); return; }
    const { error } = await supabase.from("precos_apps")
      .upsert({ prato_id: pratoId, canal, preco: n, atualizado_em: new Date().toISOString() });
    setSalvando("");
    if (error) { onErro && onErro(error.message); return; }
    setManuais((m) => ({ ...m, [chave]: n }));
  }

  // ---- contas -------------------------------------------------------------
  const linhas = useMemo(() => {
    return (pratos || [])
      .filter((p) => Number(p.preco_venda) > 0)
      .map((p) => {
        const preco = Number(p.preco_venda);
        const custo = p.temFicha ? Number(p.custo) || 0 : null;
        const apps = {};
        for (const c of CANAIS) {
          const t = (Number(regras[c.chave].taxa) || 0) / 100;
          const a = (Number(regras[c.chave].acresc) || 0) / 100;
          const k = `${p.id}|${c.chave}`;
          const manual = manuais[k];
          const lido = vendidos[k];
          const hoje = manual ?? lido?.preco ?? null;
          const deveria = arredondar(preco / (1 - t));
          const comAcresc = arredondar(preco * (1 + a));
          apps[c.chave] = {
            hoje, manual: manual !== undefined, lido,
            acrescHoje: hoje ? hoje / preco - 1 : null,
            margemHoje: hoje && custo !== null ? margem(hoje, custo, t) : null,
            dif: hoje ? hoje - deveria : null,
            deveria, comAcresc,
            margemCom: custo !== null ? margem(comAcresc, custo, t) : null,
          };
        }
        return {
          ...p, preco, custo,
          margemNosso: custo !== null ? margem(preco, custo, 0) : null,
          apps,
        };
      });
  }, [pratos, regras, vendidos, manuais]);

  // Resumo de cada canal: acréscimo médio praticado hoje e margem média.
  const resumo = useMemo(() => {
    const r = {};
    for (const c of CANAIS) {
      const comPreco = linhas.filter((l) => l.apps[c.chave].hoje);
      const acrescs = comPreco.map((l) => l.apps[c.chave].acrescHoje);
      const comMargem = linhas.filter((l) => l.apps[c.chave].margemCom !== null);
      const abaixo = comPreco.filter((l) => l.apps[c.chave].dif < -TOLERANCIA).length;
      r[c.chave] = {
        n: comPreco.length,
        acrescMedio: acrescs.length ? acrescs.reduce((s, x) => s + x, 0) / acrescs.length : null,
        margemCom: comMargem.length
          ? comMargem.reduce((s, l) => s + l.apps[c.chave].margemCom, 0) / comMargem.length : null,
        abaixo,
      };
    }
    return r;
  }, [linhas]);

  const visiveis = useMemo(() => {
    const q = chaveNome(busca);
    const limite = (lerNumero(corte) ?? 45) / 100;
    return linhas.filter((l) => {
      if (q && !chaveNome(l.nome).includes(q)) return false;
      const apps = CANAIS.map((c) => l.apps[c.chave]);
      if (filtro === "nosapps") return apps.some((a) => a.hoje);
      if (filtro === "falta") return apps.some((a) => a.hoje && a.dif < -TOLERANCIA);
      if (filtro === "margem") return apps.some((a) => a.margemHoje !== null && a.margemHoje < limite);
      if (filtro === "semapp") return apps.some((a) => !a.hoje);
      return true;
    });
  }, [linhas, busca, filtro, corte]);

  const grupos = useMemo(() => {
    const porLinha = new Map();
    for (const l of visiveis) {
      const g = l.linha_produto || "Sem linha";
      if (!porLinha.has(g)) porLinha.set(g, []);
      porLinha.get(g).push(l);
    }
    return Array.from(porLinha.entries())
      .sort(([a], [b]) => (a === "Sem linha") - (b === "Sem linha") || a.localeCompare(b))
      .map(([g, itens]) => [g, itens.sort((a, b) => a.nome.localeCompare(b.nome))]);
  }, [visiveis]);

  if (carregando) {
    return <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#8A8778" }}>
      <Loader2 size={16} /> Lendo os preços dos apps nos pedidos…
    </div>;
  }

  return (
    <div>
      {falta244 && (
        <div style={aviso}>
          <AlertTriangle size={16} />
          <div>Falta rodar a <b>migração 244</b> no Supabase. Sem ela a tela não lê o preço dos apps nem grava a taxa e o acréscimo.</div>
        </div>
      )}

      {/* ---- regras de cada canal ---- */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10, marginBottom: 12 }}>
        {CANAIS.map((c) => {
          const rg = regras[c.chave];
          const t = (Number(rg.taxa) || 0) / 100;
          const empate = 1 / (1 - t) - 1;
          const rs = resumo[c.chave];
          const campo = (nome) => {
            const k = `${c.chave}|${nome}`;
            const valor = textoRegras[k] ?? String(rg[nome]).replace(".", ",");
            return (
              <input value={valor}
                onChange={(e) => setTextoRegras((x) => ({ ...x, [k]: e.target.value }))}
                onBlur={() => gravarRegra(c.chave, nome)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={{ ...inputNum, opacity: salvando === k ? 0.5 : 1 }} inputMode="decimal" />
            );
          };
          return (
            <div key={c.chave} style={card}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>{c.nome}</div>
              <div style={linhaCampo}><span>O {c.nome} fica com</span><span>{campo("taxa")} %</span></div>
              <div style={{ background: "#FBEAE6", color: "#B23A26", borderRadius: 10, padding: 10, margin: "10px 0 8px" }}>
                <div style={{ fontSize: 22, fontWeight: 800 }}>−{Math.round(t * 100)} pontos</div>
                <div style={{ fontSize: 12, lineHeight: 1.45 }}>de margem, se vender lá pelo mesmo preço do nosso cardápio</div>
              </div>
              <div style={dica}>
                Hoje vocês acrescentam, em média: <b>{rs.acrescMedio === null ? "—" : pctSinal(rs.acrescMedio)}</b>
                <span style={{ fontSize: 11 }}> ({rs.n} {rs.n === 1 ? "produto" : "produtos"})</span>
              </div>
              <div style={dica}>Deveria ser, pra não perder nada: <b>+{pct1(empate * 100)}</b></div>
              {rs.abaixo > 0 && (
                <div style={{ ...dica, color: "#B23A26" }}>{rs.abaixo} {rs.abaixo === 1 ? "produto está abaixo" : "produtos estão abaixo"} do que deveria</div>
              )}
              <div style={{ ...linhaCampo, marginTop: 10 }}><b>Você decide o acréscimo</b><span>+{campo("acresc")} %</span></div>
              <div style={{ fontSize: 12.5, borderTop: "1px dashed #E8E2D2", paddingTop: 8, marginTop: 8 }}>
                Com +{String(rg.acresc).replace(".", ",")}%, a margem média lá fica em{" "}
                <span style={{ ...selo, ...corMargem(rs.margemCom) }}>{pct0(rs.margemCom)}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* ---- busca e filtros ---- */}
      <div style={{ position: "relative", marginBottom: 10 }}>
        <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "#8A8778" }} />
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto…"
          style={{ ...inputTexto, width: "100%", paddingLeft: 30 }} />
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        {FILTROS.map((f) => (
          <button key={f.chave} onClick={() => setFiltro(f.chave)}
            style={{ ...chip, ...(filtro === f.chave ? chipAtivo : {}) }}>
            {f.label}
          </button>
        ))}
        {filtro === "margem" && (
          <span style={{ fontSize: 12.5, color: "#6B6558" }}>
            abaixo de <input value={corte} onChange={(e) => setCorte(e.target.value)}
              style={{ ...inputNum, width: 50 }} inputMode="decimal" /> %
          </span>
        )}
        <span style={{ marginLeft: "auto", fontSize: 12, color: "#8A8778" }}>{visiveis.length} produtos</span>
      </div>

      {/* ---- tabela ---- */}
      {grupos.length === 0 ? (
        <div style={{ ...card, color: "#8A8778", fontSize: 13 }}>Nenhum produto com esse filtro.</div>
      ) : (
        <div style={{ overflowX: "auto", background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12 }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 920, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={th}>Produto</th>
                <th style={th}>Custo</th>
                <th style={th}>Nosso cardápio</th>
                {CANAIS.map((c) => <th key={c.chave} style={th}>{c.nome} (fica com {String(regras[c.chave].taxa).replace(".", ",")}%)</th>)}
              </tr>
            </thead>
            <tbody>
              {grupos.map(([g, itens]) => (
                <React.Fragment key={g}>
                  <tr><td colSpan={3 + CANAIS.length} style={tdGrupo}>{g}</td></tr>
                  {itens.map((l) => (
                    <tr key={l.id}>
                      <td style={td}><b>{l.nome}</b></td>
                      <td style={td}>
                        {l.custo === null
                          ? <span style={{ ...selo, background: "#F1ECDF", color: "#8A8778" }}>sem ficha</span>
                          : brl(l.custo)}
                      </td>
                      <td style={td}>
                        <span style={{ fontWeight: 700 }}>{brl(l.preco)}</span>
                        {l.margemNosso !== null && <span style={{ ...selo, ...corMargem(l.margemNosso) }}>{pct0(l.margemNosso)}</span>}
                        {l.custo !== null && <span style={peq}>lucro {brl(l.preco - l.custo)}</span>}
                      </td>
                      {CANAIS.map((c) => {
                        const a = l.apps[c.chave];
                        const k = `${l.id}|${c.chave}`;
                        const editandoAqui = editando?.chave === k;
                        return (
                          <td key={c.chave} style={{ ...td, opacity: salvando === k ? 0.5 : 1 }}>
                            <div style={linhaCel}>
                              <span style={rotulo}>Hoje</span>
                              {editandoAqui ? (
                                <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                                  <input autoFocus value={editando.texto}
                                    onChange={(e) => setEditando({ chave: k, texto: e.target.value })}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") gravarManual(l.id, c.chave, editando.texto);
                                      if (e.key === "Escape") setEditando(null);
                                    }}
                                    placeholder="vazio = pelos pedidos"
                                    style={{ ...inputNum, width: 90 }} inputMode="decimal" />
                                  <button onClick={() => gravarManual(l.id, c.chave, editando.texto)} style={btnIcone} title="Gravar"><Check size={13} /></button>
                                  <button onClick={() => setEditando(null)} style={btnIcone} title="Cancelar"><X size={13} /></button>
                                </span>
                              ) : a.hoje ? (
                                <>
                                  <span style={{ fontWeight: 700 }}>{brl(a.hoje)}</span>
                                  <span style={{ fontSize: 11.5, color: "#6B6558", fontWeight: 700, marginLeft: 4 }}>{pctSinal(a.acrescHoje)}</span>
                                  {a.margemHoje !== null && <span style={{ ...selo, ...corMargem(a.margemHoje) }}>{pct0(a.margemHoje)}</span>}
                                  {Math.abs(a.dif) < TOLERANCIA
                                    ? <span style={{ ...selo, background: "#EAF6EF", color: "#2F8F5B" }}>ok</span>
                                    : a.dif < 0
                                      ? <span style={{ ...selo, background: "#FBEAE6", color: "#B23A26" }}>falta {brl(-a.dif)}</span>
                                      : <span style={{ ...selo, background: "#FBF3D9", color: "#8A6A0F" }}>sobra {brl(a.dif)}</span>}
                                  <button onClick={() => setEditando({ chave: k, texto: a.manual ? String(a.hoje).replace(".", ",") : "" })}
                                    style={btnIcone} title="Digitar o preço do app à mão"><Pencil size={12} /></button>
                                </>
                              ) : (
                                <>
                                  <span style={{ color: "#B8B3A4", fontSize: 12 }}>sem venda em {DIAS_PEDIDOS} dias</span>
                                  <button onClick={() => setEditando({ chave: k, texto: "" })}
                                    style={btnIcone} title="Digitar o preço do app à mão"><Pencil size={12} /></button>
                                </>
                              )}
                            </div>
                            {a.hoje && !editandoAqui && (
                              <div style={{ ...peq, marginTop: -2, marginBottom: 4 }}>
                                {a.manual ? "digitado à mão" : `do último pedido · ${a.lido?.vendas || 0} ${(a.lido?.vendas || 0) === 1 ? "venda" : "vendas"}`}
                              </div>
                            )}
                            <div style={linhaCel}>
                              <span style={rotulo}>Deveria</span>
                              <span style={{ fontWeight: 700 }}>{brl(a.deveria)}</span>
                              <span style={{ ...peq, display: "inline", marginLeft: 4, marginTop: 0 }}>pra não perder</span>
                            </div>
                            <div style={{ ...linhaCel, borderTop: "1px dashed #E8E2D2", paddingTop: 5, marginBottom: 0 }}>
                              <span style={rotulo}>Seu +{String(regras[c.chave].acresc).replace(".", ",")}%</span>
                              <span style={{ fontWeight: 700 }}>{brl(a.comAcresc)}</span>
                              {a.margemCom !== null && <span style={{ ...selo, ...corMargem(a.margemCom) }}>{pct0(a.margemCom)}</span>}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ fontSize: 12, color: "#8A8778", lineHeight: 1.6, marginTop: 10 }}>
        <b>Margem:</b>{" "}
        <span style={{ ...selo, ...corMargem(0.7) }}>60%+</span> boa ·{" "}
        <span style={{ ...selo, ...corMargem(0.5) }}>45–60%</span> atenção ·{" "}
        <span style={{ ...selo, ...corMargem(0.3) }}>abaixo de 45%</span> ruim<br />
        <b>Hoje</b> — preço que está no app agora: o do último pedido que chegou por ele nos últimos {DIAS_PEDIDOS} dias, ou o que você digitou no lápis.
        Ao lado, quanto está acima do nosso cardápio, a margem e se está <b>ok</b>, <b>falta</b> ou <b>sobra</b> em relação ao “deveria”.<br />
        <b>Deveria</b> — o preço que devolve o mesmo lucro em reais do nosso cardápio: preço ÷ (1 − taxa do app).<br />
        <b>Seu +%</b> — o preço com o acréscimo que você escolheu no card do app, e a margem que fica.<br />
        Esta tela só mostra e calcula: mudar o preço dentro do iFood, Keeta ou 99Food continua sendo feito no próprio app.
      </div>
    </div>
  );
}

// ---- estilos ------------------------------------------------------------
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const linhaCampo = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 13, marginBottom: 6 };
const dica = { fontSize: 12, color: "#8A8778", lineHeight: 1.5 };
const inputNum = { width: 64, padding: "6px 8px", border: "1px solid #E8E2D2", borderRadius: 8, fontFamily: "inherit",
                   fontSize: 13, fontWeight: 700, textAlign: "right", background: "#FBF8F0", color: "#22231F" };
const inputTexto = { padding: "9px 12px", border: "1px solid #E8E2D2", borderRadius: 10, fontFamily: "inherit",
                     fontSize: 13, background: "#FFFFFF", color: "#22231F", boxSizing: "border-box" };
const chip = { display: "inline-flex", alignItems: "center", gap: 4, padding: "7px 12px", borderRadius: 999,
               border: "1px solid #E8E2D2", background: "#FFFFFF", color: "#8A8778", fontSize: 12, fontWeight: 600,
               cursor: "pointer", fontFamily: "inherit" };
const chipAtivo = { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const selo = { display: "inline-block", marginLeft: 4, fontSize: 11.5, fontWeight: 800, borderRadius: 6, padding: "2px 6px" };
const peq = { display: "block", fontSize: 11.5, color: "#8A8778", marginTop: 3 };
const th = { textAlign: "left", padding: "9px 10px", fontSize: 10.5, fontWeight: 800, letterSpacing: 0.4,
             textTransform: "uppercase", color: "#8A8778", background: "#FAF7EF", whiteSpace: "nowrap",
             borderBottom: "1px solid #E8E2D2" };
const td = { padding: "9px 10px", borderBottom: "1px solid #F1ECDF", verticalAlign: "top" };
const tdGrupo = { padding: "8px 10px", background: "#F4F2EC", fontWeight: 800, fontSize: 11.5, color: "#6B6558",
                  textTransform: "uppercase", letterSpacing: 0.3 };
const linhaCel = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 2, marginBottom: 5, fontSize: 12.5 };
const rotulo = { display: "inline-block", minWidth: 58, fontSize: 10.5, color: "#8A8778", fontWeight: 800,
                 textTransform: "uppercase", letterSpacing: 0.2 };
const btnIcone = { border: "none", background: "transparent", color: "#8A8778", cursor: "pointer", padding: 2,
                   display: "inline-flex", alignItems: "center", marginLeft: 2 };
const aviso = { display: "flex", alignItems: "center", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A",
                color: "#7A6A1E", borderRadius: 10, padding: "11px 13px", fontSize: 12.5, marginBottom: 12 };

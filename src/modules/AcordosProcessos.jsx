// ===== AcordosProcessos.jsx =====
// Contas a pagar → "Acordos e processos" (migração 293). Cada acordo tem
// uma ficha com o contrato; as parcelas são linhas de contas_pagar com
// acordo_id, as mesmas que aparecem na aba "Contas do mês".
import React, { useState, useEffect, useCallback } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, FileText, Paperclip, Plus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

const CHAVE = "financeiro.contaspagar";
const PASTA = "acordos";

const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmtData = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("pt-BR") : "—");
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// "1.500,00", "1500,5" ou "1500.50" → número
function lerValor(t) {
  const s = String(t ?? "").replace(/[^\d.,]/g, "");
  if (s.includes(",")) return round2(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return round2(s.replace(/\./g, ""));
  return round2(s);
}
const escreverValor = (n) => round2(n).toFixed(2).replace(".", ",");
// Dia 31 num mês de 30 vira dia 30, sem pular para o mês seguinte.
function somarMeses(data, n) {
  const [a, m, d] = data.split("-").map(Number);
  const ultimo = new Date(a, m + n, 0).getDate();
  const alvo = new Date(a, m - 1 + n, 1);
  return `${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
const falta = (p) => (p.status === "pago" ? 0 : round2(p.valor_total - (p.valor_pago || 0)));

const FICHA_VAZIA = {
  tipo: "divida", credor: "", descricao: "", numero_processo: "", data_acordo: "", valor_original: "",
  regra_atraso: "", observacao: "", plano_conta: "0.3", centro_custo: "administrativo", forma_pagamento: "",
};

export default function AcordosProcessos() {
  const [acordos, setAcordos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [editar, setEditar] = useState(false);
  const [aberto, setAberto] = useState(null);
  const [criando, setCriando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [pagando, setPagando] = useState(null); // { id, data }

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from("acordos")
      .select("*, acordo_anexos(id, caminho, nome), contas_pagar(id, valor_total, valor_pago, status, data_vencimento, parcela, parcelas_total)")
      .order("criado_em", { ascending: false });
    setCarregando(false);
    if (error) { setErro(error.message); return; }
    setAcordos((data || []).map((a) => ({
      ...a,
      parcelas: [...(a.contas_pagar || [])].sort((x, y) => (x.parcela || 0) - (y.parcela || 0)),
    })));
  }, []);
  useEffect(() => {
    carregar();
    supabase.rpc("pode_editar", { p_chave: CHAVE }).then(({ data }) => setEditar(data === true));
  }, [carregar]);

  const anexar = async (acordoId, arquivos) => {
    for (const arquivo of arquivos) {
      const ext = (arquivo.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "");
      const caminho = `${acordoId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: e1 } = await supabase.storage.from(PASTA).upload(caminho, arquivo);
      if (e1) throw new Error(`Não consegui guardar "${arquivo.name}": ${e1.message}`);
      const { error: e2 } = await supabase.from("acordo_anexos").insert({ acordo_id: acordoId, caminho, nome: arquivo.name });
      if (e2) { await supabase.storage.from(PASTA).remove([caminho]); throw new Error(e2.message); }
    }
  };

  const executar = async (tarefa) => {
    if (ocupado) return;
    setOcupado(true); setErro("");
    try { await tarefa(); } catch (e) { setErro(e.message || "Não deu certo. Tente de novo."); }
    await carregar();
    setOcupado(false);
  };

  // A janela abre antes da consulta: o Safari do iPhone bloqueia se for depois.
  const abrirArquivo = async (anexo) => {
    const janela = window.open("", "_blank");
    const { data, error } = await supabase.storage.from(PASTA).createSignedUrl(anexo.caminho, 600);
    if (error) { if (janela) janela.close(); setErro("Não consegui abrir o arquivo."); return; }
    if (janela) janela.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };

  const pagar = (p) => executar(async () => {
    const resta = falta(p);
    const { data: u } = await supabase.auth.getUser();
    const { error: e1 } = await supabase.from("pagamentos_conta").insert({
      conta_pagar_id: p.id, valor: resta, data_pagamento: pagando.data, criado_por: u?.user?.id,
    });
    if (e1) throw new Error(e1.message);
    const { error: e2 } = await supabase.from("contas_pagar").update({ valor_pago: p.valor_total, status: "pago" }).eq("id", p.id);
    if (e2) throw new Error(e2.message);
    setPagando(null);
  });

  const excluir = (a) => {
    if (!window.confirm(`Excluir o acordo com ${a.credor}, as ${a.parcelas.length} parcelas e os arquivos? Não dá para desfazer.`)) return;
    executar(async () => {
      const { error } = await supabase.rpc("excluir_acordo", { p_acordo: a.id });
      if (error) throw new Error(error.message);
      const caminhos = (a.acordo_anexos || []).map((x) => x.caminho);
      if (caminhos.length) await supabase.storage.from(PASTA).remove(caminhos);
    });
  };

  const hoje = hojeLocal();
  const mes = hoje.slice(0, 7);
  const todas = acordos.flatMap((a) => a.parcelas);
  const soma = (lista) => round2(lista.reduce((s, p) => s + falta(p), 0));
  const atrasado = soma(todas.filter((p) => p.data_vencimento && p.data_vencimento < hoje));

  return (
    <div>
      {erro && <div role="alert" style={aviso}><AlertTriangle size={16} style={{ flexShrink: 0 }} /> {erro}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, marginBottom: 14 }}>
        <Numero rotulo="Falta pagar neste mês" valor={soma(todas.filter((p) => String(p.data_vencimento).slice(0, 7) === mes))} />
        <Numero rotulo="Falta pagar no total" valor={soma(todas)} />
        {atrasado > 0 && <Numero rotulo="Atrasado" valor={atrasado} cor="#A32D2D" />}
      </div>

      {editar && !criando && (
        <button onClick={() => setCriando(true)} style={{ ...botao, ...botaoEscuro, width: "100%", marginBottom: 14 }}>
          <Plus size={15} /> Novo acordo ou processo
        </button>
      )}
      {criando && (
        <NovoAcordo
          aoCancelar={() => setCriando(false)}
          aoSalvar={async (ficha, parcelas, arquivos) => {
            const { data: id, error } = await supabase.rpc("criar_acordo", { p_acordo: ficha, p_parcelas: parcelas });
            if (error) throw new Error(error.message);
            // Daqui em diante o acordo já existe: falha no arquivo não pode
            // manter o formulário aberto, senão salvar de novo duplica.
            setCriando(false); setAberto(id); setErro("");
            try { await anexar(id, arquivos); }
            catch (e) { setErro(`O acordo foi lançado, mas faltou o arquivo. ${e.message} Anexe pela ficha.`); }
            await carregar();
          }} />
      )}

      {carregando ? <div style={fraco}>Carregando…</div> : acordos.length === 0 && !criando ? (
        <div style={{ ...cartao, ...fraco }}>Nenhum acordo ou processo lançado ainda.</div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {acordos.map((a) => {
            const pagas = a.parcelas.filter((p) => p.status === "pago").length;
            const total = round2(a.parcelas.reduce((s, p) => s + Number(p.valor_total), 0));
            const proxima = a.parcelas.find((p) => p.status !== "pago");
            const temAtraso = a.parcelas.some((p) => p.status !== "pago" && p.data_vencimento < hoje);
            const estaAberto = aberto === a.id;
            const semPagamento = a.parcelas.every((p) => p.status === "pendente");
            return (
              <div key={a.id} style={{ ...cartao, borderColor: temAtraso ? "#F09995" : "#E8E2D2" }}>
                <button onClick={() => setAberto(estaAberto ? null : a.id)} aria-expanded={estaAberto} style={cabecalho}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" }}>{a.credor}</div>
                    {a.descricao && <div style={fraco}>{a.descricao}</div>}
                    {a.numero_processo && <div style={{ ...fraco, overflowWrap: "anywhere" }}>Processo {a.numero_processo}</div>}
                  </div>
                  <span style={{ ...selo, ...(a.tipo === "processo" ? { background: "#FAEEDA", color: "#633806" } : { background: "#E6F1FB", color: "#0C447C" }) }}>
                    {a.tipo === "processo" ? "Processo" : "Dívida"}
                  </span>
                  {estaAberto ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                <div style={{ height: 6, background: "#F0EBDD", borderRadius: 3, margin: "10px 0 6px" }}>
                  <div style={{ width: `${a.parcelas.length ? (pagas / a.parcelas.length) * 100 : 0}%`, height: 6, background: "#639922", borderRadius: 3 }} />
                </div>
                <div style={fraco}>
                  {pagas} de {a.parcelas.length} pagas · falta <b style={{ color: "#22231F" }}>{brl(soma(a.parcelas))}</b> de {brl(total)}
                </div>
                {proxima ? (
                  <div style={{ fontSize: 12.5, marginTop: 4, color: temAtraso ? "#A32D2D" : "#22231F" }}>
                    {temAtraso ? "Atrasada" : "Próxima"}: {fmtData(proxima.data_vencimento)} · {brl(falta(proxima))}
                  </div>
                ) : <div style={{ fontSize: 12.5, marginTop: 4, color: "#27500A" }}>Quitado</div>}

                {estaAberto && (
                  <div style={{ marginTop: 12 }}>
                    {a.regra_atraso && <div style={{ ...aviso, marginBottom: 10 }}><AlertTriangle size={15} style={{ flexShrink: 0 }} /><span><b>Se atrasar:</b> {a.regra_atraso}</span></div>}
                    {(a.data_acordo || a.valor_original != null) && (
                      <div style={{ ...fraco, marginBottom: 8 }}>
                        {a.data_acordo && <>Assinado em {fmtData(a.data_acordo)}</>}
                        {a.data_acordo && a.valor_original != null && " · "}
                        {a.valor_original != null && <>dívida original {brl(a.valor_original)}</>}
                      </div>
                    )}
                    {a.observacao && <div style={{ fontSize: 12.5, marginBottom: 8, whiteSpace: "pre-wrap" }}>{a.observacao}</div>}

                    {(a.acordo_anexos || []).map((x) => (
                      <button key={x.id} onClick={() => abrirArquivo(x)} style={{ ...botao, width: "100%", justifyContent: "flex-start", marginBottom: 6, overflowWrap: "anywhere", textAlign: "left" }}>
                        <FileText size={15} style={{ flexShrink: 0 }} /> {x.nome}
                      </button>
                    ))}
                    {!(a.acordo_anexos || []).length && <div style={{ fontSize: 12.5, color: "#A32D2D", marginBottom: 6 }}>Contrato ainda não anexado.</div>}
                    {editar && (
                      <label style={{ ...botao, marginBottom: 10 }}>
                        <Paperclip size={15} /> {ocupado ? "Aguarde…" : "Anexar contrato"}
                        <input type="file" multiple accept="application/pdf,image/*" disabled={ocupado} style={escondido}
                          onChange={(e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) executar(() => anexar(a.id, f)); }} />
                      </label>
                    )}

                    {a.parcelas.map((p) => {
                      const atrasada = p.status !== "pago" && p.data_vencimento < hoje;
                      return (
                        <div key={p.id} style={{ borderTop: "1px solid #F0EBDD", padding: "9px 0" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                            <div style={{ flex: 1 }}>
                              <div>{p.parcela}/{p.parcelas_total} · {fmtData(p.data_vencimento)}</div>
                              <div style={fraco}>{brl(p.valor_total)}{p.status === "parcial" && ` · falta ${brl(falta(p))}`}</div>
                            </div>
                            {p.status === "pago" ? <span style={{ ...selo, background: "#EAF3DE", color: "#27500A" }}>Paga</span> : (
                              <>
                                {atrasada && <span style={{ ...selo, background: "#FCEBEB", color: "#A32D2D" }}>Atrasada</span>}
                                {editar && pagando?.id !== p.id && <button onClick={() => setPagando({ id: p.id, data: hoje })} style={botao}>Pagar</button>}
                              </>
                            )}
                          </div>
                          {pagando?.id === p.id && (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                              <input type="date" aria-label="Data do pagamento" value={pagando.data} max={hoje}
                                onChange={(e) => setPagando({ id: p.id, data: e.target.value })} style={{ ...campo, width: "auto", flex: 1 }} />
                              <button disabled={ocupado || !pagando.data} onClick={() => pagar(p)} style={{ ...botao, ...botaoEscuro }}><Check size={14} /> Pago {brl(falta(p))}</button>
                              <button onClick={() => setPagando(null)} style={botao}>Cancelar</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {editar && semPagamento && (
                      <button onClick={() => excluir(a)} disabled={ocupado} style={{ ...botao, color: "#A32D2D", marginTop: 6 }}><Trash2 size={14} /> Excluir acordo</button>
                    )}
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

function NovoAcordo({ aoSalvar, aoCancelar }) {
  const [f, setF] = useState(FICHA_VAZIA);
  const [g, setG] = useState({ entrada: "", dataEntrada: "", qtd: "", valor: "", primeira: "" });
  const [parcelas, setParcelas] = useState([]); // { vencimento, valor (texto), paga }
  const [arquivos, setArquivos] = useState([]);
  const [planos, setPlanos] = useState([]);
  const [formas, setFormas] = useState([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    supabase.from("plano_contas").select("codigo, nome, ordem").eq("ativo", true).order("ordem")
      .then(({ data }) => setPlanos((data || []).filter((p) => p.codigo.includes(".") && !["0.1", "0.2", "3.1"].includes(p.codigo) && !/^[12]\./.test(p.codigo))));
    supabase.from("listas_opcoes").select("valor, rotulo").eq("lista", "forma_pagamento").eq("ativo", true).order("ordem")
      .then(({ data }) => setFormas(data || []));
  }, []);

  const muda = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const mudaG = (k) => (e) => setG((x) => ({ ...x, [k]: e.target.value }));
  const mudaParcela = (i, k, v) => setParcelas((l) => l.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  const montar = () => {
    const qtd = parseInt(g.qtd, 10);
    const temEntrada = lerValor(g.entrada) > 0;
    if (!qtd || qtd < 1 || qtd > 240 || lerValor(g.valor) <= 0 || !g.primeira) { setErro("Preencha quantidade, valor e o primeiro vencimento."); return; }
    if (temEntrada && !g.dataEntrada) { setErro("Informe a data da entrada."); return; }
    setErro("");
    const lista = Array.from({ length: qtd }, (_, i) => ({ vencimento: somarMeses(g.primeira, i), valor: escreverValor(lerValor(g.valor)), paga: false }));
    setParcelas(temEntrada ? [{ vencimento: g.dataEntrada, valor: escreverValor(lerValor(g.entrada)), paga: false }, ...lista] : lista);
  };

  const salvar = async () => {
    if (!f.credor.trim()) { setErro("Informe para quem é a dívida."); return; }
    if (!parcelas.length) { setErro("Monte as parcelas antes de salvar."); return; }
    if (parcelas.some((p) => !p.vencimento || lerValor(p.valor) <= 0)) { setErro("Toda parcela precisa de valor e vencimento."); return; }
    setErro(""); setSalvando(true);
    try {
      await aoSalvar(
        { ...f, valor_original: f.valor_original ? String(lerValor(f.valor_original)) : "" },
        parcelas.map((p) => ({ vencimento: p.vencimento, valor: lerValor(p.valor), paga: p.paga })), arquivos);
    } catch (e) { setErro(e.message || "Não consegui salvar."); setSalvando(false); }
  };

  return (
    <div style={{ ...cartao, marginBottom: 14, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {[["divida", "Dívida"], ["processo", "Processo"]].map(([v, r]) => (
          <button key={v} aria-pressed={f.tipo === v} onClick={() => setF((x) => ({ ...x, tipo: v }))}
            style={{ ...botao, flex: 1, ...(f.tipo === v ? botaoEscuro : {}) }}>{r}</button>
        ))}
      </div>
      <Campo rotulo="Para quem (credor)"><input value={f.credor} onChange={muda("credor")} style={campo} /></Campo>
      <Campo rotulo="Do que é"><input value={f.descricao} onChange={muda("descricao")} style={campo} /></Campo>
      {f.tipo === "processo" && <Campo rotulo="Número do processo"><input value={f.numero_processo} onChange={muda("numero_processo")} style={campo} /></Campo>}
      <div style={dupla}>
        <Campo rotulo="Data do acordo"><input type="date" value={f.data_acordo} onChange={muda("data_acordo")} style={campo} /></Campo>
        <Campo rotulo="Dívida original (R$)"><input inputMode="decimal" value={f.valor_original} onChange={muda("valor_original")} style={campo} /></Campo>
      </div>

      <div style={{ borderTop: "1px solid #F0EBDD", paddingTop: 10, fontWeight: 700, fontSize: 13 }}>Parcelas</div>
      <div style={dupla}>
        <Campo rotulo="Entrada (se tiver)"><input inputMode="decimal" value={g.entrada} onChange={mudaG("entrada")} style={campo} /></Campo>
        <Campo rotulo="Data da entrada"><input type="date" value={g.dataEntrada} onChange={mudaG("dataEntrada")} style={campo} /></Campo>
        <Campo rotulo="Quantas parcelas"><input inputMode="numeric" value={g.qtd} onChange={mudaG("qtd")} style={campo} /></Campo>
        <Campo rotulo="Valor de cada (R$)"><input inputMode="decimal" value={g.valor} onChange={mudaG("valor")} style={campo} /></Campo>
      </div>
      <Campo rotulo="Vencimento da primeira"><input type="date" value={g.primeira} onChange={mudaG("primeira")} style={campo} /></Campo>
      <button onClick={montar} style={botao}>{parcelas.length ? "Montar de novo" : "Montar parcelas"}</button>

      {parcelas.length > 0 && (
        <div>
          <div style={{ ...fraco, marginBottom: 6 }}>Confira. Dá para mudar data e valor, e marcar as que já foram pagas.</div>
          {parcelas.map((p, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 0" }}>
              <span style={{ ...fraco, width: 22 }}>{i + 1}</span>
              <input type="date" aria-label={`Vencimento da parcela ${i + 1}`} value={p.vencimento} onChange={(e) => mudaParcela(i, "vencimento", e.target.value)} style={{ ...campo, flex: 1.3 }} />
              <input inputMode="decimal" aria-label={`Valor da parcela ${i + 1}`} value={p.valor} onChange={(e) => mudaParcela(i, "valor", e.target.value)} style={{ ...campo, flex: 1 }} />
              <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                <input type="checkbox" checked={p.paga} onChange={(e) => mudaParcela(i, "paga", e.target.checked)} /> paga
              </label>
            </div>
          ))}
          <div style={{ textAlign: "right", fontWeight: 700, fontSize: 13, marginTop: 6 }}>
            Total do acordo {brl(parcelas.reduce((s, p) => s + lerValor(p.valor), 0))}
          </div>
        </div>
      )}

      <Campo rotulo="Se atrasar (multa, juros, quebra do acordo)"><textarea rows={2} value={f.regra_atraso} onChange={muda("regra_atraso")} style={campo} /></Campo>
      <Campo rotulo="Como entra no DRE">
        <select value={f.plano_conta} onChange={muda("plano_conta")} style={campo}>
          <option value="0.3">Conta antiga — não entra no DRE</option>
          {planos.filter((p) => p.codigo !== "0.3").map((p) => <option key={p.codigo} value={p.codigo}>{p.codigo} {p.nome}</option>)}
        </select>
      </Campo>
      <Campo rotulo="Forma de pagamento">
        <select value={f.forma_pagamento} onChange={muda("forma_pagamento")} style={campo}>
          <option value="">Não informada</option>
          {formas.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo}</option>)}
        </select>
      </Campo>
      <Campo rotulo="Observação"><textarea rows={2} value={f.observacao} onChange={muda("observacao")} style={campo} /></Campo>
      <label style={botao}>
        <Paperclip size={15} /> {arquivos.length ? `${arquivos.length} arquivo${arquivos.length > 1 ? "s" : ""} escolhido${arquivos.length > 1 ? "s" : ""}` : "Escolher contrato (PDF ou foto)"}
        <input type="file" multiple accept="application/pdf,image/*" style={escondido} onChange={(e) => setArquivos([...e.target.files])} />
      </label>

      {erro && <div role="alert" style={{ color: "#A32D2D", fontSize: 13 }}>{erro}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={salvar} disabled={salvando} style={{ ...botao, ...botaoEscuro, flex: 1 }}>{salvando ? "Salvando…" : "Salvar acordo"}</button>
        <button onClick={aoCancelar} disabled={salvando} style={botao}>Cancelar</button>
      </div>
    </div>
  );
}

function Campo({ rotulo, children }) {
  return <label style={{ display: "grid", gap: 4, fontSize: 12, color: "#5F5E5A", minWidth: 0 }}>{rotulo}{children}</label>;
}
function Numero({ rotulo, valor, cor = "#22231F" }) {
  return (
    <div style={{ background: "#F6F1E7", borderRadius: 10, padding: 12 }}>
      <div style={fraco}>{rotulo}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: cor }}>{brl(valor)}</div>
    </div>
  );
}

const cartao = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, color: "#22231F" };
const cabecalho = { width: "100%", display: "flex", alignItems: "flex-start", gap: 8, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", color: "inherit", fontFamily: "inherit" };
const fraco = { fontSize: 12, color: "#6F6C5E" };
const selo = { fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 999, whiteSpace: "nowrap" };
const botao = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "9px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const botaoEscuro = { background: "#22231F", color: "#F3EFE3", border: "1px solid #22231F" };
// 16px evita o zoom automático do iPhone ao tocar no campo
const campo = { width: "100%", minWidth: 0, boxSizing: "border-box", padding: "8px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 16, fontFamily: "inherit", background: "#FFFFFF", color: "#22231F" };
const dupla = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 };
const escondido = { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" };
const aviso = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "10px 12px", fontSize: 13, marginBottom: 14 };

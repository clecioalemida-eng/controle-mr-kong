// ===== Aplicativos.jsx =====
// Financeiro → Aplicativos: quanto Keeta, iFood e 99Food tiram de cada
// venda. Os números vêm do resumo de fatura de cada portal, copiado aqui
// uma vez por semana (tabela faturas_aplicativos, migração 247).
//
// A fatura dá o PERCENTUAL: comissão ÷ vendas vai para o DRE em 2.3, e
// (promoções + outros) ÷ vendas vai para 2.4, aplicados sobre as vendas
// do CardápioWeb (função aplicativos_mes). Dia sem fatura usa o
// percentual da fatura mais próxima e aparece como estimativa.
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { AlertTriangle, Check, Loader2, Plus, Trash2, X } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function brlCurto(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); }
function pct(v) { return `${(Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`; }
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function fmtDia(d) { if (!d) return "—"; const [, m, dd] = String(d).split("-"); return `${dd}/${m}`; }
function mesAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function nomeMes(m) { const [a, mm] = m.split("-"); return `${MESES[Number(mm) - 1]} de ${a}`; }

// Aceita "2.154,10", "2154,10", "2154.10" e "-64,98".
function lerValor(txt) {
  let s = String(txt ?? "").trim().replace(/\s|R\$/g, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
function mostrarValor(n) {
  if (n === null || n === undefined || n === "") return "";
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Cada portal chama as linhas de um jeito. O formulário usa o nome do
// portal, para copiar sem precisar pensar onde vai cada número.
const APPS = {
  keeta: {
    nome: "Keeta",
    vendas: "Vendas de itens",
    comissao: "Comissão",
    promocoes: "Despesa",
    outros: "Outras despesas (menos “Outros ganhos”)",
    outrosDica: "Ex.: 507,22 de outras despesas − 64,98 de outros ganhos = 442,24.",
    offline: null,
    repasse: "Ganhos líquidos",
  },
  food99: {
    nome: "99Food",
    vendas: "Ganhos totais",
    comissao: "Taxas da 99Food",
    promocoes: "Despesas da loja com ofertas",
    outros: "Cancelamento e reembolso + Outros",
    outrosDica: null,
    offline: "Valor recebido pela loja offline",
    repasse: "Valor da cobrança",
  },
  ifood: {
    nome: "iFood",
    vendas: "Valor das vendas",
    comissao: "Taxas e comissões",
    promocoes: "Serviços e promoções",
    outros: "Ajustes",
    outrosDica: null,
    offline: null,
    repasse: "Total faturamento",
  },
};
const ORDEM = ["keeta", "food99", "ifood"];

const COR_COMISSAO = "#A32D2D";
const COR_PROMO = "#E39B3A";
const COR_OUTROS = "#8A8778";

const VAZIO = { id: null, aplicativo: "keeta", inicio: "", fim: "", vendas: "", comissao: "", promocoes: "", outros: "", recebido_offline: "", repasse: "", observacao: "" };

export default function Aplicativos() {
  const [mes, setMes] = useState(mesAtual());
  const [resumo, setResumo] = useState([]);
  const [faturas, setFaturas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState("todas");
  const [form, setForm] = useState(null); // null = fechado
  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    const [r1, r2] = await Promise.all([
      supabase.rpc("aplicativos_mes", { p_mes: mes }),
      supabase.from("faturas_aplicativos").select("*").order("inicio", { ascending: false }).limit(200),
    ]);
    setCarregando(false);
    const e = r1.error || r2.error;
    if (e) {
      setErro(/does not exist|schema cache|Could not find/i.test(e.message || "")
        ? "Falta rodar a migração 247 no banco."
        : e.message);
      return;
    }
    setResumo(r1.data || []);
    setFaturas(r2.data || []);
  }, [mes]);

  useEffect(() => { carregar(); }, [carregar]);

  // ---- números do topo ------------------------------------------------
  const total = useMemo(() => {
    const vendido = resumo.reduce((s, a) => s + Number(a.vendas_cw || 0), 0);
    const custo = resumo.reduce((s, a) => s + Number(a.ded_comissao || 0) + Number(a.ded_promocoes || 0), 0);
    const receita = Number(resumo[0]?.receita_total || 0);
    return {
      vendido, custo,
      media: vendido > 0 ? (custo / vendido) * 100 : 0,
      peso: receita > 0 ? (vendido / receita) * 100 : 0,
      pesoCusto: receita > 0 ? (custo / receita) * 100 : 0,
    };
  }, [resumo]);

  const faturasVisiveis = faturas.filter((f) => filtro === "todas" || f.aplicativo === filtro);

  // ---- formulário ------------------------------------------------------
  const abrirNova = () => {
    setErroForm("");
    setForm({ ...VAZIO, aplicativo: filtro !== "todas" ? filtro : "keeta" });
  };
  const abrirEdicao = (f) => {
    setErroForm("");
    setForm({
      id: f.id, aplicativo: f.aplicativo, inicio: f.inicio, fim: f.fim,
      vendas: mostrarValor(f.vendas), comissao: mostrarValor(f.comissao),
      promocoes: mostrarValor(f.promocoes), outros: mostrarValor(f.outros),
      recebido_offline: mostrarValor(f.recebido_offline),
      repasse: f.repasse === null ? "" : mostrarValor(f.repasse),
      observacao: f.observacao || "",
    });
  };
  const mudar = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const conta = useMemo(() => {
    if (!form) return null;
    const v = {
      vendas: lerValor(form.vendas), comissao: lerValor(form.comissao),
      promocoes: lerValor(form.promocoes), outros: lerValor(form.outros),
      offline: APPS[form.aplicativo].offline ? lerValor(form.recebido_offline) : 0,
      repasse: form.repasse.trim() === "" ? null : lerValor(form.repasse),
    };
    const invalido = Object.entries(v).some(([, x]) => x !== null && Number.isNaN(x));
    const calculado = round2(v.vendas - v.comissao - v.promocoes - v.outros - v.offline);
    const custo = round2(v.comissao + v.promocoes + v.outros);
    const percentual = v.vendas > 0 ? (custo / v.vendas) * 100 : 0;
    const diferenca = v.repasse === null ? null : round2(calculado - v.repasse);
    return { v, invalido, calculado, custo, percentual, diferenca };
  }, [form]);

  const salvar = async () => {
    setErroForm("");
    if (!form.inicio || !form.fim) { setErroForm("Informe o período da fatura."); return; }
    if (form.fim < form.inicio) { setErroForm("O fim do período está antes do início."); return; }
    if (conta.invalido) { setErroForm("Algum valor não é um número. Use o formato 2.154,10."); return; }
    if (!(conta.v.vendas > 0)) { setErroForm("Informe as vendas do período."); return; }
    if (conta.diferenca !== null && Math.abs(conta.diferenca) > 0.05) {
      const ok = window.confirm(
        `A conta não bate com o portal: dá ${brl(conta.calculado)} e o portal diz ${brl(conta.v.repasse)} ` +
        `(diferença de ${brl(conta.diferenca)}).\n\nSalvar mesmo assim?`
      );
      if (!ok) return;
    }
    setSalvando(true);
    const linha = {
      aplicativo: form.aplicativo, inicio: form.inicio, fim: form.fim,
      vendas: round2(conta.v.vendas), comissao: round2(conta.v.comissao),
      promocoes: round2(conta.v.promocoes), outros: round2(conta.v.outros),
      recebido_offline: round2(conta.v.offline),
      repasse: conta.v.repasse === null ? null : round2(conta.v.repasse),
      observacao: form.observacao.trim() || null,
    };
    const { error } = form.id
      ? await supabase.from("faturas_aplicativos").update(linha).eq("id", form.id)
      : await supabase.from("faturas_aplicativos").insert(linha);
    setSalvando(false);
    if (error) { setErroForm(error.message); return; }
    setForm(null);
    carregar();
  };

  const apagar = async () => {
    if (!window.confirm("Apagar esta fatura? O DRE volta a estimar esses dias.")) return;
    setSalvando(true);
    const { error } = await supabase.from("faturas_aplicativos").delete().eq("id", form.id);
    setSalvando(false);
    if (error) { setErroForm(error.message); return; }
    setForm(null);
    carregar();
  };

  // ---- tela ------------------------------------------------------------
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} style={inputStyle} />
        <button onClick={abrirNova} style={btnPrimario}><Plus size={14} /> Lançar fatura</button>
      </div>

      {erro && (
        <div style={avisoStyle}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>
      )}

      {carregando ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#8A8778", fontSize: 13 }}>
          <Loader2 size={16} /> Carregando {nomeMes(mes)}…
        </div>
      ) : !erro && (
        <>
          {/* Topo: o mês inteiro */}
          <div style={{ ...cardStyle, marginBottom: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
              <Numero rotulo="Vendido nos aplicativos" valor={brlCurto(total.vendido)} />
              <Numero rotulo="Ficou com os aplicativos" valor={brlCurto(total.custo)} cor={COR_COMISSAO} />
              <Numero rotulo="Média que eles tiram" valor={pct(total.media)} />
              <Numero rotulo="Peso no faturamento" valor={`${pct(total.peso)} das vendas`}
                dica={`custam ${pct(total.pesoCusto)} de tudo que a casa vendeu`} />
            </div>
          </div>

          {/* Um cartão por aplicativo */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10, marginBottom: 22 }}>
            {ORDEM.map((k) => {
              const a = resumo.find((x) => x.aplicativo === k);
              return <CartaoApp key={k} chave={k} a={a} />;
            })}
          </div>

          {/* Faturas */}
          <div style={sectionLabel}>Faturas lançadas</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
            {["todas", ...ORDEM].map((k) => (
              <button key={k} onClick={() => setFiltro(k)} style={{ ...chip, ...(filtro === k ? chipAtivo : {}) }}>
                {k === "todas" ? "Todas" : APPS[k].nome}
              </button>
            ))}
          </div>
          <div style={{ ...cardStyle, padding: 0, overflowX: "auto" }}>
            {faturasVisiveis.length === 0 ? (
              <div style={{ padding: 14, fontSize: 12.5, color: "#8A8778" }}>
                Nenhuma fatura lançada ainda. Toque em “Lançar fatura” e copie o resumo do portal.
              </div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 620 }}>
                <thead>
                  <tr>
                    {["Aplicativo", "Período", "Vendas", "Comissão", "Promoções", "Outros", "Recebe", "%"].map((t, i) => (
                      <th key={t} style={{ ...th, textAlign: i >= 2 ? "right" : "left" }}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {faturasVisiveis.map((f) => {
                    const custo = Number(f.comissao) + Number(f.promocoes) + Number(f.outros);
                    const recebe = f.repasse !== null ? f.repasse
                      : Number(f.vendas) - custo - Number(f.recebido_offline);
                    return (
                      <tr key={f.id} onClick={() => abrirEdicao(f)} style={{ cursor: "pointer" }}>
                        <td style={td}><b>{APPS[f.aplicativo]?.nome || f.aplicativo}</b></td>
                        <td style={td}>{fmtDia(f.inicio)} a {fmtDia(f.fim)}/{String(f.fim).slice(2, 4)}</td>
                        <td style={tdN}>{brl(f.vendas)}</td>
                        <td style={tdN}>{brl(f.comissao)}</td>
                        <td style={tdN}>{brl(f.promocoes)}</td>
                        <td style={tdN}>{brl(f.outros)}</td>
                        <td style={tdN}>{brl(recebe)}</td>
                        <td style={{ ...tdN, fontWeight: 700 }}>{pct(Number(f.vendas) > 0 ? (custo / Number(f.vendas)) * 100 : 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <div style={{ fontSize: 11, color: "#8A8778", marginTop: 8, lineHeight: 1.5 }}>
            Toque numa fatura para corrigir ou apagar. No DRE, a comissão entra em <b>2.3 Comissões de marketplace</b> e
            promoções, cancelamentos e ajustes em <b>2.4 Cancelamentos e descontos</b>, pelo percentual da fatura aplicado
            às vendas do CardápioWeb.
          </div>
        </>
      )}

      {form && conta && (
        <div style={fundoModal} onClick={() => !salvando && setForm(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>{form.id ? "Corrigir fatura" : "Lançar fatura"}</div>
              <button onClick={() => setForm(null)} style={btnIcone} aria-label="Fechar"><X size={18} /></button>
            </div>

            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              {ORDEM.map((k) => (
                <button key={k} onClick={() => setForm((f) => ({ ...f, aplicativo: k }))}
                  style={{ ...chip, ...(form.aplicativo === k ? chipAtivo : {}) }}>{APPS[k].nome}</button>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px 14px" }}>
              <Campo rotulo="Período de"><input type="date" value={form.inicio} onChange={mudar("inicio")} style={campoInput} /></Campo>
              <Campo rotulo="até"><input type="date" value={form.fim} onChange={mudar("fim")} style={campoInput} /></Campo>
              <Campo rotulo={`${APPS[form.aplicativo].vendas} (vendas)`}>
                <input inputMode="decimal" placeholder="0,00" value={form.vendas} onChange={mudar("vendas")} style={campoInput} />
              </Campo>
              <Campo rotulo={<>{APPS[form.aplicativo].comissao} → <b>comissão</b></>}>
                <input inputMode="decimal" placeholder="0,00" value={form.comissao} onChange={mudar("comissao")} style={campoInput} />
              </Campo>
              <Campo rotulo={<>{APPS[form.aplicativo].promocoes} → <b>promoção</b></>}>
                <input inputMode="decimal" placeholder="0,00" value={form.promocoes} onChange={mudar("promocoes")} style={campoInput} />
              </Campo>
              <Campo rotulo={<>{APPS[form.aplicativo].outros} → <b>outros</b></>} dica={APPS[form.aplicativo].outrosDica}>
                <input inputMode="decimal" placeholder="0,00" value={form.outros} onChange={mudar("outros")} style={campoInput} />
              </Campo>
              {APPS[form.aplicativo].offline && (
                <Campo rotulo={APPS[form.aplicativo].offline} dica="Não é custo: é dinheiro que já entrou no caixa. Só serve para conferir.">
                  <input inputMode="decimal" placeholder="0,00" value={form.recebido_offline} onChange={mudar("recebido_offline")} style={campoInput} />
                </Campo>
              )}
              <Campo rotulo={`${APPS[form.aplicativo].repasse} (o que o portal diz que paga)`}>
                <input inputMode="decimal" placeholder="0,00" value={form.repasse} onChange={mudar("repasse")} style={campoInput} />
              </Campo>
            </div>
            <Campo rotulo="Observação (opcional)">
              <input value={form.observacao} onChange={mudar("observacao")} style={{ ...campoInput, marginTop: 0 }} />
            </Campo>

            {!conta.invalido && conta.v.vendas > 0 && (
              <div style={conta.diferenca !== null && Math.abs(conta.diferenca) > 0.05 ? confereRuim : confereOk}>
                {conta.diferenca === null ? (
                  <>Recebe pela conta: <b>{brl(conta.calculado)}</b>. Preencha o valor do portal para conferir.</>
                ) : Math.abs(conta.diferenca) <= 0.05 ? (
                  <><Check size={13} style={{ verticalAlign: -2 }} /> Confere: dá <b>{brl(conta.calculado)}</b>, igual ao portal.</>
                ) : (
                  <><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> Não bate: a conta dá <b>{brl(conta.calculado)}</b> e o
                    portal diz <b>{brl(conta.v.repasse)}</b> (diferença de {brl(conta.diferenca)}). Confira os números.</>
                )}
                {" · "}Custo do período: <b>{pct(conta.percentual)}</b>
              </div>
            )}

            {erroForm && <div style={{ ...avisoStyle, marginTop: 10, marginBottom: 0 }}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erroForm}</div></div>}

            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <button onClick={salvar} disabled={salvando} style={btnPrimario}>
                {salvando ? <Loader2 size={14} /> : <Check size={14} />} Salvar fatura
              </button>
              <button onClick={() => setForm(null)} disabled={salvando} style={btnSecundario}>Cancelar</button>
              {form.id && (
                <button onClick={apagar} disabled={salvando} style={{ ...btnSecundario, color: COR_COMISSAO, marginLeft: "auto" }}>
                  <Trash2 size={14} style={{ verticalAlign: -2 }} /> Apagar
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Numero({ rotulo, valor, cor, dica }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "#8A8778" }}>{rotulo}</div>
      <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2, color: cor || "#22231F" }}>{valor}</div>
      {dica && <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 2 }}>{dica}</div>}
    </div>
  );
}

function Campo({ rotulo, dica, children }) {
  return (
    <label style={{ display: "block", marginTop: 4 }}>
      <div style={{ fontSize: 11, color: "#5F5E5A", marginBottom: 3 }}>{rotulo}</div>
      {children}
      {dica && <div style={{ fontSize: 10.5, color: "#8A8778", marginTop: 2 }}>{dica}</div>}
    </label>
  );
}

// Cartão de um aplicativo no mês. Com fatura, mostra a divisão real do
// portal. Sem fatura no mês, mostra o que o DRE está estimando.
function CartaoApp({ chave, a }) {
  const nome = APPS[chave].nome;
  if (!a || (Number(a.vendas_cw) === 0 && Number(a.fat_vendas) === 0)) {
    return (
      <div style={cardStyle}>
        <div style={appNome}>{nome}</div>
        <div style={{ fontSize: 12, color: "#8A8778", marginTop: 8 }}>Sem vendas neste mês.</div>
      </div>
    );
  }
  const temFatura = Number(a.fat_vendas) > 0;
  let c, p, o;
  if (temFatura) {
    const v = Number(a.fat_vendas);
    c = (Number(a.fat_comissao) / v) * 100;
    p = (Number(a.fat_promocoes) / v) * 100;
    o = (Number(a.fat_outros) / v) * 100;
  } else {
    const v = Number(a.vendas_cw) || 1;
    c = (Number(a.ded_comissao) / v) * 100;
    p = (Number(a.ded_promocoes) / v) * 100;
    o = 0;
  }
  const totalPct = c + p + o;
  const parcial = temFatura && a.dias_cobertos < a.dias_mes && Number(a.vendas_estimadas) > 0;

  let alerta = null;
  if (!temFatura) {
    alerta = a.base_estimativa === "fatura" ? "Sem fatura neste mês: estimado pela fatura mais próxima"
      : a.base_estimativa === "configuracao" ? "Sem fatura: estimado pelo % da Configuração do DRE"
      : "Sem fatura: o DRE não desconta nada";
  } else if (p > c) {
    alerta = "Promoção custa mais que a comissão";
  }

  return (
    <div style={cardStyle}>
      <div style={appNome}>{nome}</div>
      <div style={{ fontSize: 28, fontWeight: 800, marginTop: 4 }}>
        {pct(totalPct)} <span style={{ fontSize: 12, fontWeight: 600, color: "#8A8778" }}>{temFatura ? "do que vendeu" : "estimado"}</span>
      </div>
      <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", margin: "10px 0 8px", background: "#F1ECE0" }}>
        <div style={{ width: `${Math.max(c, 0)}%`, background: COR_COMISSAO }} />
        <div style={{ width: `${Math.max(p, 0)}%`, background: COR_PROMO }} />
        <div style={{ width: `${Math.max(o, 0)}%`, background: COR_OUTROS }} />
      </div>
      <Linha cor={COR_COMISSAO} rotulo="Comissão" valor={pct(c)} />
      <Linha cor={COR_PROMO} rotulo="Promoções" valor={pct(p)} />
      {temFatura && <Linha cor={COR_OUTROS} rotulo="Outros" valor={pct(o)} />}
      <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #F1ECE0", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
        <span>De R$ 100, chega</span>
        <b style={{ color: "#2F7A3B" }}>{brlCurto(100 - totalPct)}</b>
      </div>
      <div style={{ fontSize: 11, color: "#5F5E5A", marginTop: 6 }}>
        No DRE: {brl(Number(a.ded_comissao) + Number(a.ded_promocoes))} sobre {brl(a.vendas_cw)} vendidos
      </div>
      {parcial && (
        <div style={{ fontSize: 11, color: "#9A5B12", marginTop: 4 }}>
          {a.dias_cobertos} de {a.dias_mes} dias com fatura; {brl(a.vendas_estimadas)} estimado
        </div>
      )}
      {alerta && <div style={{ fontSize: 11, color: COR_COMISSAO, marginTop: 4 }}>{alerta}</div>}
    </div>
  );
}

function Linha({ cor, rotulo, valor }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, margin: "3px 0" }}>
      <span style={{ color: "#5F5E5A" }}>
        <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: cor, marginRight: 5 }} />
        {rotulo}
      </span>
      <span>{valor}</span>
    </div>
  );
}

const cardStyle = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const sectionLabel = { fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", marginBottom: 8 };
const appNome = { fontSize: 12, fontWeight: 700, letterSpacing: 0.3, textTransform: "uppercase", color: "#5F5E5A" };
const inputStyle = { border: "1px solid #E8E2D2", borderRadius: 10, padding: "8px 12px", fontSize: 13, background: "#FFFFFF", fontFamily: "inherit", color: "#22231F" };
const campoInput = { width: "100%", boxSizing: "border-box", border: "1px solid #E8E2D2", borderRadius: 8, padding: "8px 10px", fontSize: 13, background: "#FFFFFF", fontFamily: "inherit", color: "#22231F" };
const btnPrimario = { display: "inline-flex", alignItems: "center", gap: 6, background: "#22231F", color: "#FFFFFF", border: "none", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const btnSecundario = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const btnIcone = { border: "none", background: "none", color: "#8A8778", cursor: "pointer", padding: 2, display: "flex" };
const chip = { fontSize: 12, padding: "6px 12px", borderRadius: 999, background: "#FFFFFF", border: "1px solid #E8E2D2", color: "#22231F", cursor: "pointer" };
const chipAtivo = { background: "#22231F", color: "#FFFFFF", borderColor: "#22231F" };
const th = { color: "#8A8778", fontWeight: 600, padding: "8px 10px", borderBottom: "1px solid #E8E2D2", whiteSpace: "nowrap" };
const td = { padding: "8px 10px", borderBottom: "1px solid #F1ECE0", whiteSpace: "nowrap" };
const tdN = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const avisoStyle = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 14 };
const confereOk = { background: "#2F7A3B12", border: "1px solid #2F7A3B44", borderRadius: 10, padding: "10px 12px", fontSize: 12, marginTop: 12, color: "#22231F" };
const confereRuim = { background: "#F0999522", border: "1px solid #F09995", borderRadius: 10, padding: "10px 12px", fontSize: 12, marginTop: 12, color: "#7A2020" };
const fundoModal = { position: "fixed", inset: 0, background: "rgba(34,35,31,0.45)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 14px", overflowY: "auto", zIndex: 50 };
const modal = { background: "#FFFFFF", borderRadius: 14, padding: 18, width: "100%", maxWidth: 560, boxShadow: "0 10px 40px rgba(0,0,0,0.2)" };

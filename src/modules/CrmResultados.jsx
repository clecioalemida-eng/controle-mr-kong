import React, { useState, useEffect, useCallback } from "react";
import { Loader2, AlertTriangle, ChevronDown, ChevronRight, MessageCircle, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// ---------------------------------------------------------------------------
// CRM › Resultados (migração 298)
//
// Cada mensagem paga que saiu (campanhas e parabéns automáticos), quanto
// custou e o que voltou em pedidos. Só leitura.
//
// A conta é feita no banco:
//   crm_resultados          totais do período e uma linha por mensagem
//   crm_resultado_clientes  uma mensagem aberta, cliente por cliente
// ---------------------------------------------------------------------------

const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => (Number(v) || 0).toLocaleString("pt-BR");
const FUSO = "America/Sao_Paulo";
const POR_VEZ = 50;

const LINHAS = { oficial: "número oficial", coexistencia: "número do balcão" };
const SITUACAO = {
  enviado: { nome: "Enviada", fundo: "#ECEAE3", cor: "#4A574D" },
  entregue: { nome: "Entregue", fundo: "#E4ECF7", cor: "#244C7A" },
  lido: { nome: "Lida", fundo: "#E0EFE3", cor: "#1F5134" },
  falhou: { nome: "Não chegou", fundo: "#FBE3DC", cor: "#8A2E1F" },
};

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: FUSO });
function menosDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
function mesDe(dia, voltar = 0) {
  const [ano, mes] = dia.split("-").map(Number);
  const de = new Date(Date.UTC(ano, mes - 1 - voltar, 1, 12));
  const ate = new Date(Date.UTC(ano, mes - voltar, 0, 12));
  const nome = de.toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  return { de: de.toISOString().slice(0, 10), ate: ate.toISOString().slice(0, 10), nome: nome[0].toUpperCase() + nome.slice(1) };
}

const dataCurta = (ts) => new Date(ts).toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" });
const hora = (ts) => new Date(ts).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

function nomeBonito(nome) {
  return String(nome || "Sem nome").trim().toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && ["da", "de", "do", "das", "dos", "e"].includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

// A Meta manda um número. Aqui vira português.
function motivoDaMeta(erro) {
  const e = String(erro || "");
  if (/131026/.test(e)) return "O número não recebe: sem WhatsApp ou não aceita mensagem de empresa.";
  if (/131042/.test(e)) return "Falta a forma de pagamento na conta do WhatsApp.";
  if (/131049|130472/.test(e)) return "A Meta segurou, para não encher o cliente de promoção.";
  return e || "A Meta não disse o motivo.";
}

function quandoSaiu(m) {
  const a = dataCurta(m.primeira);
  const b = dataCurta(m.ultima);
  return a === b ? a : `${a} a ${b}`;
}

function quandoPediu(p) {
  const a = dataCurta(p.enviado_em);
  const b = dataCurta(p.primeiro_pedido);
  return a === b ? `pediu às ${hora(p.primeiro_pedido)}` : `pediu em ${b}, às ${hora(p.primeiro_pedido)}`;
}

export default function CrmResultados({ onAbrirConversa }) {
  const hoje = hojeSP();
  const esteMes = mesDe(hoje);
  const mesPassado = mesDe(hoje, 1);
  const PERIODOS = [
    { chave: "mes", nome: esteMes.nome, de: esteMes.de, ate: esteMes.ate },
    { chave: "passado", nome: mesPassado.nome, de: mesPassado.de, ate: mesPassado.ate },
    { chave: "7", nome: "Últimos 7 dias", de: menosDias(hoje, 6), ate: hoje },
  ];

  const [periodo, setPeriodo] = useState("mes");
  const [de, setDe] = useState(esteMes.de);
  const [ate, setAte] = useState(esteMes.ate);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [aberta, setAberta] = useState("");
  const [vez, setVez] = useState(0);

  useEffect(() => {
    let vivo = true;
    if (!de || !ate || de > ate) {
      setCarregando(false);
      setDados(null);
      setErro("Escolha as duas datas, com a primeira antes da segunda.");
      return undefined;
    }
    setCarregando(true);
    setErro("");
    supabase.rpc("crm_resultados", { p_de: de, p_ate: ate }).then(({ data, error }) => {
      if (!vivo) return;
      setCarregando(false);
      if (error) {
        setDados(null);
        setErro(/does not exist|schema cache|Could not find/i.test(error.message)
          ? "Os resultados ainda não foram instalados no banco: falta rodar a migração 298."
          : error.message);
        return;
      }
      setDados(data);
    });
    return () => { vivo = false; };
  }, [de, ate, vez]);

  const escolher = (p) => { setPeriodo(p.chave); setDe(p.de); setAte(p.ate); setAberta(""); };

  const t = dados?.total || {};
  const mensagens = dados?.mensagens || [];

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <style>{CSS}</style>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {PERIODOS.map((p) => (
          <button key={p.chave} onClick={() => escolher(p)} style={{ ...chip, ...(periodo === p.chave ? chipOn : {}) }}>{p.nome}</button>
        ))}
        <button onClick={() => { setPeriodo("datas"); setAberta(""); }} style={{ ...chip, ...(periodo === "datas" ? chipOn : {}) }}>Escolher datas</button>
        <button onClick={() => { setAberta(""); setVez((v) => v + 1); }} style={{ ...chip, display: "flex", alignItems: "center", gap: 5, marginLeft: "auto" }}>
          <RefreshCw size={13} /> Atualizar
        </button>
      </div>

      {periodo === "datas" && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={campo}>De<input type="date" value={de} onChange={(e) => { setDe(e.target.value); setAberta(""); }} style={input} /></label>
          <label style={campo}>Até<input type="date" value={ate} onChange={(e) => { setAte(e.target.value); setAberta(""); }} style={input} /></label>
        </div>
      )}

      {erro && <div style={aviso}><AlertTriangle size={16} style={{ flexShrink: 0 }} /><div>{erro}</div></div>}
      {carregando && <div style={esperando}><Loader2 size={16} /> Somando as mensagens…</div>}

      {!carregando && dados && (
        <>
          <div className="res-totais">
            <Total valor={brl(t.custo)} texto="gasto na Meta (estimado)" detalhe={`${num(t.enviadas)} ${Number(t.enviadas) === 1 ? "mensagem" : "mensagens"}`} />
            <Total valor={brl(t.valor)} verde texto="em pedidos de quem recebeu, até 7 dias depois" />
            <Total valor={num(t.pediram)} texto={Number(t.pediram) === 1 ? "cliente pediu depois de receber" : "clientes pediram depois de receber"} />
            <Total valor={num(t.parados)} verde
              texto={Number(t.parados) === 1 ? "estava sem pedir há 30 dias e pediu" : "estavam sem pedir há 30 dias e pediram"}
              detalhe={brl(t.parados_valor)} />
          </div>

          <div style={card}>
            <div style={{ fontWeight: 800, fontSize: 15 }}>Cada mensagem</div>
            <div style={miudo}>Toque numa linha para ver cliente por cliente e abrir a conversa com a mensagem enviada.</div>
            {mensagens.length === 0 ? (
              <div style={{ ...miudo, padding: "18px 0 6px" }}>Nenhuma mensagem paga saiu nesse período.</div>
            ) : (
              <>
                <div className="res-linha res-cabeca">
                  <div /><div>Enviadas</div><div>Custo</div><div>Pediram</div><div>Em pedidos</div><div />
                </div>
                {mensagens.map((m) => (
                  <div key={m.chave} style={{ borderTop: "1px solid #EFEADC" }}>
                    <button className="res-linha res-botao" aria-expanded={aberta === m.chave}
                      onClick={() => setAberta(aberta === m.chave ? "" : m.chave)}>
                      <div>
                        <b style={{ display: "block", fontSize: 15 }}>{m.nome}</b>
                        <span style={{ ...pill, ...(m.tipo === "automatica" ? { background: "#E0EFE3", color: "#1F5134" } : { background: "#E4ECF7", color: "#244C7A" }) }}>
                          {m.tipo === "automatica" ? "Automática" : "Campanha"}
                        </span>{" "}
                        <span style={miudo}>{quandoSaiu(m)} · {LINHAS[m.linha] || m.linha}</span>
                      </div>
                      <div><i>Enviadas</i>{num(m.enviadas)}</div>
                      <div><i>Custo</i>{brl(m.custo)}</div>
                      <div><i>Pediram</i>{num(m.pediram)}</div>
                      <div><i>Em pedidos</i><span style={Number(m.valor) > 0 ? { color: "#1F5134", fontWeight: 700 } : undefined}>{brl(m.valor)}</span></div>
                      <div>{aberta === m.chave ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</div>
                    </button>
                    {aberta === m.chave && <Clientes m={m} de={de} ate={ate} onAbrirConversa={onAbrirConversa} />}
                  </div>
                ))}
              </>
            )}
          </div>

          <div style={{ ...aviso, display: "block" }}>
            <b>Como a conta é feita.</b> Custo: valor estimado de cada mensagem que a Meta enviou; o que falhou não entra.
            {" "}Retorno: tudo o que a pessoa pediu até 7 dias depois, contado só na última mensagem que ela recebeu.
            {" "}Pedir depois não prova que foi por causa da mensagem: por isso mostramos à parte quem estava parado e pediu.
            {" "}Os pedidos entram de madrugada{dados.pedidos_ate ? `; o último que temos é de ${dataCurta(dados.pedidos_ate)}, às ${hora(dados.pedidos_ate)}` : ""}.
          </div>
        </>
      )}
    </div>
  );
}

function Total({ valor, texto, detalhe, verde }) {
  return (
    <div style={card}>
      <div style={{ fontSize: 22, fontWeight: 800, whiteSpace: "nowrap", color: verde ? "#1F5134" : "#22231F" }}>{valor}</div>
      <div style={miudo}>{texto}</div>
      {detalhe && <div style={{ ...miudo, fontWeight: 700 }}>{detalhe}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Uma mensagem aberta
// ---------------------------------------------------------------------------
function Clientes({ m, de, ate, onAbrirConversa }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState(Number(m.pediram) > 0 ? "pediram" : "todos");
  const [mostrar, setMostrar] = useState(POR_VEZ);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("crm_resultado_clientes", { p_chave: m.chave, p_de: de, p_ate: ate });
    if (error) { setErro(error.message); return; }
    setErro("");
    setLista(data || []);
  }, [m.chave, de, ate]);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro) return <div style={{ ...aviso, marginBottom: 12 }}><AlertTriangle size={16} style={{ flexShrink: 0 }} /><div>{erro}</div></div>;
  if (!lista) return <div style={esperando}><Loader2 size={16} /> Abrindo a lista…</div>;

  const FILTROS = [
    { chave: "pediram", nome: "Quem pediu", vale: (p) => p.pedidos > 0 },
    { chave: "leram", nome: "Leram", vale: (p) => p.situacao === "lido" },
    { chave: "falharam", nome: "Falharam", vale: (p) => p.situacao === "falhou" },
    { chave: "todos", nome: "Todos", vale: () => true },
  ];
  const visiveis = lista.filter(FILTROS.find((f) => f.chave === filtro).vale);

  return (
    <div style={{ background: "#FCFAF5", border: "1px solid #EFE9DA", borderRadius: 10, padding: 12, marginBottom: 12 }}>
      <div className="res-funil">
        {[["enviadas", m.enviadas], ["entregues", m.entregues], ["lidas", m.lidas], ["responderam", m.responderam], ["falharam", m.falharam]].map(([nome, v]) => (
          <div key={nome}><b style={{ display: "block", fontSize: 17 }}>{num(v)}</b><span style={miudo}>{nome}</span></div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0 8px" }}>
        {FILTROS.map((f) => (
          <button key={f.chave} onClick={() => { setFiltro(f.chave); setMostrar(POR_VEZ); }}
            style={{ ...chip, ...(filtro === f.chave ? chipOn : {}) }}>{f.nome} ({num(lista.filter(f.vale).length)})</button>
        ))}
      </div>

      {visiveis.length === 0 && <div style={{ ...miudo, padding: "10px 0" }}>Ninguém aqui.</div>}
      {visiveis.slice(0, mostrar).map((p) => {
        const s = SITUACAO[p.situacao] || SITUACAO.enviado;
        return (
          <div key={p.cliente_id} className="res-pessoa">
            <div style={{ minWidth: 0 }}>
              <b style={{ overflowWrap: "anywhere" }}>{nomeBonito(p.nome)}</b>
              <div style={miudo}>{dataCurta(p.enviado_em)}, às {hora(p.enviado_em)}</div>
            </div>
            <div><span style={{ ...pill, background: s.fundo, color: s.cor }}>{s.nome}</span><div style={miudo}>{brl(p.custo)}</div></div>
            <div style={{ minWidth: 0 }}>
              {p.pedidos > 0 ? (
                <>
                  <b style={{ color: "#1F5134" }}>{brl(p.valor)}</b>
                  <div style={miudo}>
                    {p.pedidos > 1 ? `${p.pedidos} pedidos; no primeiro, ` : ""}{quandoPediu(p)}
                    {p.parado && (p.ja_comprou ? " · estava parado há 30 dias" : " · primeira compra")}
                  </div>
                </>
              ) : p.situacao === "falhou" ? (
                <div style={miudo}>{motivoDaMeta(p.erro)}</div>
              ) : (
                <div style={miudo}>{p.respondeu ? "Respondeu, ainda sem pedido" : "Ainda sem pedido"}</div>
              )}
            </div>
            <div>
              {p.conversa_id && (
                <button onClick={() => onAbrirConversa?.(p.conversa_id)} style={botao}><MessageCircle size={13} /> Ver conversa</button>
              )}
            </div>
          </div>
        );
      })}
      {visiveis.length > mostrar && (
        <button onClick={() => setMostrar((x) => x + POR_VEZ)} style={{ ...botao, marginTop: 10 }}>
          Mostrar mais ({num(visiveis.length - mostrar)})
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilos (mesma paleta do painel). O CSS cuida do que muda no celular.
// ---------------------------------------------------------------------------
const CSS = `
.res-totais{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.res-linha{display:grid;grid-template-columns:minmax(0,2.3fr) repeat(4,minmax(0,1fr)) 16px;gap:10px;align-items:center;width:100%;box-sizing:border-box}
.res-linha>div:not(:first-child){text-align:right}
.res-linha i{display:none}
.res-cabeca{padding:10px 0 6px;font-size:12px;font-weight:700;color:#5E5C52}
.res-botao{padding:12px 0;border:0;background:none;font:inherit;font-size:14px;color:#22231F;text-align:left;cursor:pointer}
.res-funil{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.res-funil>div{background:#fff;border:1px solid #EFE9DA;border-radius:8px;padding:8px 10px}
.res-pessoa{display:grid;grid-template-columns:minmax(0,1.3fr) 92px minmax(0,1.6fr) auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #EFEADC;font-size:14px}
@media(max-width:700px){
.res-totais{grid-template-columns:repeat(2,minmax(0,1fr))}
.res-cabeca{display:none}
.res-linha{grid-template-columns:repeat(4,minmax(0,1fr))}
.res-linha>div:first-child{grid-column:1/-1}
.res-linha>div:not(:first-child){text-align:left;font-size:13px}
.res-linha>div:last-child{display:none}
.res-linha i{display:block;font-style:normal;font-size:11.5px;color:#5E5C52}
.res-funil{grid-template-columns:repeat(3,minmax(0,1fr))}
.res-pessoa{grid-template-columns:minmax(0,1fr) auto}
}`;
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, color: "#22231F" };
const miudo = { fontSize: 12.5, color: "#5E5C52", lineHeight: 1.4 };
const pill = { display: "inline-block", fontSize: 11.5, fontWeight: 700, borderRadius: 999, padding: "1px 8px" };
const chip = {
  padding: "7px 12px", borderRadius: 999, borderWidth: 1, borderStyle: "solid", borderColor: "#E8E2D2",
  background: "#FFFFFF", color: "#22231F", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
};
const chipOn = { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const botao = {
  display: "inline-flex", alignItems: "center", gap: 5, background: "#FFFFFF", color: "#22231F", border: "1px solid #E8E2D2",
  borderRadius: 8, padding: "7px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
};
const campo = { display: "grid", gap: 4, fontSize: 12, fontWeight: 700, color: "#5E5C52" };
const input = { padding: "8px 10px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 14, fontFamily: "inherit", background: "#FFFFFF", color: "#22231F" };
const aviso = {
  display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#6B5A10",
  borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 1.5,
};
const esperando = { display: "flex", alignItems: "center", gap: 8, color: "#5E5C52", fontSize: 13, padding: 12 };

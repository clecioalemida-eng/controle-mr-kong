// ===== Uniformes.jsx =====
// Gente e Gestão › Uniformes — montar o pedido de camisetas, aventais e
// bonés, receber e guardar quem pegou o quê. Banco: migração 301.
//
// O tamanho da camiseta NÃO se escolhe aqui: ele é do cadastro da pessoa,
// em Pessoas. O campo de lá também mora neste arquivo (CampoCamiseta),
// para a lista de tamanhos existir num lugar só do código.
import React, { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, AlertTriangle, Copy, Check, Plus, Undo2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// Os mesmos valores estão travados no banco. Para acrescentar um tamanho,
// mude aqui e na regra pessoas_camiseta_tamanho_ok.
export const TAMANHOS = ["PP", "P", "M", "G", "GG", "XG"];
export const MODELOS = [{ chave: "normal", nome: "Normal" }, { chave: "baby_look", nome: "Baby look" }];
const PECAS = [
  { chave: "camisetas", rotulo: "Camiseta", um: "camiseta", varios: "camisetas" },
  { chave: "aventais", rotulo: "Avental", um: "avental", varios: "aventais" },
  { chave: "bones", rotulo: "Boné", um: "boné", varios: "bonés" },
];
const VAZIO = { camisetas: 0, aventais: 0, bones: 0 };
const FUNCOES = [
  ["garcom", "Garçom"], ["caixa", "Caixa"], ["bar", "Bar"], ["chapa", "Chapa"], ["espeteiro", "Espeteiro"],
  ["cozinha", "Cozinha"], ["limpeza", "Limpeza"], ["gerente", "Gerente"], ["interno", "Equipe interna"],
];
const nomeFuncao = (k) => (FUNCOES.find(([c]) => c === k) || [null, "Outros"])[1];

// ----- contas -----
const pecasDe = (q) => q.camisetas + q.aventais + q.bones;
export const somar = (lista) => lista.reduce((s, x) => ({ camisetas: s.camisetas + x.camisetas, aventais: s.aventais + x.aventais, bones: s.bones + x.bones }), VAZIO);
export const dizer = (q) => PECAS.filter((p) => q[p.chave] > 0).map((p) => `${q[p.chave]} ${q[p.chave] === 1 ? p.um : p.varios}`).join(", ") || "nada";
export const camisetaDe = (tamanho, modelo) => (tamanho ? `${tamanho}${modelo === "baby_look" ? " baby look" : ""}` : "");
const quantas = (itens, modelo, tam) => itens.filter((i) => i.modelo === modelo && i.tamanho === tam).reduce((s, i) => s + i.camisetas, 0);
export function textoFornecedor(itens) {
  const t = somar(itens);
  const linhas = MODELOS.map((m) => [m, TAMANHOS.map((x) => [quantas(itens, m.chave, x), x]).filter(([n]) => n).map(([n, x]) => `${n} ${x}`).join(", ")])
    .filter(([, l]) => l).map(([m, l]) => `Camiseta ${m.nome.toLowerCase()}: ${l}`);
  return ["Pedido de uniformes Mr. Kong", ...linhas, t.aventais ? `Avental: ${t.aventais}` : null, t.bones ? `Boné: ${t.bones}` : null].filter(Boolean).join("\n");
}
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const diaBR = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");
const horaBR = (ts) => new Date(ts).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const explicar = (e) => (/uniforme|camiseta_/.test(e.message) && /exist|schema cache|find/.test(e.message) ? "Falta rodar a migração 301 no Supabase."
  : /row-level security/.test(e.message) ? "Seu cargo só vê esta tela." : e.message);

// ---------------------------------------------------------------------------
// Campo do cadastro (usado em Pessoas)
// ---------------------------------------------------------------------------
export function CampoCamiseta({ tamanho, modelo, onMudar }) {
  return (
    <div>
      <style>{CSS}</style>
      <div style={{ fontSize: 11, color: "#8A8778", marginBottom: 4 }}>Camiseta do uniforme</div>
      <div className="unif-campo">
        <div className="unif-opcoes" role="group" aria-label="Tamanho da camiseta">
          {TAMANHOS.map((t) => (
            <button key={t} type="button" aria-pressed={tamanho === t} className={tamanho === t ? "on" : ""}
              onClick={() => onMudar({ camiseta_tamanho: tamanho === t ? "" : t })}>{t}</button>
          ))}
        </div>
        <div className="unif-opcoes" role="group" aria-label="Modelo da camiseta">
          {MODELOS.map((m) => (
            <button key={m.chave} type="button" aria-pressed={modelo === m.chave} className={modelo === m.chave ? "on" : ""}
              onClick={() => onMudar({ camiseta_modelo: m.chave })}>{m.nome}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba
// ---------------------------------------------------------------------------
export default function Uniformes({ editar }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [parte, setParte] = useState("montar");
  const [busca, setBusca] = useState("");
  const [ocupado, setOcupado] = useState(false);
  // As gravações das quantidades saem em fila: tocar "+" várias vezes
  // rápido não deixa uma resposta atrasada gravar o número velho.
  const fila = useRef(Promise.resolve());

  const carregar = useCallback(async () => {
    const [rp, rr, rped, rent] = await Promise.all([
      supabase.from("pessoas").select("id, nome, papel, tipo_contrato, ativo, camiseta_tamanho, camiseta_modelo"),
      supabase.from("uniformes_rascunho").select("*"),
      supabase.from("uniformes_pedidos").select("*, itens:uniformes_pedido_itens(*)").order("numero", { ascending: false }),
      supabase.from("uniformes_entregas").select("*").order("dia", { ascending: false }).order("criado_em", { ascending: false }),
    ]);
    const falha = [rp, rr, rped, rent].find((r) => r.error);
    if (falha) setErro(explicar(falha.error));
    setD({
      pessoas: [...(rp.data || [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })),
      rascunho: Object.fromEntries((rr.data || []).map((r) => [r.pessoa_id, r])),
      pedidos: rped.data || [],
      entregas: rent.data || [],
    });
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (!d) return <div style={{ fontSize: 13, color: "#6F6D60", display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={15} /> Carregando…</div>;

  const { pessoas, rascunho, pedidos, entregas } = d;
  const ativos = pessoas.filter((p) => p.ativo);
  const pessoaDe = Object.fromEntries(pessoas.map((p) => [p.id, p]));
  const qtdDe = (id) => rascunho[id] || VAZIO;
  const pegou = (id) => somar(entregas.filter((e) => e.pessoa_id === id));
  const entregaDoItem = Object.fromEntries(entregas.filter((e) => e.pedido_item_id).map((e) => [e.pedido_item_id, e]));
  const terminado = (p) => p.itens.length > 0 && p.itens.every((i) => entregaDoItem[i.id]);
  const noPedido = ativos.filter((p) => pecasDe(qtdDe(p.id)) > 0);
  const emAndamento = pedidos.filter((p) => !terminado(p)).length;
  const totalEntregue = pecasDe(somar(entregas));

  const mudarQtd = (p, peca, passo) => {
    const antes = qtdDe(p.id);
    const novo = { pessoa_id: p.id, camisetas: antes.camisetas, aventais: antes.aventais, bones: antes.bones };
    novo[peca] = Math.min(99, Math.max(0, novo[peca] + passo));
    setErro("");
    setD((x) => ({ ...x, rascunho: { ...x.rascunho, [p.id]: novo } }));
    fila.current = fila.current.then(async () => {
      const { error } = await supabase.from("uniformes_rascunho").upsert(novo, { onConflict: "pessoa_id" });
      if (error) { setErro(`Não gravei a quantidade de ${p.nome}: ${explicar(error)}`); await carregar(); }
    });
  };
  // Toda ação grande espera a fila, grava e recarrega do banco.
  const agir = async (acao, depois) => {
    setOcupado(true); setErro("");
    await fila.current;
    const { error } = await acao();
    await carregar();
    setOcupado(false);
    if (error) { setErro(explicar(error)); return false; }
    if (depois) depois();
    return true;
  };
  const irPara = (p) => { setParte(p); setBusca(""); };
  const fechar = () => agir(() => supabase.rpc("uniforme_fechar_pedido"), () => irPara("pedidos"));
  const reabrir = (p) => window.confirm(`Reabrir o pedido ${p.numero}? As quantidades voltam para "Montar pedido".`)
    && agir(() => supabase.rpc("uniforme_reabrir_pedido", { p_pedido: p.id }), () => irPara("montar"));
  const chegou = (p) => agir(() => supabase.from("uniformes_pedidos").update({ chegou_em: new Date().toISOString() }).eq("id", p.id));
  const entregar = (i) => agir(() => supabase.rpc("uniforme_entregar", { p_item: i.id }));
  const avulsa = (linha) => agir(() => supabase.from("uniformes_entregas").insert(linha));
  const apagarEntrega = (e) => window.confirm(`Apagar do histórico: ${pessoaDe[e.pessoa_id]?.nome}, ${dizer(e)}, em ${diaBR(e.dia)}?${e.pedido_item_id ? "\n\nO pedido volta a mostrar essa entrega como pendente." : ""}`)
    && agir(() => supabase.from("uniformes_entregas").delete().eq("id", e.id));

  const partes = [
    ["montar", "1. Montar pedido", noPedido.length ? `${noPedido.length} ${noPedido.length === 1 ? "pessoa" : "pessoas"} no pedido` : "escolha as quantidades"],
    ["pedidos", "2. Pedidos", emAndamento ? `${emAndamento} em andamento` : "nenhum em andamento"],
    ["historico", "3. Quem pegou o quê", `${totalEntregue} ${totalEntregue === 1 ? "peça entregue" : "peças entregues"}`],
  ];
  const comum = { editar, ocupado, busca, setBusca, pessoaDe };

  return (
    <div>
      <style>{CSS}</style>
      {erro && <div role="alert" style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>}
      <div className="unif-partes">
        {partes.map(([k, nome, resumo]) => (
          <button key={k} onClick={() => irPara(k)} aria-pressed={parte === k} className={parte === k ? "on" : ""}><b>{nome}</b><span>{resumo}</span></button>
        ))}
      </div>
      {parte === "montar" && <Montar {...comum} ativos={ativos} qtdDe={qtdDe} pegou={pegou} mudarQtd={mudarQtd} fechar={fechar} />}
      {parte === "pedidos" && <Pedidos {...comum} pedidos={pedidos} entregaDoItem={entregaDoItem} terminado={terminado} chegou={chegou} reabrir={reabrir} entregar={entregar} />}
      {parte === "historico" && <Historico {...comum} pessoas={pessoas} entregas={entregas} pegou={pegou} avulsa={avulsa} apagarEntrega={apagarEntrega} />}
      {!editar && <div style={{ ...pequeno, marginTop: 10 }}>Seu cargo só vê esta tela.</div>}
    </div>
  );
}

function Quantidade({ peca, valor, nome, onMudar, travado }) {
  return (
    <div className="unif-qtd">{peca.rotulo}
      <div>
        <button type="button" disabled={travado || valor === 0} onClick={() => onMudar(-1)} aria-label={`Menos ${peca.um}: ${nome}`}>−</button>
        <b style={valor ? undefined : { color: "#B9B5A6", fontWeight: 400 }}>{valor}</b>
        <button type="button" disabled={travado} onClick={() => onMudar(1)} aria-label={`Mais ${peca.um}: ${nome}`}>+</button>
      </div>
    </div>
  );
}

// ----- 1. Montar pedido -----
function Montar({ editar, ocupado, busca, setBusca, ativos, qtdDe, pegou, mudarQtd, fechar }) {
  const [soPedido, setSoPedido] = useState(false);
  const visiveis = ativos.filter((p) => (!soPedido || pecasDe(qtdDe(p.id)) > 0) && semAcento(p.nome).includes(semAcento(busca.trim())));
  const conhecidas = new Set(FUNCOES.map(([k]) => k));
  const grupos = [...FUNCOES.map(([k, nome]) => ({ nome, lista: visiveis.filter((p) => p.papel === k) })),
    { nome: "Outros", lista: visiveis.filter((p) => !conhecidas.has(p.papel)) }].filter((g) => g.lista.length);
  const total = somar(ativos.map((p) => qtdDe(p.id)));
  const falta = ativos.filter((p) => qtdDe(p.id).camisetas > 0 && !p.camiseta_tamanho);
  return (
    <>
      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <Busca busca={busca} setBusca={setBusca} />
        <button onClick={() => setSoPedido((x) => !x)} aria-pressed={soPedido} style={{ ...btn, ...(soPedido ? escuro : {}) }}>Só quem está no pedido</button>
      </div>
      <div style={{ ...card, paddingTop: 2 }}>
        {grupos.length === 0 && <div style={{ ...pequeno, padding: "14px 0 4px" }}>{busca.trim() ? "Ninguém com esse nome." : soPedido ? "Ninguém no pedido ainda." : "Ninguém ativo na equipe."}</div>}
        {grupos.map((g) => (
          <div key={g.nome}>
            <div style={subtitulo}>{g.nome}</div>
            {g.lista.map((p) => {
              const q = qtdDe(p.id); const ja = pegou(p.id);
              return (
                <div key={p.id} className={`unif-pessoa ${pecasDe(q) ? "marcada" : ""}`}>
                  <div>
                    <div><b style={{ fontSize: 13.5 }}>{p.nome}</b> <span style={pequeno}>{p.tipo_contrato}</span></div>
                    <div style={pequeno}>{pecasDe(ja) ? `Já pegou ${dizer(ja)}` : "Ainda não pegou nada"}</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>{p.camiseta_tamanho
                      ? <>Camiseta: <b>{camisetaDe(p.camiseta_tamanho, p.camiseta_modelo)}</b></>
                      : <span style={{ color: "#A32D2D", fontWeight: 600 }}>Sem tamanho no cadastro</span>}</div>
                  </div>
                  <div className="unif-qtds">
                    {PECAS.map((x) => <Quantidade key={x.chave} peca={x} valor={q[x.chave]} nome={p.nome} travado={!editar || ocupado} onMudar={(n) => mudarQtd(p, x.chave, n)} />)}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="unif-barra">
        <div><b>{pecasDe(total) ? dizer(total) : "Pedido vazio"}</b>
          {falta.length > 0 && <div style={{ fontSize: 12, color: "#FAC775" }}>Preencha em Pessoas o tamanho de: {falta.map((p) => p.nome).join(", ")}</div>}
        </div>
        {editar && <button onClick={fechar} disabled={ocupado || !pecasDe(total) || falta.length > 0} style={btn}>Fechar pedido</button>}
      </div>
    </>
  );
}

// ----- 2. Pedidos -----
function Pedidos({ editar, ocupado, pessoaDe, pedidos, entregaDoItem, terminado, chegou, reabrir, entregar }) {
  const [copiado, setCopiado] = useState(null);
  const copiar = async (p) => {
    const texto = textoFornecedor(p.itens);
    try { await navigator.clipboard.writeText(texto); setCopiado(p.id); setTimeout(() => setCopiado(null), 1800); }
    catch { window.prompt("Copie o pedido:", texto); }
  };
  if (!pedidos.length) return <div style={card}><span style={pequeno}>Nenhum pedido ainda. Coloque as quantidades em “Montar pedido” e feche.</span></div>;
  return pedidos.map((p) => {
    const fim = terminado(p); const t = somar(p.itens);
    const [cor, dizendo] = fim ? [COR.vd, "Entregue"] : p.chegou_em ? [COR.az, "Chegou, falta entregar"] : [COR.am, "Pedido feito, esperando chegar"];
    const nome = (i) => pessoaDe[i.pessoa_id]?.nome || "—";
    return (
      <div key={p.id} style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Pedido {p.numero} · {horaBR(p.criado_em)}</div>
            <span style={{ ...pill, ...cor, marginTop: 4 }}>{dizendo}</span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <button onClick={() => copiar(p)} style={btn}>{copiado === p.id ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar para o fornecedor</>}</button>
            {editar && !p.chegou_em && <button disabled={ocupado} onClick={() => reabrir(p)} style={btn}>Reabrir</button>}
            {editar && !p.chegou_em && <button disabled={ocupado} onClick={() => chegou(p)} style={{ ...btn, ...escuro }}>Chegou</button>}
          </div>
        </div>
        {t.camisetas > 0 && (
          <table className="unif-tabela">
            <thead><tr><th>Camiseta</th>{TAMANHOS.map((x) => <th key={x}>{x}</th>)}<th>Total</th></tr></thead>
            <tbody>{MODELOS.map((m) => {
              const ns = TAMANHOS.map((x) => quantas(p.itens, m.chave, x));
              return <tr key={m.chave}><td>{m.nome}</td>{ns.map((n, i) => <td key={TAMANHOS[i]} style={n ? undefined : { color: "#B9B5A6" }}>{n}</td>)}<td><b>{ns.reduce((a, b) => a + b, 0)}</b></td></tr>;
            })}</tbody>
          </table>
        )}
        <div style={{ fontSize: 13, padding: "9px 0 2px" }}>Avental: <b>{t.aventais}</b> · Boné: <b>{t.bones}</b></div>
        <div style={subtitulo}>Para quem</div>
        {[...p.itens].sort((a, b) => nome(a).localeCompare(nome(b), "pt-BR")).map((i) => (
          <div key={i.id} style={linha}>
            <div><b>{nome(i)}</b> <span style={pequeno}>{camisetaDe(i.tamanho, i.modelo)}</span><div style={pequeno}>{dizer(i)}</div></div>
            {entregaDoItem[i.id] ? <span style={{ ...pill, ...COR.vd }}>Entregue {diaBR(entregaDoItem[i.id].dia)}</span>
              : editar && p.chegou_em ? <button disabled={ocupado} onClick={() => entregar(i)} style={btn}>Entregar</button> : null}
          </div>
        ))}
      </div>
    );
  });
}

// ----- 3. Quem pegou o quê -----
function Historico({ editar, ocupado, busca, setBusca, pessoas, entregas, pegou, avulsa, apagarEntrega }) {
  const [aberto, setAberto] = useState(null);
  const [nova, setNova] = useState(false);
  // Quem saiu da equipe continua aqui se já pegou alguma coisa.
  const lista = pessoas.map((p) => ({ p, q: pegou(p.id) }))
    .filter(({ p, q }) => (p.ativo || pecasDe(q) > 0) && semAcento(p.nome).includes(semAcento(busca.trim())))
    .sort((a, b) => pecasDe(b.q) - pecasDe(a.q));
  return (
    <>
      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <Busca busca={busca} setBusca={setBusca} />
        {editar && !nova && <button onClick={() => setNova(true)} style={btn}><Plus size={14} /> Registrar entrega sem pedido</button>}
      </div>
      {nova && <EntregaAvulsa pessoas={pessoas.filter((p) => p.ativo)} ocupado={ocupado} avulsa={avulsa} fechar={() => setNova(false)} />}
      <div style={card}>
        <div className="unif-hist unif-cab"><span>Toque no nome para ver as datas</span>{PECAS.map((x) => <span key={x.chave}>{x.rotulo}</span>)}</div>
        {lista.length === 0 && <div style={{ ...pequeno, padding: "10px 0" }}>Ninguém com esse nome.</div>}
        {lista.map(({ p, q }) => (
          <div key={p.id} style={{ borderTop: "1px solid #F0EBDD" }}>
            <button className="unif-hist" aria-expanded={aberto === p.id} onClick={() => setAberto(aberto === p.id ? null : p.id)}>
              <span><b>{p.nome}</b> <span style={pequeno}>{nomeFuncao(p.papel)}{p.ativo ? "" : " · saiu da equipe"}</span></span>
              {PECAS.map((x) => <span key={x.chave} style={q[x.chave] ? undefined : { color: "#B9B5A6" }}>{q[x.chave]}</span>)}
            </button>
            {aberto === p.id && (
              <div style={{ background: "#FBF9F3", borderRadius: 8, padding: "2px 12px", marginBottom: 10 }}>
                {pecasDe(q) === 0 && <div style={{ ...pequeno, padding: "9px 0" }}>Ainda não pegou nada.</div>}
                {entregas.filter((e) => e.pessoa_id === p.id).map((e, i) => (
                  <div key={e.id} style={{ ...linha, ...(i ? {} : { borderTop: "none" }) }}>
                    <div><b>{diaBR(e.dia)}</b> · {dizer(e)}<div style={pequeno}>{e.pedido_item_id ? "entregue" : "lançado"} por {e.entregue_por || "—"}</div></div>
                    {editar && <button disabled={ocupado} onClick={() => apagarEntrega(e)} style={{ ...btn, padding: "6px 9px" }}><Undo2 size={13} /> Desfazer</button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function EntregaAvulsa({ pessoas, ocupado, avulsa, fechar }) {
  const [pessoaId, setPessoaId] = useState("");
  const [dia, setDia] = useState(hojeISO());
  const [q, setQ] = useState(VAZIO);
  const nome = pessoas.find((p) => p.id === pessoaId)?.nome || "";
  const [salvo, setSalvo] = useState("");
  // Fica aberto depois de salvar: no começo são várias pessoas seguidas.
  const salvar = async () => {
    if (await avulsa({ pessoa_id: pessoaId, dia, ...q })) { setSalvo(`${nome}: ${dizer(q)}`); setPessoaId(""); setQ(VAZIO); }
  };
  return (
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>Registrar entrega sem pedido</div>
      <div style={{ ...pequeno, margin: "3px 0 10px" }}>Para quem já tem uniforme ou pegou uma peça avulsa.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <select value={pessoaId} onChange={(e) => { setPessoaId(e.target.value); setSalvo(""); }} aria-label="Pessoa" style={{ ...inp, flex: 2, minWidth: 180 }}>
          <option value="">Escolha a pessoa</option>
          {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
        <input type="date" value={dia} max={hojeISO()} onChange={(e) => setDia(e.target.value)} aria-label="Data da entrega" style={{ ...inp, flex: 1, minWidth: 140 }} />
      </div>
      <div className="unif-qtds" style={{ justifyContent: "flex-start" }}>
        {PECAS.map((x) => <Quantidade key={x.chave} peca={x} valor={q[x.chave]} nome={nome || "entrega"} travado={ocupado} onMudar={(n) => setQ((a) => ({ ...a, [x.chave]: Math.min(99, Math.max(0, a[x.chave] + n)) }))} />)}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={salvar} disabled={ocupado || !pessoaId || !dia || !pecasDe(q)} style={{ ...btn, ...escuro }}>Salvar</button>
        <button onClick={fechar} style={btn}>Fechar</button>
        {salvo && <span role="status" style={{ fontSize: 12.5, color: "#1F6B42" }}>Salvo — {salvo}</span>}
      </div>
    </div>
  );
}

function Busca({ busca, setBusca }) {
  return <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome" aria-label="Buscar nome" style={{ ...inp, flex: 1, minWidth: 170 }} />;
}

// ---------------------------------------------------------------------------
// Estilo
// ---------------------------------------------------------------------------
const CSS = `
.unif-campo{display:flex;gap:6px 10px;flex-wrap:wrap}
.unif-opcoes{display:flex;gap:4px}
.unif-opcoes button{min-width:40px;height:36px;border-radius:8px;border:1px solid #E8E2D2;background:#fff;font:inherit;font-size:12.5px;color:#22231F;padding:0 10px;cursor:pointer}
.unif-opcoes button.on{background:#2F8F5B;border-color:#2F8F5B;color:#fff;font-weight:700}
.unif-partes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px}
.unif-partes button{text-align:left;background:#fff;border:1px solid #E8E2D2;border-radius:12px;padding:10px 12px;color:#22231F;font:inherit;cursor:pointer}
.unif-partes b{display:block;font-size:13.5px}.unif-partes span{font-size:12px;color:#6F6D60}
.unif-partes button.on{background:#22231F;border-color:#22231F;color:#F3EFE3}.unif-partes button.on span{color:#CFCBBB}
.unif-pessoa{border-top:1px solid #F0EBDD;padding:11px 14px;margin:0 -14px;display:flex;justify-content:space-between;align-items:center;gap:10px 16px;flex-wrap:wrap}
.unif-pessoa.marcada{background:#2F8F5B0F}
.unif-qtds{display:flex;gap:10px}
.unif-qtd{font-size:12px;color:#6F6D60;text-align:center}
.unif-qtd>div{display:flex;align-items:center;margin-top:3px;border:1px solid #E8E2D2;border-radius:8px;background:#fff;overflow:hidden}
.unif-qtd button{width:34px;height:36px;border:0;background:#F6F1E7;font:inherit;font-size:17px;color:#22231F;padding:0;cursor:pointer}
.unif-qtd button:disabled{opacity:.4;cursor:default}
.unif-qtd b{min-width:30px;font-size:14px;color:#22231F;font-variant-numeric:tabular-nums}
.unif-barra{position:sticky;bottom:10px;background:#22231F;color:#F3EFE3;border-radius:12px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px}
.unif-barra>div{min-width:0}.unif-barra button{flex-shrink:0}.unif-barra button:disabled{opacity:.45}
.unif-tabela{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px;font-variant-numeric:tabular-nums}
.unif-tabela th{font-size:11px;color:#6F6D60;padding:6px 2px;text-align:center}
.unif-tabela td{border-top:1px solid #F0EBDD;padding:8px 2px;text-align:center}
.unif-tabela tr>:first-child{text-align:left}
.unif-hist{width:100%;display:grid;grid-template-columns:1fr repeat(3,62px);gap:4px;align-items:center;padding:10px 0;font:inherit;font-size:13px;text-align:center;background:none;border:0;color:#22231F;font-variant-numeric:tabular-nums}
button.unif-hist{cursor:pointer}.unif-hist>:first-child{text-align:left}
.unif-cab{font-size:11px;font-weight:700;color:#6F6D60;padding:4px 0 8px}
@media(max-width:640px){.unif-partes button{padding:9px}.unif-partes span{font-size:11px}.unif-qtds{width:100%;justify-content:space-between;gap:8px}.unif-qtd button{width:38px;height:42px}.unif-campo .unif-opcoes{width:100%}.unif-opcoes button{flex:1;min-width:0;height:42px;padding:0 4px}.unif-hist{grid-template-columns:1fr repeat(3,54px)}}
`;
const COR = { am: { background: "#FAC77555", color: "#7A4708" }, az: { background: "#37A0E522", color: "#185FA5" }, vd: { background: "#2F8F5B22", color: "#1F6B42" } };
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14, marginBottom: 12 };
const pequeno = { fontSize: 12, color: "#6F6D60" };
const subtitulo = { fontSize: 12, fontWeight: 700, color: "#6F6D60", margin: "14px 0 6px" };
const linha = { display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", borderTop: "1px solid #F0EBDD", padding: "9px 0", fontSize: 13 };
const pill = { display: "inline-block", fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999 };
const inp = { padding: "9px 10px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 14, background: "#FFFFFF", color: "#22231F" };
const btn = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 5, alignItems: "center" };
const escuro = { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const avisoErro = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 12 };

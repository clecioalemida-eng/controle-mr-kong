// ===== ArrumarCadastro.jsx =====
// Supply Chain → Arrumar o cadastro.
//
// Objetivo: cada produto existe uma vez, e todo produto comprado tem para
// onde ir (ficha de prato, revenda, embalagem, ou uso e limpeza). A fila
// some conforme o cadastro fica limpo.
//
// Dados: cadastro_insumos_raio() (migração 195). As decisões "não são o
// mesmo", "manter" e "é despesa mesmo" ficam em cadastro_decisoes, para
// a fila não perguntar de novo.
//
// Quatro blocos:
//   1. Pares sugeridos — um nome comprado sem ficha e um nome em ficha
//      nunca comprado que parecem o mesmo produto. Juntar usa
//      juntar_e_lembrar(): leva ficha, estoque e compras para um só e
//      guarda o nome antigo como sinônimo, para a próxima nota cair certo.
//   2. Comprado sem ficha — para onde ele vai? (o tipo do insumo)
//   3. Na ficha, nunca comprados — para cada um, os comprados mais
//      parecidos (juntar: fica o nome da ficha, o da nota vira apelido),
//      manter (feito na casa, ou vai comprar), excluir (sai das fichas,
//      com desfazer) ou trocar na ficha (o insumo tem nome de coisa vendida,
//      "Adicional de mel": a ficha passa a usar o Mel comprado, na
//      quantidade de cada porção, e o insumo antigo é apagado; com desfazer)
//      Soltos — sem compra e sem ficha: excluir ou manter
//   4. Entrou como "não é insumo" — ligar a um produto (só vale para as
//      próximas notas; as já confirmadas não voltam ao estoque)
//
// Desfazer: cada ação guarda, antes de gravar, o que precisa para voltar
// (o cadastro inteiro antes de excluir, o tipo antigo, o nome antigo…).
// A barra no rodapé mostra a última, e "ver últimas" lista as feitas
// desde que a tela abriu. Recarregar a página esquece a lista. Juntar
// fica de fora: espalha compras e fichas, e voltar exige migração própria.

import React, { useState, useEffect, useCallback, useMemo, useContext, createContext } from "react";
import { Loader2, AlertTriangle, CheckCircle2, Pencil, Undo2, X } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { parecenca, chaveNome, parecidos } from "../lib/insumoParecido";
import { TIPOS_INSUMO, EscolherTipo, esquecerInsumos, useParecidos, AvisoParecidos } from "./AvisoParecidos";
import { buscarCentrosDespesa, CENTROS_DESPESA_PADRAO, AJUDA_CENTRO } from "../lib/centrosCusto";
import NovoCentro from "./NovoCentro";

const ESCURO = "#22231F", CINZA = "#8A8778";

// registrar(texto, desfazer) — quem está dentro da tela anota a ação feita
const Historico = createContext({ registrar: () => {} });

function horaAgora() { return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }

// apagar uma decisão de cadastro_decisoes = o item volta para a fila
async function apagarDecisao(chave) {
  const { error } = await supabase.from("cadastro_decisoes").delete().eq("chave", chave);
  if (error) throw error;
}

function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function dataBR(d) { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${dd}/${m}/${y.slice(2)}`; }

export default function ArrumarCadastro({ irPara }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(null);
  // A resposta aparece NA LINHA clicada: o aviso só no topo ficava fora da
  // tela de quem estava no meio da lista, e parecia que nada acontecia.
  const [naLinha, setNaLinha] = useState(null); // { id, erro?, ok? }
  // "Não é estoque": os centros de custo do Contas a pagar (DRE → Listas)
  const [centros, setCentros] = useState(CENTROS_DESPESA_PADRAO);
  const [menuAberto, setMenuAberto] = useState(null);
  // "Ficar com…" não junta direto: abre a confirmação na linha (juntar
  // apaga um dos cadastros e não tem desfazer).
  const [confirmar, setConfirmar] = useState(null); // { chave, origem, destino }
  // ações feitas desde que a tela abriu, a mais nova primeiro
  const [historico, setHistorico] = useState([]); // [{ id, texto, hora, desfazer? }]
  const [barraFechada, setBarraFechada] = useState(false);
  const [verUltimas, setVerUltimas] = useState(false);
  const registrar = useCallback((texto, desfazer) => {
    setHistorico((h) => [{ id: `${Date.now()}-${Math.random()}`, texto, hora: horaAgora(), desfazer }, ...h].slice(0, 30));
    setBarraFechada(false);
  }, []);
  useEffect(() => { buscarCentrosDespesa().then(setCentros); }, []);
  // os que têm receita (insumos.composto): são feitos na cozinha, não se compram
  const [feitosAqui, setFeitosAqui] = useState(() => new Set());
  useEffect(() => {
    supabase.from("insumos").select("id").eq("composto", true)
      .then(({ data }) => setFeitosAqui(new Set((data || []).map((x) => x.id))));
  }, []);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("cadastro_insumos_raio");
    if (error) {
      setErro(/does not exist|schema cache|Could not find/i.test(error.message || "")
        ? "Falta rodar a migração 195 no Supabase." : error.message);
      return;
    }
    setDados(data);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const decidir = async (chave, decisao) => {
    const { error } = await supabase.from("cadastro_decisoes").upsert({ chave, decisao }, { onConflict: "chave" });
    if (error) throw new Error(/relation .* does not exist|schema cache/i.test(error.message || "") ? "Falta rodar a migração 195 no Supabase." : error.message);
    return true;
  };
  // "Não é estoque" → despesa do centro escolhido (ou do recém-criado)
  const marcarDespesa = (i, c) => agir(i.id, async () => {
    setMenuAberto(null);
    // antes: o tipo e o centro do cadastro, e os nomes que já eram "não é insumo"
    const { data: antes } = await supabase.from("insumos").select("tipo, despesa_centro").eq("id", i.id).single();
    const { data: nomesAntes } = await supabase.from("nomes_nao_insumo").select("nome_variante");
    const jaEram = new Set((nomesAntes || []).map((x) => String(x.nome_variante).toLowerCase()));
    const { error } = await supabase.rpc("marcar_como_despesa", { p_insumo: i.id, p_centro: c.valor });
    if (error) throw new Error(/does not exist|schema cache|Could not find|check constraint|violates/i.test(error.message || "") ? "Falta rodar a migração 200 no Supabase." : error.message);
    const { data: nomesDepois } = await supabase.from("nomes_nao_insumo").select("nome_variante");
    const novos = (nomesDepois || []).map((x) => x.nome_variante).filter((n) => !jaEram.has(String(n).toLowerCase()));
    setAviso(`"${i.nome}" virou despesa de ${c.rotulo}: as próximas notas com esse nome entram assim, sem estoque.`);
    registrar(`${i.nome} virou despesa de ${c.rotulo}`, async () => {
      const { error: e1 } = await supabase.from("insumos")
        .update({ tipo: antes?.tipo ?? null, despesa_centro: antes?.despesa_centro ?? null }).eq("id", i.id);
      if (e1) throw e1;
      if (novos.length) {
        const { error: e2 } = await supabase.from("nomes_nao_insumo").delete().in("nome_variante", novos);
        if (e2) throw e2;
      }
    });
  });
  const agir = async (id, fn) => {
    setOcupado(id); setErro(""); setAviso(""); setNaLinha(null);
    try {
      const ok = await fn();
      if (ok === false) throw new Error("Não deu para gravar a decisão.");
    } catch (e) {
      const texto = e?.message || e?.details || String(e);
      setNaLinha({ id, erro: texto });
      setOcupado(null);
      return;
    }
    esquecerInsumos();
    await carregar();
    setOcupado(null);
  };
  // volta uma ação da lista; se der certo, ela sai da lista
  const desfazer = (item) => agir(`desfazer:${item.id}`, async () => {
    await item.desfazer();
    setHistorico((h) => h.filter((x) => x.id !== item.id));
    setAviso(`Desfeito: ${item.texto}.`);
  });
  const Resposta = ({ id }) => (naLinha && naLinha.id === id && naLinha.erro ? (
    <div style={{ width: "100%", fontSize: 12, color: "#A32D2D", background: "#FCEBEB", border: "1px solid #F7C1C1", borderRadius: 8, padding: "6px 9px", marginTop: 6 }}>
      Não foi: {naLinha.erro}
    </div>
  ) : null);
  const rotulo = (id, texto, fazendo) => (ocupado === id ? fazendo : texto);

  const naoSao = (p) => agir(p.chave, async () => {
    await decidir(p.chave, "diferentes");
    registrar(`${p.a.nome} e ${p.b.nome} marcados como diferentes`, () => apagarDecisao(p.chave));
  });
  const mudarTipo = (i, t) => agir(i.id, async () => {
    const antigo = i.tipo ?? null;
    const { error } = await supabase.from("insumos").update({ tipo: t }).eq("id", i.id);
    if (error) throw error;
    const nomeTipo = (TIPOS_INSUMO.find((x) => x.valor === t) || {}).rotulo || t;
    registrar(`${i.nome} virou ${nomeTipo}`, async () => {
      const { error: e } = await supabase.from("insumos").update({ tipo: antigo }).eq("id", i.id);
      if (e) throw e;
    });
  });
  // excluir: guarda o cadastro inteiro, os apelidos e as embalagens para recriar igual
  const excluir = (i) => agir(i.id, async () => {
    const { data: linha_, error: e0 } = await supabase.from("insumos").select("*").eq("id", i.id).single();
    if (e0) throw e0;
    const { data: apelidos } = await supabase.from("insumo_sinonimos").select("*").eq("insumo_id", i.id);
    const { data: embs } = await supabase.from("insumo_embalagens").select("*").eq("insumo_id", i.id);
    const { error } = await supabase.from("insumos").delete().eq("id", i.id);
    if (error) throw new Error(error.message);
    registrar(`${i.nome} foi excluído`, async () => {
      const { error: e1 } = await supabase.from("insumos").insert(linha_);
      if (e1) throw e1;
      if (apelidos?.length) await supabase.from("insumo_sinonimos").insert(apelidos);
      if (embs?.length) await supabase.from("insumo_embalagens").insert(embs);
    });
  });
  const manter = (i) => agir(i.id, async () => {
    await decidir(`solto:${i.id}`, "manter");
    registrar(`${i.nome} marcado "manter"`, () => apagarDecisao(`solto:${i.id}`));
  });

  const grupos = useMemo(() => {
    if (!dados) return null;
    const dec = dados.decisoes || {};
    const ins = dados.insumos || [];
    const emUso = (i) => i.fichas > 0 || i.composto;
    // uso e limpeza, utensílio e imobilizado não vão em ficha: saem da fila
    const foraDeFicha = (i) => ["uso", "utensilio", "imobilizado", "despesa"].includes(i.tipo);
    const semFicha = ins.filter((i) => i.compras > 0 && !emUso(i) && !foraDeFicha(i));
    const nuncaComprados = ins.filter((i) => i.compras === 0 && emUso(i));
    const soltos = ins.filter((i) => i.compras === 0 && !emUso(i) && !dec[`solto:${i.id}`]);
    // os que você marcou "manter" saem da fila (a conta dos pares continua com todos)
    const nuncaLista = nuncaComprados.filter((i) => !dec[`nunca:${i.id}`]);
    const comprados = ins.filter((i) => i.compras > 0);
    const chavePar = (a, b) => `par:${[a.id, b.id].sort().join(":")}`;

    // pares: sem ficha × nunca comprado, e qualquer par com o mesmo nome
    const pares = [];
    const vistos = new Set();
    const somar = (a, b, nota) => {
      const k = chavePar(a, b);
      if (vistos.has(k) || dec[k]) return;
      vistos.add(k);
      pares.push({ a, b, nota, chave: k });
    };
    semFicha.forEach((a) => {
      let melhor = null, nota = 0;
      nuncaComprados.forEach((b) => { const p = parecenca(a.nome, b.nome); if (p > nota) { nota = p; melhor = b; } });
      if (melhor && nota >= 0.5) somar(a, melhor, nota);
    });
    const porChave = new Map();
    ins.forEach((i) => { const k = chaveNome(i.nome); porChave.set(k, [...(porChave.get(k) || []), i]); });
    porChave.forEach((lista) => { if (lista.length > 1) for (let k = 1; k < lista.length; k++) somar(lista[k], lista[0], 1); });
    pares.sort((x, y) => y.nota - x.nota);

    const paraOnde = semFicha.filter((i) => !i.tipo);
    const faltaFicha = semFicha.filter((i) => i.tipo);
    const naoInsumo = (dados.nao_insumo || []).filter((n) => !dec[`nao:${chaveNome(n.nome)}`]);
    const completos = ins.filter((i) => (i.compras > 0 && emUso(i)) || foraDeFicha(i)).length;
    return { ins, semFicha, nuncaComprados, nuncaLista, comprados, soltos, pares, paraOnde, faltaFicha, naoInsumo, completos };
  }, [dados]);

  if (erro && !dados) return <div style={aviso_}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {erro}</div>;
  if (!grupos) return <div style={{ fontSize: 13, color: CINZA, display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={14} /> Lendo o cadastro…</div>;

  const g = grupos;
  const ultima = historico[0];
  return (
    <Historico.Provider value={{ registrar }}>
    <div style={{ display: "grid", gap: 12, paddingBottom: historico.length && !barraFechada ? 70 : 0 }}>
      <div style={card}>
        <div style={titulo}>Cada produto existe uma vez, e todo produto tem para onde ir</div>
        <div style={explica}>
          {g.completos} de {g.ins.length} insumos estão completos (comprados e usados em ficha, ou marcados como uso e limpeza ou como despesa).
          A fila abaixo some conforme o cadastro fica limpo.
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, marginTop: 10 }}>
          <Numero titulo="Comprados sem ficha" valor={g.semFicha.length} sub="entram e não saem" />
          <Numero titulo="Na ficha, nunca comprados" valor={g.nuncaLista.length} sub="muitas vezes o mesmo produto com outro nome" />
          <Numero titulo="Soltos" valor={g.soltos.length} sub="sem compra e sem ficha" />
          <Numero titulo='Entrou como "não é insumo"' valor={g.naoInsumo.length} sub="confira se é produto" />
        </div>
      </div>

      {erro && <div style={aviso_}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {erro}</div>}
      {aviso && <div style={{ ...aviso_, background: "#E4F2E9", borderColor: "#BFE3CD", color: "#27500A" }}><CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {aviso}</div>}

      {/* 1. pares */}
      <div style={card}>
        <div style={titulo}>Parecem o mesmo produto</div>
        <div style={explica}>
          Juntar leva ficha, estoque e compras para o nome que ficar, e o outro nome vira apelido: a próxima nota com ele já cai no lugar certo.
        </div>
        {g.pares.length === 0 && <Vazio texto="Nenhum par sugerido." />}
        {g.pares.slice(0, 30).map((p) => {
          const unidDif = p.a.unidade !== p.b.unidade;
          return (
            <div key={p.chave} style={linha}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <Nome i={p.a} /> <span style={{ color: CINZA }}>↔</span> <Nome i={p.b} />
                {unidDif && <div style={{ fontSize: 11.5, color: "#8A6A0F", marginTop: 2 }}>Unidades diferentes ({p.a.unidade} e {p.b.unidade}): troque a unidade de um deles na aba Insumos antes de juntar.</div>}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[[p.a, p.b], [p.b, p.a]].map(([origem, destino], k) => (
                  <button key={k} disabled={unidDif || !!ocupado} title={unidDif ? "Unidades diferentes: não dá para juntar daqui" : ""}
                    style={estilo(k === 0 && destino.fichas > 0 ? btnEscuro : btnClaro, unidDif || !!ocupado)}
                    onClick={() => setConfirmar({ chave: p.chave, origem, destino })}>
                    {ocupado === p.chave ? "Juntando…" : `Ficar com "${destino.nome}"`}
                  </button>
                ))}
                <button style={estilo(btnClaro, !!ocupado)} disabled={!!ocupado}
                  onClick={() => { setConfirmar(null); naoSao(p); }}>Não são</button>
              </div>
              {confirmar?.chave === p.chave && (
                <ConfirmarJuntar origem={confirmar.origem} destino={confirmar.destino} ocupado={!!ocupado}
                  onCancelar={() => setConfirmar(null)}
                  onNaoSao={() => { setConfirmar(null); naoSao(p); }}
                  onJuntar={() => {
                    const { origem, destino } = confirmar;
                    setConfirmar(null);
                    agir(p.chave, async () => {
                      const { error } = await supabase.rpc("juntar_e_lembrar", { p_origem: origem.id, p_destino: destino.id });
                      if (error) throw error;
                      setAviso(`"${origem.nome}" foi juntado em "${destino.nome}".`);
                      registrar(`${origem.nome} foi juntado em ${destino.nome}`, null);
                    });
                  }} />
              )}
              <Resposta id={p.chave} />
            </div>
          );
        })}
        {g.pares.length > 30 && <div style={{ ...explica, marginTop: 8 }}>Mostrando 30 de {g.pares.length}.</div>}
      </div>

      {/* 2. para onde vai */}
      <div style={card}>
        <div style={titulo}>Comprado sem ficha: para onde ele vai?</div>
        <div style={explica}>
          Fica no estoque: escolha o tipo. Não é estoque: escolha o centro de custo, e a próxima nota com esse nome já entra como despesa desse centro, sem estoque.
          Ingrediente, revenda e embalagem precisam entrar numa ficha (revenda: ficha de 1 para 1 com o produto vendido).
        </div>
        {g.paraOnde.length === 0 && <Vazio texto="Todos os comprados sem ficha já têm tipo." />}
        {g.paraOnde.slice(0, 40).map((i) => (
          <div key={i.id} style={linha}>
            <NomeEditavel i={i} ocupado={!!ocupado} agir={agir} setAviso={setAviso}
              sub={`última ${dataBR(i.ultima_compra)}${i.ultimo_preco ? ` · ${brl(i.ultimo_preco)}/${i.unidade}` : ""}`} />
            {ocupado === i.id ? <span style={{ fontSize: 12, color: CINZA }}>Gravando…</span> : (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <EscolherTipo compacto valor={i.tipo} onMudar={(t) => !ocupado && mudarTipo(i, t)} />
                <button disabled={!!ocupado} onClick={() => setMenuAberto(menuAberto === i.id ? null : i.id)}
                  style={estilo({ ...btnTipoDespesa, ...(menuAberto === i.id ? { borderStyle: "solid", borderColor: ESCURO } : {}) }, !!ocupado)}>
                  Não é estoque {menuAberto === i.id ? "▴" : "▾"}
                </button>
              </div>
            )}
            {menuAberto === i.id && !ocupado && (
              <div style={{ width: "100%", display: "flex", justifyContent: "flex-end" }}>
                <div style={{ border: "1px solid #E8E2D2", borderRadius: 10, background: "#FFFFFF", padding: "4px 0", width: "min(360px, 100%)" }}>
                  {centros.map((c) => (
                    <div key={c.valor} onClick={() => marcarDespesa(i, c)} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 12px", fontSize: 12.5, cursor: "pointer", color: ESCURO }}>
                      <span>{c.rotulo}</span>
                      <span style={{ color: CINZA, fontSize: 11.5, textAlign: "right" }}>{AJUDA_CENTRO[c.valor] || ""}</span>
                    </div>
                  ))}
                  <NovoCentro onCriado={({ centro, lista }) => { setCentros(lista); marcarDespesa(i, centro); }} />
                </div>
              </div>
            )}
            <Resposta id={i.id} />
          </div>
        ))}
        {g.paraOnde.length > 40 && <div style={{ ...explica, marginTop: 8 }}>Mostrando 40 de {g.paraOnde.length}.</div>}

        {g.faltaFicha.length > 0 && (
          <div style={{ marginTop: 12, background: "#F7F3E9", borderRadius: 10, padding: "10px 12px" }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: ESCURO }}>Faltam entrar numa ficha: {g.faltaFicha.length}</div>
            <div style={{ fontSize: 12, color: "#5C5A4E", marginTop: 4, lineHeight: 1.6 }}>
              {g.faltaFicha.map((i) => `${i.nome} (${(TIPOS_INSUMO.find((t) => t.valor === i.tipo) || {}).rotulo || i.tipo})`).join(" · ")}
            </div>
            {irPara && <button style={{ ...btnClaro, marginTop: 8 }} onClick={() => irPara("fichas")}>Abrir as fichas técnicas</button>}
          </div>
        )}
      </div>

      {/* 3. soltos */}
      <NuncaComprados lista={g.nuncaLista} comprados={g.comprados} semFicha={g.semFicha} feitosAqui={feitosAqui}
        todos={g.ins} ocupado={ocupado} agir={agir} setAviso={setAviso} decidir={decidir} />

      <div style={card}>
        <div style={titulo}>Soltos: sem compra e sem ficha</div>
        <div style={explica}>Cadastrados que nunca foram comprados nem usados. Excluir não apaga histórico nenhum, porque não há.</div>
        {g.soltos.length === 0 && <Vazio texto="Nenhum insumo solto." />}
        {g.soltos.slice(0, 40).map((i) => (
          <div key={i.id} style={linha}>
            <NomeEditavel i={i} ocupado={!!ocupado} agir={agir} setAviso={setAviso} />
            <button style={estilo(btnClaro, !!ocupado)} disabled={!!ocupado} onClick={() => excluir(i)}>{rotulo(i.id, "Excluir", "Aguarde…")}</button>
            <button style={estilo(btnClaro, !!ocupado)} disabled={!!ocupado} onClick={() => manter(i)}>Manter</button>
            <Resposta id={i.id} />
          </div>
        ))}
        {g.soltos.length > 40 && <div style={{ ...explica, marginTop: 8 }}>Mostrando 40 de {g.soltos.length}.</div>}
      </div>

      {/* 4. não é insumo */}
      <div style={card}>
        <div style={titulo}>Entrou como "não é insumo"</div>
        <div style={explica}>
          Linhas de notas confirmadas sem produto. Se for comida ou algo que você vende, ligue a um produto: as próximas notas com esse nome entram no estoque.
          As notas já confirmadas não voltam ao estoque.
        </div>
        {g.naoInsumo.length === 0 && <Vazio texto="Nada para conferir." />}
        {g.naoInsumo.slice(0, 40).map((n) => (
          <LinhaNaoInsumo key={n.nome} n={n} insumos={g.ins} ocupado={!!ocupado} resposta={<Resposta id={n.nome} />}
            onLigar={(insumo, criarTipo) => agir(n.nome, async () => {
              let alvo = insumo, criado = false;
              if (!alvo) {
                const { data, error } = await supabase.from("insumos").insert({ nome: n.nome.trim(), unidade: "un", tipo: criarTipo }).select().single();
                if (error) throw error;
                alvo = data; criado = true;
              }
              const { error: e1 } = await supabase.from("insumo_sinonimos").insert({ nome_variante: n.nome, insumo_id: alvo.id });
              if (e1 && e1.code !== "23505") throw e1;
              const apelidoNovo = !e1;
              const { data: regras } = await supabase.from("nomes_nao_insumo").select("*").ilike("nome_variante", n.nome);
              await supabase.from("nomes_nao_insumo").delete().ilike("nome_variante", n.nome);
              const chave = `nao:${chaveNome(n.nome)}`;
              await decidir(chave, "ligado");
              setAviso(`As próximas notas com "${n.nome}" entram como "${alvo.nome}".`);
              registrar(`${n.nome} ligado a ${alvo.nome}`, async () => {
                await apagarDecisao(chave);
                if (regras?.length) {
                  const { error: e2 } = await supabase.from("nomes_nao_insumo").insert(regras);
                  if (e2 && e2.code !== "23505") throw e2;
                }
                if (apelidoNovo) await supabase.from("insumo_sinonimos").delete().eq("insumo_id", alvo.id).eq("nome_variante", n.nome);
                if (criado) {
                  const { error: e3 } = await supabase.from("insumos").delete().eq("id", alvo.id);
                  if (e3) throw e3;
                }
              });
            })}
            onDespesa={() => agir(n.nome, async () => {
              const chave = `nao:${chaveNome(n.nome)}`;
              await decidir(chave, "despesa");
              registrar(`${n.nome} ficou como despesa`, () => apagarDecisao(chave));
            })} />
        ))}
      </div>

      {/* barra do desfazer: a última ação, e a lista das feitas desde que a tela abriu */}
      {ultima && !barraFechada && (
        <div style={{ position: "fixed", left: 12, right: 12, bottom: 12, zIndex: 50, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <div style={{ width: "min(720px, 100%)", background: ESCURO, color: "#F3EFE3", borderRadius: 12, padding: "10px 14px", pointerEvents: "auto", boxShadow: "0 6px 20px rgba(0,0,0,.18)" }}>
            {verUltimas && (
              <div style={{ maxHeight: "45vh", overflowY: "auto", marginBottom: 8, borderBottom: "1px solid #3A3B35", paddingBottom: 6 }}>
                <div style={{ fontSize: 12, color: "#B9B4A3", marginBottom: 4 }}>Últimas mudanças nesta tela ({historico.length})</div>
                {historico.map((h) => (
                  <div key={h.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", borderTop: "1px solid #33342F", fontSize: 12.5 }}>
                    <span style={{ flex: 1 }}>{h.texto} <span style={{ color: "#8F8A7A" }}>· {h.hora}</span></span>
                    {h.desfazer
                      ? <button disabled={!!ocupado} onClick={() => desfazer(h)} style={estilo(btnBarra, !!ocupado)}>{ocupado === `desfazer:${h.id}` ? "Desfazendo…" : "Desfazer"}</button>
                      : <span style={{ fontSize: 11.5, color: "#8F8A7A" }}>juntar não tem desfazer</span>}
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 160, display: "flex", gap: 6, alignItems: "center" }}>
                <CheckCircle2 size={15} style={{ flexShrink: 0 }} /> {ultima.texto}
              </span>
              {ultima.desfazer && (
                <button disabled={!!ocupado} onClick={() => desfazer(ultima)} style={estilo(btnBarra, !!ocupado)}>
                  <Undo2 size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                  {ocupado === `desfazer:${ultima.id}` ? "Desfazendo…" : "Desfazer"}
                </button>
              )}
              <button onClick={() => setVerUltimas(!verUltimas)} style={{ border: "none", background: "none", color: "#D8D3C2", fontSize: 12, cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
                {verUltimas ? "esconder" : `ver últimas (${historico.length})`}
              </button>
              <button title="Fechar" onClick={() => { setBarraFechada(true); setVerUltimas(false); }} style={{ border: "none", background: "none", color: "#B9B4A3", cursor: "pointer", padding: 2, display: "inline-flex" }}>
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </Historico.Provider>
  );
}

function LinhaNaoInsumo({ n, insumos, ocupado, onLigar, onDespesa, resposta }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState("");
  const sugestoes = useMemo(() => {
    const termo = busca.trim();
    if (termo) {
      const t = chaveNome(termo);
      return insumos.filter((i) => chaveNome(i.nome).includes(t)).slice(0, 6);
    }
    return parecidos(n.nome, insumos, { limite: 6, minimo: 0.34 });
  }, [busca, insumos, n.nome]);

  return (
    <div style={{ ...linha, display: "block" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <b style={{ fontWeight: 700, fontSize: 13 }}>{n.nome}</b>
          <div style={{ fontSize: 11, color: CINZA }}>{n.vezes}× · última {dataBR(n.ultima)}{n.centro ? ` · ${n.centro}` : ""}</div>
        </div>
        <button style={estilo(btnEscuro, ocupado)} disabled={ocupado} onClick={() => setAberto(!aberto)}>Ligar a um produto</button>
        <button style={estilo(btnClaro, ocupado)} disabled={ocupado} onClick={onDespesa}>É despesa mesmo</button>
      </div>
      {resposta}
      {aberto && (
        <div style={{ marginTop: 8, background: "#FBF8F1", border: "1px solid #EFE9DA", borderRadius: 9, padding: "8px 10px" }}>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto cadastrado"
            style={{ width: "100%", boxSizing: "border-box", padding: "7px 9px", borderRadius: 7, border: "1px solid #E8E2D2", fontSize: 13, fontFamily: "inherit", marginBottom: 6 }} />
          {sugestoes.map((i) => (
            <div key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 0", fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{i.nome} <span style={{ color: CINZA }}>· {i.unidade}</span></span>
              <button style={btnClaro} disabled={ocupado} onClick={() => onLigar(i)}>Ligar neste</button>
            </div>
          ))}
          {sugestoes.length === 0 && <div style={{ fontSize: 12, color: CINZA, padding: "4px 0" }}>Nenhum produto parecido.</div>}
          <div style={{ borderTop: "1px solid #EFE9DA", marginTop: 6, paddingTop: 7, display: "grid", gap: 6 }}>
            <div style={{ fontSize: 12, color: "#5C5A4E" }}>Ou cadastrar "{n.nome}" como produto novo:</div>
            <EscolherTipo compacto valor={tipo} onMudar={setTipo} />
            <div><button style={btnClaro} disabled={ocupado || !tipo} onClick={() => onLigar(null, tipo)}>Cadastrar e ligar</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

// "Na ficha, nunca comprados": quase sempre o mesmo produto que chega na
// nota com outro nome. Para cada um, a tela mostra os comprados mais
// parecidos (até 2) e oferece juntar — fica o nome da ficha, o da nota vira
// apelido. Manter: feito na casa, ou ainda vai comprar. Excluir: tira das
// fichas e apaga o cadastro, guardando tudo para o desfazer.
function NuncaComprados({ lista, comprados, semFicha, todos, feitosAqui, ocupado, agir, setAviso, decidir }) {
  const [aberto, setAberto] = useState(true);
  const { registrar } = useContext(Historico);
  const semFichaIds = useMemo(() => new Set(semFicha.map((i) => i.id)), [semFicha]);
  const palpites = useMemo(() => {
    const m = new Map();
    lista.forEach((b) => {
      const notas = comprados.filter((a) => a.id !== b.id)
        .map((a) => ({ a, nota: notaPar(a.nome, b.nome) + (semFichaIds.has(a.id) ? 0.05 : 0) }))
        .filter((x) => x.nota >= 0.4)
        .sort((x, y) => y.nota - x.nota)
        .slice(0, 2);
      m.set(b.id, notas.map((x) => x.a));
    });
    return m;
  }, [lista, comprados, semFichaIds]);
  if (!lista.length) return null;

  // juntar o comprado (origem) no item da ficha (destino): fica o nome da ficha
  const juntar = (comprado, daFicha) => agir(daFicha.id, async () => {
    if (comprado.unidade !== daFicha.unidade) throw new Error(`Unidades diferentes (${comprado.unidade} e ${daFicha.unidade}): troque a unidade de um deles na aba Insumos antes de juntar.`);
    const { error } = await supabase.rpc("juntar_e_lembrar", { p_origem: comprado.id, p_destino: daFicha.id });
    if (error) throw error;
    setAviso(`"${comprado.nome}" foi juntado em "${daFicha.nome}": as próximas notas com "${comprado.nome}" entram como "${daFicha.nome}".`);
    registrar(`${comprado.nome} foi juntado em ${daFicha.nome}`, null);
  });
  const manter = (i) => agir(i.id, async () => {
    await decidir(`nunca:${i.id}`, "manter");
    registrar(`${i.nome} marcado "manter"`, () => apagarDecisao(`nunca:${i.id}`));
  });
  // excluir: guarda o cadastro, as linhas das fichas e das receitas, os
  // apelidos e as embalagens, para o desfazer recriar tudo igual
  const excluir = (i) => agir(i.id, async () => {
    const { data: linha_, error: e0 } = await supabase.from("insumos").select("*").eq("id", i.id).single();
    if (e0) throw e0;
    const { data: naFicha } = await supabase.from("prato_insumos").select("*").eq("insumo_id", i.id);
    const { data: naReceita } = await supabase.from("insumo_composicao").select("*").eq("insumo_filho_id", i.id);
    const { data: apelidos } = await supabase.from("insumo_sinonimos").select("*").eq("insumo_id", i.id);
    const { data: embs } = await supabase.from("insumo_embalagens").select("*").eq("insumo_id", i.id);
    const { error: e1 } = await supabase.from("prato_insumos").delete().eq("insumo_id", i.id);
    if (e1) throw e1;
    const { error: e2 } = await supabase.from("insumo_composicao").delete().eq("insumo_filho_id", i.id);
    if (e2) throw e2;
    const { error: e3 } = await supabase.from("insumos").delete().eq("id", i.id);
    if (e3) {
      // não deu para apagar (tem contagem ou outro histórico): devolve as fichas
      if (naFicha?.length) await supabase.from("prato_insumos").insert(naFicha);
      if (naReceita?.length) await supabase.from("insumo_composicao").insert(naReceita);
      throw new Error(/foreign key|violates|restrict/i.test(e3.message || "")
        ? `"${i.nome}" tem histórico no estoque (contagem ou ajuste) e não pode ser apagado. Use Manter, ou junte com o produto comprado.`
        : e3.message);
    }
    setAviso(`"${i.nome}" foi excluído${naFicha?.length ? ` e saiu de ${naFicha.length} ficha${naFicha.length > 1 ? "s" : ""}` : ""}.`);
    registrar(`${i.nome} foi excluído`, async () => {
      const { error: r1 } = await supabase.from("insumos").insert(linha_);
      if (r1) throw r1;
      if (naFicha?.length) { const { error: r2 } = await supabase.from("prato_insumos").insert(naFicha); if (r2) throw r2; }
      if (naReceita?.length) { const { error: r3 } = await supabase.from("insumo_composicao").insert(naReceita); if (r3) throw r3; }
      if (apelidos?.length) await supabase.from("insumo_sinonimos").insert(apelidos);
      if (embs?.length) await supabase.from("insumo_embalagens").insert(embs);
    });
  });

  // trocar na ficha: cada linha (de prato ou de receita) passa a usar o
  // produto comprado, na quantidade digitada; depois o insumo antigo some.
  // linhas: [{ tabela, id, dono, quantidade, nova }] — dono = prato_id ou insumo_pai_id
  const trocar = (i, alvo, linhas) => agir(i.id, async () => {
    const { data: linha_, error: e0 } = await supabase.from("insumos").select("*").eq("id", i.id).single();
    if (e0) throw e0;
    const { data: apelidos } = await supabase.from("insumo_sinonimos").select("*").eq("insumo_id", i.id);
    const { data: embs } = await supabase.from("insumo_embalagens").select("*").eq("insumo_id", i.id);
    const feitos = []; // o que voltar no desfazer, na ordem inversa
    const voltar = async () => {
      for (const f of [...feitos].reverse()) await f();
    };
    try {
      for (const l of linhas) {
        const campoItem = l.tabela === "prato_insumos" ? "insumo_id" : "insumo_filho_id";
        const campoDono = l.tabela === "prato_insumos" ? "prato_id" : "insumo_pai_id";
        // a ficha já tem o produto escolhido? soma, em vez de repetir a linha
        const { data: ja } = await supabase.from(l.tabela).select("*").eq(campoDono, l.dono).eq(campoItem, alvo.id);
        if (ja && ja.length) {
          const antes = Number(ja[0].quantidade) || 0;
          const { data: original } = await supabase.from(l.tabela).select("*").eq("id", l.id).single();
          const { error: e1 } = await supabase.from(l.tabela).update({ quantidade: antes + l.nova }).eq("id", ja[0].id);
          if (e1) throw e1;
          feitos.push(async () => { await supabase.from(l.tabela).update({ quantidade: antes }).eq("id", ja[0].id); });
          const { error: e2 } = await supabase.from(l.tabela).delete().eq("id", l.id);
          if (e2) throw e2;
          feitos.push(async () => { if (original) await supabase.from(l.tabela).insert(original); });
        } else {
          const { error: e3 } = await supabase.from(l.tabela).update({ [campoItem]: alvo.id, quantidade: l.nova }).eq("id", l.id);
          if (e3) throw e3;
          feitos.push(async () => { await supabase.from(l.tabela).update({ [campoItem]: i.id, quantidade: l.quantidade }).eq("id", l.id); });
        }
      }
      const { error: e4 } = await supabase.from("insumos").delete().eq("id", i.id);
      if (e4) throw new Error(/foreign key|violates|restrict/i.test(e4.message || "")
        ? `As fichas foram trocadas de volta: "${i.nome}" tem histórico no estoque (contagem ou ajuste) e não pode ser apagado.`
        : e4.message);
    } catch (e) {
      await voltar();
      throw e;
    }
    setAviso(`${linhas.length === 1 ? "A ficha agora usa" : `As ${linhas.length} fichas agora usam`} "${alvo.nome}" no lugar de "${i.nome}", que foi apagado.`);
    registrar(`${i.nome} trocado por ${alvo.nome} na ficha`, async () => {
      const { error: r1 } = await supabase.from("insumos").insert(linha_);
      if (r1) throw r1;
      await voltar();
      if (apelidos?.length) await supabase.from("insumo_sinonimos").insert(apelidos);
      if (embs?.length) await supabase.from("insumo_embalagens").insert(embs);
    });
  });

  return (
    <div style={card}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <div style={{ ...titulo, flex: 1 }}>Na ficha, nunca comprados: {lista.length}</div>
        <button style={btnClaro} onClick={() => setAberto(!aberto)}>{aberto ? "Esconder" : "Ver a lista"}</button>
      </div>
      <div style={explica}>
        Estão em ficha, mas nenhuma nota trouxe esse nome. Para cada um, o produto comprado mais parecido:
        juntar faz a ficha tirar do estoque o que você compra de verdade. Fica o nome da ficha; o da nota vira apelido.
      </div>
      {aberto && lista.slice(0, 80).map((i) => (
        <LinhaNuncaComprado key={i.id} i={i} feito={feitosAqui.has(i.id)} palpites={palpites.get(i.id) || []}
          comprados={comprados} todos={todos} ocupado={ocupado} agir={agir} setAviso={setAviso}
          onJuntar={juntar} onManter={manter} onExcluir={excluir} onTrocar={trocar} />
      ))}
      {aberto && lista.length > 80 && <div style={{ ...explica, marginTop: 8 }}>Mostrando 80 de {lista.length}.</div>}
    </div>
  );
}

function LinhaNuncaComprado({ i, feito, palpites, comprados, todos, ocupado, agir, setAviso, onJuntar, onManter, onExcluir, onTrocar }) {
  const [troca, setTroca] = useState(null); // { busca, alvo, linhas: [{ tabela, id, dono, nomeDono, quantidade, texto }] }
  const [busca, setBusca] = useState(null);       // null = fechada
  const [juntarCom, setJuntarCom] = useState(null); // confirmação do juntar
  const [fichas, setFichas] = useState(null);     // confirmação do excluir: nomes das fichas
  const travado = !!ocupado;
  const achados = useMemo(() => {
    const t = chaveNome(busca || "");
    if (t.length < 2) return [];
    return comprados.filter((a) => a.id !== i.id && chaveNome(a.nome).includes(t)).slice(0, 6);
  }, [busca, comprados, i.id]);

  // abre o "Trocar na ficha": carrega as fichas (e receitas) onde ele está
  const abrirTroca = async () => {
    if (troca) { setTroca(null); return; }
    setJuntarCom(null); setBusca(null); setFichas(null);
    const { data: pi } = await supabase.from("prato_insumos").select("id, prato_id, quantidade, pratos(nome)").eq("insumo_id", i.id);
    const { data: rc } = await supabase.from("insumo_composicao").select("id, insumo_pai_id, quantidade").eq("insumo_filho_id", i.id);
    const nomeInsumo = (id) => (todos.find((x) => x.id === id) || {}).nome || "outro insumo";
    setTroca({
      busca: "", alvo: null,
      linhas: [
        ...(pi || []).map((l) => ({ tabela: "prato_insumos", id: l.id, dono: l.prato_id, nomeDono: l.pratos?.nome || "prato", quantidade: Number(l.quantidade) || 0, texto: "" })),
        ...(rc || []).map((l) => ({ tabela: "insumo_composicao", id: l.id, dono: l.insumo_pai_id, nomeDono: `receita de ${nomeInsumo(l.insumo_pai_id)}`, quantidade: Number(l.quantidade) || 0, texto: "" })),
      ],
    });
  };
  const escolherAlvo = (a) => setTroca((t) => ({
    ...t, alvo: a,
    // sempre em branco: "1 l de Adicional de mel" é uma porção, não um litro de
    // mel — copiar a quantidade de hoje tiraria 1 litro de mel a cada venda
    linhas: t.linhas.map((l) => ({ ...l, texto: "" })),
  }));
  const candidatosTroca = useMemo(() => {
    if (!troca) return [];
    const t = chaveNome(troca.busca || "");
    const base = todos.filter((a) => a.id !== i.id);
    if (t.length < 2) return [...base].filter((a) => a.compras > 0).sort((x, y) => notaPar(y.nome, i.nome) - notaPar(x.nome, i.nome)).slice(0, 4);
    return base.filter((a) => chaveNome(a.nome).includes(t)).sort((x, y) => (y.compras > 0) - (x.compras > 0)).slice(0, 6);
  }, [troca, todos, i.id, i.nome]);
  // "0,03", "0.03" e "1.000,5" (com vírgula, o ponto é de milhar)
  const numero = (t) => { const x = String(t || "").trim(); return Number(x.includes(",") ? x.replace(/\./g, "").replace(",", ".") : x); };
  const trocaPronta = troca && troca.alvo && troca.linhas.length > 0 && troca.linhas.every((l) => numero(l.texto) > 0);

  const pedirExcluir = async () => {
    setJuntarCom(null); setBusca(null); setTroca(null);
    const { data } = await supabase.from("prato_insumos").select("pratos(nome)").eq("insumo_id", i.id);
    setFichas((data || []).map((x) => x.pratos?.nome).filter(Boolean));
  };
  const botaoJuntar = (a, k) => (
    <button key={a.id} disabled={travado} onClick={() => { setFichas(null); setTroca(null); setJuntarCom(a); }}
      style={estilo(k === 0 ? btnEscuro : btnClaro, travado)}>
      Juntar com {a.nome} · comprado {a.compras}×{a.unidade !== i.unidade ? ` · ${a.unidade}` : ""}
    </button>
  );

  return (
    <div style={{ ...linha, display: "block" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
        <NomeEditavel i={i} ocupado={travado} agir={agir} setAviso={setAviso} />
        {feito && <span style={{ background: "#E6F1FB", color: "#0C447C", borderRadius: 6, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>feito aqui</span>}
      </div>
      {ocupado === i.id ? <div style={{ fontSize: 12, color: CINZA, marginTop: 6 }}>Gravando…</div> : (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
          {feito ? (
            <span style={{ fontSize: 12, color: CINZA }}>tem receita: é feito na cozinha, não se compra</span>
          ) : (
            <>
              <span style={{ fontSize: 12, color: CINZA }}>
                {palpites.length === 0 ? "nenhum comprado parecido" : palpites.length === 1 ? "provável:" : "prováveis:"}
              </span>
              {palpites.map(botaoJuntar)}
              <button disabled={travado} style={estilo(btnClaro, travado)} onClick={() => { setFichas(null); setJuntarCom(null); setTroca(null); setBusca(busca === null ? "" : null); }}>outro produto…</button>
              <button disabled={travado} style={estilo({ ...btnClaro, borderColor: ESCURO }, travado)} onClick={abrirTroca}>Trocar na ficha…</button>
            </>
          )}
          <button disabled={travado} style={estilo(btnClaro, travado)} onClick={() => onManter(i)}>Manter</button>
          {!feito && <button disabled={travado} style={estilo({ ...btnClaro, color: "#A32D2D" }, travado)} onClick={pedirExcluir}>Excluir</button>}
        </div>
      )}
      {busca !== null && !feito && (
        <div style={{ marginTop: 8, background: "#FBF8F1", border: "1px solid #EFE9DA", borderRadius: 9, padding: "8px 10px", maxWidth: 620 }}>
          <input value={busca} autoFocus onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto comprado"
            style={{ width: "100%", boxSizing: "border-box", padding: "7px 9px", borderRadius: 7, border: "1px solid #E8E2D2", fontSize: 13, fontFamily: "inherit", marginBottom: 6 }} />
          {achados.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 0", fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{a.nome} <span style={{ color: CINZA }}>· {a.unidade} · comprado {a.compras}×</span></span>
              <button style={btnClaro} disabled={travado} onClick={() => { setBusca(null); setJuntarCom(a); }}>Juntar com este</button>
            </div>
          ))}
          {chaveNome(busca).length >= 2 && achados.length === 0 && <div style={{ fontSize: 12, color: CINZA }}>Nenhum produto comprado com esse nome.</div>}
        </div>
      )}
      {troca && !feito && (
        <div style={{ marginTop: 8, background: "#FBF8F1", border: "1px solid #C9C2AE", borderRadius: 10, padding: "10px 12px", maxWidth: 680 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: ESCURO, marginBottom: 6 }}>Trocar "{i.nome}" pelo que você compra</div>
          <input value={troca.busca} autoFocus onChange={(e) => setTroca({ ...troca, busca: e.target.value })} placeholder="Procurar o produto comprado (ex.: mel)"
            style={{ width: "100%", boxSizing: "border-box", padding: "7px 9px", borderRadius: 7, border: "1px solid #E8E2D2", fontSize: 13, fontFamily: "inherit", marginBottom: 4 }} />
          {candidatosTroca.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{a.nome} <span style={{ color: CINZA }}>· {a.unidade}{a.compras > 0 ? ` · comprado ${a.compras}×` : " · nunca comprado"}</span></span>
              {troca.alvo?.id === a.id
                ? <span style={{ ...btnEscuro, cursor: "default" }}>escolhido</span>
                : <button style={btnClaro} onClick={() => escolherAlvo(a)}>Escolher</button>}
            </div>
          ))}
          {chaveNome(troca.busca).length >= 2 && candidatosTroca.length === 0 && <div style={{ fontSize: 12, color: CINZA }}>Nenhum produto com esse nome.</div>}
          {troca.linhas.length === 0 && <div style={{ fontSize: 12, color: "#A32D2D", marginTop: 6 }}>Não achei "{i.nome}" em nenhuma ficha: use Excluir.</div>}
          {troca.alvo && troca.linhas.length > 0 && (
            <>
              <div style={{ borderTop: "1px solid #EFE9DA", marginTop: 8, paddingTop: 8, fontSize: 12, color: "#5C5A4E" }}>
                Quanto de <b>{troca.alvo.nome}</b> vai em cada ficha{troca.alvo.unidade !== i.unidade ? ` (em ${troca.alvo.unidade})` : ""}:
              </div>
              {troca.linhas.map((l, k) => (
                <div key={l.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 0", fontSize: 12.5, flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 180 }}>{l.nomeDono} <span style={{ color: CINZA }}>· hoje: {String(l.quantidade).replace(".", ",")} {i.unidade} de "{i.nome}"</span></span>
                  <input value={l.texto} inputMode="decimal" placeholder="0,03"
                    onChange={(e) => setTroca({ ...troca, linhas: troca.linhas.map((x, j) => (j === k ? { ...x, texto: e.target.value } : x)) })}
                    style={{ width: 90, padding: "6px 8px", borderRadius: 7, border: `1px solid ${numero(l.texto) > 0 ? "#C9C2AE" : "#E8A0A0"}`, fontSize: 13, fontFamily: "inherit", textAlign: "right" }} />
                  <span style={{ width: 28, color: CINZA }}>{troca.alvo.unidade}</span>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
                <button disabled={!trocaPronta || travado} style={estilo(btnEscuro, !trocaPronta || travado)}
                  onClick={() => { const t = troca; setTroca(null); onTrocar(i, t.alvo, t.linhas.map((l) => ({ ...l, nova: numero(l.texto) }))); }}>
                  Trocar e excluir "{i.nome}"
                </button>
                <button onClick={() => setTroca(null)} style={{ border: "none", background: "none", color: CINZA, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>cancelar</button>
              </div>
              <div style={{ fontSize: 11.5, color: CINZA, marginTop: 4 }}>
                {trocaPronta ? "Tem desfazer: as fichas voltam como estavam e o cadastro volta." : "Preencha a quantidade de cada ficha."}
              </div>
            </>
          )}
        </div>
      )}
      {juntarCom && (
        <ConfirmarJuntar origem={juntarCom} destino={i} ocupado={travado}
          onCancelar={() => setJuntarCom(null)} onNaoSao={() => setJuntarCom(null)} rotuloNaoSao="Não é o mesmo"
          onJuntar={() => { const a = juntarCom; setJuntarCom(null); onJuntar(a, i); }} />
      )}
      {fichas && (
        <div style={{ marginTop: 8, background: "#FCEBEB", border: "1px solid #F7C1C1", borderRadius: 10, padding: "10px 12px", color: "#791F1F", fontSize: 12.5, lineHeight: 1.6 }}>
          <b>Excluir "{i.nome}"?</b>{" "}
          {fichas.length
            ? <>Sai de {fichas.length} ficha{fichas.length > 1 ? "s" : ""}: {fichas.join(", ")}. A ficha fica sem esse item.</>
            : <>Não está em ficha de prato (só em receita de outro insumo).</>}
          {" "}Tem desfazer.
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button style={estilo({ ...btnEscuro, background: "#A32D2D", borderColor: "#A32D2D" }, travado)} disabled={travado}
              onClick={() => { setFichas(null); onExcluir(i); }}>Sim, excluir</button>
            <button style={{ border: "none", background: "none", color: "#791F1F", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }} onClick={() => setFichas(null)}>cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Nota de 0 a 1 para "o comprado A é o mesmo produto que o da ficha B".
// A conta de palavras (insumoParecido) mais as grafias que a nota troca
// ("CATCHUP" e "Ketchup"), e, para erro de digitação, quanto as letras batem.
const GRAFIAS = [
  [/\b(catchup|catshup|ketchup|kechup|ketchap)\b/g, "ketchup"],
  [/\b(mussarela|mucarela|muzzarela|mozzarela|mozarela|muzarela)\b/g, "mussarela"],
  [/\b(hamburguer|hamburger|hamburgue|hamb)\b/g, "hamburguer"],
  [/\b(maionese|maionse|mayonese)\b/g, "maionese"],
  [/\b(refri|refrigerante)\b/g, "refrigerante"],
  [/\b(filet|fillet|file)\b/g, "file"],
];
function grafia(n) {
  let t = chaveNome(n);
  GRAFIAS.forEach(([re, troca]) => { t = t.replace(re, troca); });
  return t;
}
function letras(t) {
  const s = t.replace(/\s+/g, "");
  const m = new Map();
  for (let k = 0; k < s.length - 1; k++) { const b = s.slice(k, k + 2); m.set(b, (m.get(b) || 0) + 1); }
  return { m, n: Math.max(0, s.length - 1) };
}
function notaPar(a, b) {
  const ga = grafia(a), gb = grafia(b);
  const palavrasJuntas = parecenca(ga, gb);
  const la = letras(ga), lb = letras(gb);
  let comum = 0;
  la.m.forEach((q, k) => { comum += Math.min(q, lb.m.get(k) || 0); });
  const dice = la.n + lb.n ? (2 * comum) / (la.n + lb.n) : 0;
  return Math.max(palavrasJuntas, dice >= 0.6 ? dice * 0.9 : 0);
}

// Nome com lápis: corrige o nome que veio errado da leitura da nota. O nome
// antigo vira apelido (a próxima nota com ele já cai aqui). Se o nome novo
// parece um produto que já existe, oferece juntar em vez de duplicar.
// "Ver a nota" mostra como o item chegou e abre o arquivo da nota.
function NomeEditavel({ i, sub, ocupado, agir, setAviso }) {
  const [editando, setEditando] = useState(false);
  const [novo, setNovo] = useState(i.nome);
  const [outro, setOutro] = useState(false);
  const [origens, setOrigens] = useState(null);
  const mudou = novo.trim() && chaveNome(novo) !== chaveNome(i.nome);
  const lista = useParecidos(editando && mudou ? novo : "", { excluir: i.id });
  const { registrar } = useContext(Historico);

  const buscarOrigens = async () => {
    if (origens) return origens;
    const { data } = await supabase.from("itens_documento_compra")
      .select("nome_lido, documentos_compra(fornecedor, data_documento, arquivo_path)")
      .eq("insumo_id", i.id).limit(30);
    const vistos = new Set();
    const lista = (data || []).map((x) => ({ nome: x.nome_lido, ...(x.documentos_compra || {}) }))
      .sort((a, b) => String(b.data_documento || "").localeCompare(String(a.data_documento || "")))
      .filter((x) => { const k = `${x.nome}|${x.data_documento}`; if (vistos.has(k)) return false; vistos.add(k); return true; })
      .slice(0, 3);
    setOrigens(lista);
    return lista;
  };
  const abrir = async (caminho) => {
    const aba = window.open("", "_blank"); // o Safari só abre aba no mesmo instante do clique
    const { data, error } = await supabase.storage.from("notas-fiscais").createSignedUrl(caminho, 3600);
    if (error || !data?.signedUrl) { if (aba) aba.close(); alert("Não consegui abrir a nota."); return; }
    if (aba) aba.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };
  const verNota = async () => {
    setEditando(true);
    await buscarOrigens();
  };

  const salvar = () => agir(i.id, async () => {
    const nome = novo.trim();
    const { error } = await supabase.from("insumos").update({ nome }).eq("id", i.id);
    if (error) {
      throw new Error(/23505|já existe|duplicate/i.test(`${error.code} ${error.message}`)
        ? `${error.message}. Use "Juntar com este" no aviso de parecidos.` : error.message);
    }
    const { error: e2 } = await supabase.from("insumo_sinonimos").insert({ nome_variante: i.nome, insumo_id: i.id });
    if (e2 && e2.code !== "23505") throw e2;
    const antigo = i.nome, apelidoNovo = !e2;
    setAviso(`"${antigo}" agora se chama "${nome}". O nome antigo virou apelido para as próximas notas.`);
    setEditando(false);
    registrar(`${antigo} agora se chama ${nome}`, async () => {
      // o apelido sai antes: ele tem o mesmo texto do nome que volta
      if (apelidoNovo) await supabase.from("insumo_sinonimos").delete().eq("insumo_id", i.id).eq("nome_variante", antigo);
      const { error: e3 } = await supabase.from("insumos").update({ nome: antigo }).eq("id", i.id);
      if (e3) throw e3;
    });
  });
  const [alvoJuntar, setAlvoJuntar] = useState(null); // confirmação do "Juntar com este"
  const juntar = (alvo) => agir(i.id, async () => {
    if (alvo.unidade !== i.unidade) throw new Error(`Unidades diferentes (${i.unidade} e ${alvo.unidade}): troque a unidade de um deles na aba Insumos antes de juntar.`);
    const { error } = await supabase.rpc("juntar_e_lembrar", { p_origem: i.id, p_destino: alvo.id });
    if (error) throw error;
    setAviso(`"${i.nome}" foi juntado em "${alvo.nome}".`);
    setEditando(false);
    registrar(`${i.nome} foi juntado em ${alvo.nome}`, null);
  });

  return (
    <div style={{ flex: editando ? "1 1 100%" : 1, minWidth: 200 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
        <Nome i={i} />
        <button title="Corrigir o nome" disabled={ocupado} onClick={() => { setEditando(!editando); setNovo(i.nome); setOutro(false); if (!editando) buscarOrigens(); }}
          style={{ border: "none", background: "none", padding: 2, cursor: "pointer", color: CINZA, display: "inline-flex" }}>
          <Pencil size={13} />
        </button>
      </div>
      <div style={{ fontSize: 11, color: CINZA }}>
        {sub}{sub && i.compras > 0 ? " · " : ""}
        {i.compras > 0 && <span onClick={verNota} style={{ color: "#185FA5", cursor: "pointer" }}>ver a nota ↗</span>}
      </div>
      {editando && (
        <div style={{ marginTop: 8, maxWidth: 560 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <input value={novo} autoFocus onChange={(e) => { setNovo(e.target.value); setOutro(false); }}
              onKeyDown={(e) => e.key === "Enter" && mudou && (!lista.length || outro) && salvar()}
              style={{ flex: 1, minWidth: 180, padding: "7px 9px", borderRadius: 8, border: "1px solid #C9C2AE", fontSize: 13.5, fontFamily: "inherit" }} />
            <button style={estilo(btnEscuro, ocupado || !mudou || (lista.length > 0 && !outro))}
              disabled={ocupado || !mudou || (lista.length > 0 && !outro)} onClick={salvar}>Salvar nome</button>
            <button style={btnClaro} onClick={() => setEditando(false)}>Cancelar</button>
          </div>
          {mudou && (
            <AvisoParecidos lista={lista} rotuloUsar="Juntar com este" confirmado={outro}
              onConfirmar={() => setOutro(true)} onUsar={(alvo) => setAlvoJuntar(alvo)} />
          )}
          {alvoJuntar && (
            <ConfirmarJuntar origem={i} destino={alvoJuntar} ocupado={!!ocupado}
              onCancelar={() => setAlvoJuntar(null)}
              onNaoSao={() => setAlvoJuntar(null)} rotuloNaoSao="Não é o mesmo"
              onJuntar={() => { const alvo = alvoJuntar; setAlvoJuntar(null); juntar(alvo); }} />
          )}
          <div style={{ background: "#F7F3E9", borderRadius: 9, padding: "8px 10px", marginTop: 6, fontSize: 12, color: "#5C5A4E", lineHeight: 1.6 }}>
            {i.compras === 0 ? "Nunca veio em nota: o nome é o do cadastro ou da ficha."
              : !origens ? "Buscando a nota…"
              : origens.length === 0 ? "Comprado pela compra manual (aba Compras), sem nota."
              : origens.map((o, k) => (
                <div key={k}>
                  Chegou na nota como <b>"{o.nome}"</b>{o.fornecedor ? ` · ${o.fornecedor}` : ""}{o.data_documento ? ` · ${dataBR(o.data_documento)}` : ""}
                  {o.arquivo_path && <> · <span onClick={() => abrir(o.arquivo_path)} style={{ color: "#185FA5", cursor: "pointer" }}>abrir a nota ↗</span></>}
                </div>
              ))}
            <div style={{ color: CINZA, marginTop: 2 }}>O nome antigo vira apelido: se a próxima nota ler "{i.nome}" de novo, ela já cai no nome corrigido.</div>
          </div>
        </div>
      )}
    </div>
  );
}

// Confirmação antes de juntar: diz o que passa de um para o outro e que
// não tem desfazer. Juntar apaga o cadastro de origem (juntar_insumos).
function ConfirmarJuntar({ origem, destino, ocupado, onJuntar, onNaoSao, onCancelar, rotuloNaoSao = "Não são" }) {
  const n = (v) => Number(v) || 0;
  const plural = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;
  const leva = [];
  if (n(origem.fichas) > 0) leva.push(`${plural(n(origem.fichas), "ficha técnica passa", "fichas técnicas passam")} a usar "${destino.nome}"`);
  if (n(origem.compras) > 0) leva.push(`${plural(n(origem.compras), "compra vai", "compras vão")} para "${destino.nome}", com o estoque e o histórico de preços`);
  return (
    <div onClick={(e) => e.stopPropagation()}
      style={{ width: "100%", marginTop: 8, background: "#FDF6EC", border: "1px solid #E8D48A", borderRadius: 10, padding: "10px 12px", color: "#5C4A0E" }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
        Juntar "{origem.nome}" em "{destino.nome}"?
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.7 }}>
        {leva.map((t, k) => <li key={k}>{t}</li>)}
        <li>"{origem.nome}" deixa de existir e vira apelido de "{destino.nome}": a próxima nota com esse nome entra como "{destino.nome}"</li>
        <li><b>Não tem botão de desfazer</b></li>
      </ul>
      <div style={{ fontSize: 12, marginTop: 8, lineHeight: 1.6 }}>
        Só junte se for <b>o mesmo produto</b> com outro nome. Se um é feito com o outro, ou é parecido mas diferente, não junte.
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button disabled={ocupado} onClick={onJuntar} style={estilo(btnEscuro, ocupado)}>Sim, é o mesmo produto: juntar</button>
        <button disabled={ocupado} onClick={onNaoSao} style={estilo(btnClaro, ocupado)}>{rotuloNaoSao}</button>
        <button onClick={onCancelar} style={{ border: "none", background: "none", color: CINZA, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>cancelar</button>
      </div>
    </div>
  );
}

function Nome({ i }) {
  return (
    <span style={{ fontSize: 13 }}>
      <b style={{ fontWeight: 700 }}>{i.nome}</b>{" "}
      <span style={{ color: CINZA, fontSize: 11.5 }}>
        {i.unidade}{i.compras > 0 ? ` · comprado ${i.compras}×` : " · nunca comprado"}{i.fichas > 0 ? ` · em ${i.fichas} ficha${i.fichas > 1 ? "s" : ""}` : ""}
      </span>
    </span>
  );
}
function Numero({ titulo, valor, sub }) {
  return (
    <div style={{ background: "#F7F3E9", borderRadius: 10, padding: "10px 12px" }}>
      <div style={{ fontSize: 12, color: "#5C5A4E" }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: ESCURO, fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      <div style={{ fontSize: 11, color: CINZA, lineHeight: 1.35 }}>{sub}</div>
    </div>
  );
}
function Vazio({ texto }) {
  return <div style={{ fontSize: 12.5, color: "#2F8F5B", marginTop: 8, display: "flex", gap: 6, alignItems: "center" }}><CheckCircle2 size={14} /> {texto}</div>;
}

const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const titulo = { fontSize: 15, fontWeight: 800, color: ESCURO };
const explica = { fontSize: 12, color: CINZA, marginTop: 2, lineHeight: 1.45 };
const linha = { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "9px 0", borderTop: "1px solid #EFE9DA", marginTop: 4 };
const aviso_ = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: 12, fontSize: 13, alignItems: "flex-start" };
const btnBase = { borderRadius: 8, padding: "6px 11px", fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
const btnEscuro = { ...btnBase, background: ESCURO, color: "#F3EFE3", border: "1px solid #22231F" };
const btnClaro = { ...btnBase, background: "#FFFFFF", color: ESCURO, border: "1px solid #E8E2D2" };
const btnBarra = { ...btnBase, background: "#F3EFE3", color: ESCURO, border: "1px solid #F3EFE3" };
const btnTipoDespesa = { border: "1px dashed #C9C2AE", borderRadius: 999, padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", background: "#FBF8F1", color: "#55534A" };
// botão travado tem que PARECER travado
function estilo(base, travado) { return travado ? { ...base, opacity: 0.4, cursor: "not-allowed" } : base; }

// ===== PrecosPlataformas.jsx =====
// PREÇO DE VENDA — Financeiro → Formação de preços (31/12/2026)
//
// Uma linha por produto: o preço do CardápioWeb e, para iFood, 99Food e
// Keeta, o preço SUGERIDO ao lado do preço de HOJE.
//
//   CardápioWeb — lido ao vivo do cardápio (ação "catalogo_precos" da
//                 função cardapioweb-proxy). Se a leitura falhar, a tela
//                 mostra o último preço guardado no painel e avisa.
//   Sugerido    — preço do CardápioWeb + o adicional do app, arredondado
//                 para cima até terminar em ,99. O adicional mora em
//                 precos_canais.acrescimo_pct.
//   Hoje        — o preço que está no app: o digitado à mão (precos_apps)
//                 ou o que chegou nos pedidos, o que for mais novo.
//   Ocultar     — tira o produto só desta tela (pratos.oculto_apps). Serve
//                 para o que a casa não vende em app.
//
// Nada aqui muda preço no CardápioWeb nem nos apps: é só conferência.
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Loader2, AlertTriangle, Search, RefreshCw, Check, X } from "lucide-react";
import { supabase, extrairErroFuncao } from "../lib/supabaseClient";

const APPS = [
  { chave: "ifood",  nome: "iFood",  padrao: 30 },
  { chave: "food99", nome: "99Food", padrao: 18 },
  { chave: "keeta",  nome: "Keeta",  padrao: 18 },
];
const DIAS_PEDIDOS = 60;   // até onde procurar o último pedido de cada produto
const DIAS_RECENTES = 15;  // janela do "preço que mais saiu"
const FILTROS = [
  { chave: "todos",  nome: "Todos" },
  { chave: "barato", nome: "Mais barato no app" },
  { chave: "falta",  nome: "Falta preço" },
  { chave: "ocultos", nome: "Ocultos" },
];

function brl(v) {
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function numeroBR(v) { return String(v).replace(".", ","); }
function semAcento(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
// "Combo Kong Uacari | Lanche + Batata" e "COMBO KONG UACARI" são o mesmo.
function chaveNome(nome) {
  return semAcento(String(nome || "").split("|")[0]).replace(/[^a-z0-9]+/g, "");
}
function lerNumero(txt) {
  const t = String(txt ?? "").replace(/[R$%\s]/g, "");
  if (!/^-?\d+([.,]\d+)*$/.test(t)) return null;
  const n = parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return isFinite(n) ? n : null;
}
function igual(a, b) { return Math.abs(a - b) < 0.005; }
function sugerir(base, pct) {
  return Math.ceil(base * (1 + pct / 100) - 0.001) - 0.01;
}
// Adicional, janta de funcionário e item simbólico não são produto de app.
function foraDaLista(p, base) {
  return /\b(adicional|extra)\b/.test(semAcento(p.nome))
    || semAcento(p.linha_produto).startsWith("janta")
    || (base !== null && base < 1);
}

export default function PrecosPlataformas({ pratos, onErro, onRecado }) {
  const [catalogo, setCatalogo] = useState(null);   // null = ainda não leu
  const [falhaCatalogo, setFalhaCatalogo] = useState("");
  const [lidoEm, setLidoEm] = useState(null);
  const [lendo, setLendo] = useState(true);
  const [pcts, setPcts] = useState(() => Object.fromEntries(APPS.map((a) => [a.chave, a.padrao])));
  const [textos, setTextos] = useState({});         // adicional sendo digitado
  const [pedidos, setPedidos] = useState({});       // `${prato}|${app}` -> { preco, em }
  const [comuns, setComuns] = useState({});         // `${chaveNome}|${app}` -> preço que mais saiu
  const [manuais, setManuais] = useState({});       // `${prato}|${app}` -> { preco, em }
  const [editando, setEditando] = useState(null);   // { chave, texto }
  const [gravando, setGravando] = useState("");
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [ocultos, setOcultos] = useState(() => new Set());
  const [faltaSql, setFaltaSql] = useState(false);  // coluna oculto_apps ainda não existe
  const [ocultando, setOcultando] = useState(false);

  const lerCatalogo = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("cardapioweb-proxy", {
      body: { acao: "catalogo_precos" },
    });
    const falha = error ? await extrairErroFuncao(error)
      : data?.error ? data.error
      : !(data?.itens || []).length ? "O CardápioWeb não devolveu nenhum item." : "";
    setFalhaCatalogo(falha);
    if (!falha) { setCatalogo(data.itens); setLidoEm(new Date()); }
  }, []);

  const lerApps = useCallback(async () => {
    const [rCanais, rPed, rComuns, rMan, rOcultos] = await Promise.all([
      supabase.from("precos_canais").select("canal, acrescimo_pct"),
      supabase.rpc("precos_apps_vendidos", { p_dias: DIAS_PEDIDOS }),
      supabase.rpc("precos_nos_apps", { p_dias: DIAS_RECENTES }),
      supabase.from("precos_apps").select("prato_id, canal, preco, atualizado_em"),
      supabase.from("pratos").select("id").eq("oculto_apps", true),
    ]);
    const erro = rCanais.error || rPed.error || rComuns.error || rMan.error;
    if (erro) onErro(erro.message);
    const semColuna = !!rOcultos.error && /oculto_apps/.test(rOcultos.error.message || "");
    setFaltaSql(semColuna);
    if (rOcultos.error && !semColuna) onErro(rOcultos.error.message);
    if (rOcultos.data) setOcultos(new Set(rOcultos.data.map((p) => p.id)));
    if (rCanais.data) {
      setPcts((atual) => {
        const novo = { ...atual };
        rCanais.data.forEach((c) => {
          if (c.canal in novo && c.acrescimo_pct !== null) novo[c.canal] = Number(c.acrescimo_pct);
        });
        return novo;
      });
    }
    if (rPed.data) {
      setPedidos(Object.fromEntries(rPed.data.map((l) =>
        [`${l.prato_id}|${l.canal}`, { preco: Math.round(Number(l.preco) * 100) / 100, em: l.vendido_em }])));
    }
    if (rComuns.data) {
      // Só vale como "preço normal" o que saiu 3 vezes ou mais e domina as vendas.
      const m = {};
      rComuns.data.forEach((l) => {
        const qtd = Number(l.vendidos) || 0, total = Number(l.total_vendidos) || 0;
        if (qtd >= 3 && qtd / total >= 0.6) m[`${chaveNome(l.nome)}|${l.canal}`] = Number(l.preco);
      });
      setComuns(m);
    }
    if (rMan.data) {
      setManuais(Object.fromEntries(rMan.data.map((l) =>
        [`${l.prato_id}|${l.canal}`, { preco: Number(l.preco), em: l.atualizado_em }])));
    }
  }, [onErro]);

  const atualizar = useCallback(async () => {
    setLendo(true);
    try { await Promise.all([lerCatalogo(), lerApps()]); }
    catch (e) { onErro(e.message || String(e)); }
    finally { setLendo(false); }
  }, [lerCatalogo, lerApps, onErro]);

  useEffect(() => { atualizar(); }, [atualizar]);

  // ---- gravar -------------------------------------------------------------
  // O campo digitado já vale na conta enquanto a pessoa escreve; o banco só
  // recebe quando ela sai do campo.
  const pctDe = (app) => {
    const n = textos[app] === undefined ? null : lerNumero(textos[app]);
    return n !== null && n >= -50 && n <= 300 ? n : pcts[app];
  };

  async function gravarPct(app) {
    const texto = textos[app.chave];
    if (texto === undefined) return;
    const n = lerNumero(texto);
    const limpar = () => setTextos((t) => { const x = { ...t }; delete x[app.chave]; return x; });
    if (n === null || n < -50 || n > 300) {
      limpar();
      onErro(`O adicional do ${app.nome} tem que ser um número entre -50 e 300.`);
      return;
    }
    if (n === pcts[app.chave]) { limpar(); return; }
    const { data, error } = await supabase.from("precos_canais")
      .update({ acrescimo_pct: n, atualizado_em: new Date().toISOString() })
      .eq("canal", app.chave).select("canal");
    limpar();
    if (error || !data?.length) {
      onErro(error?.message || `Não consegui gravar o adicional do ${app.nome}.`);
      return;
    }
    setPcts((p) => ({ ...p, [app.chave]: n }));
    onErro("");
    onRecado(`Adicional do ${app.nome} gravado em ${numeroBR(n)}%.`);
  }

  async function gravarPreco(pratoId, app) {
    const chave = `${pratoId}|${app}`;
    const texto = String(editando?.texto ?? "").trim();
    if (texto === "") {
      // Campo vazio apaga o digitado e volta a valer o dos pedidos.
      setEditando(null);
      if (!manuais[chave]) return;
      setGravando(chave);
      const { error } = await supabase.from("precos_apps").delete().eq("prato_id", pratoId).eq("canal", app);
      setGravando("");
      if (error) { onErro(error.message); return; }
      setManuais((m) => { const x = { ...m }; delete x[chave]; return x; });
      return;
    }
    const n = lerNumero(texto);
    if (n === null || n <= 0) { onErro("Digite o preço só com números, como 49,90."); return; }
    setGravando(chave);
    const em = new Date().toISOString();
    const { error } = await supabase.from("precos_apps")
      .upsert({ prato_id: pratoId, canal: app, preco: n, atualizado_em: em });
    setGravando("");
    if (error) { onErro(error.message); return; }
    setManuais((m) => ({ ...m, [chave]: { preco: n, em } }));
    setEditando(null);
    onErro("");
  }

  async function ocultar(ids, valor) {
    if (!ids.length) return;
    setOcultando(true);
    // Em blocos: a lista de ids vai no endereço, que tem tamanho máximo.
    for (let i = 0; i < ids.length; i += 50) {
      const bloco = ids.slice(i, i + 50);
      const { data, error } = await supabase.from("pratos")
        .update({ oculto_apps: valor }).in("id", bloco).select("id");
      if (error || !data?.length) {
        setOcultando(false);
        onErro(error?.message || "Não consegui gravar. Seu acesso pode não permitir mudar os produtos.");
        return;
      }
      const feitos = data.map((p) => p.id);
      setOcultos((atual) => {
        const novo = new Set(atual);
        feitos.forEach((id) => { if (valor) novo.add(id); else novo.delete(id); });
        return novo;
      });
    }
    setOcultando(false);
    onErro("");
  }

  // ---- montar as linhas ---------------------------------------------------
  const precoHoje = useCallback((prato, app) => {
    const k = `${prato.id}|${app}`;
    const man = manuais[k], ped = pedidos[k];
    if (man && (!ped || new Date(man.em) >= new Date(ped.em))) return { preco: man.preco, de: "digitado", em: man.em };
    if (!ped) return null;
    if (man && igual(man.preco, ped.preco)) return { preco: ped.preco, de: "pedido", em: ped.em };
    // Um pedido isolado pode vir com preço torto (item dobrado, promoção).
    const comum = comuns[`${chaveNome(prato.nome)}|${app}`];
    if (comum && !igual(comum, ped.preco)) return { preco: comum, de: "comum", em: ped.em };
    return { preco: ped.preco, de: "pedido", em: ped.em };
  }, [manuais, pedidos, comuns]);

  const { linhas, semCadastro } = useMemo(() => {
    const porId = new Map(), porNome = new Map();
    (catalogo || []).forEach((it) => {
      if (it.id != null) porId.set(String(it.id), it);
      const k = chaveNome(it.nome);
      // Nome repetido no cardápio não escolhe nenhum: seria chutar o preço.
      if (k) porNome.set(k, porNome.has(k) ? null : it);
    });
    const usados = new Set();
    const lista = [];
    for (const p of pratos) {
      let base = null;
      if (catalogo) {
        const it = (p.cardapioweb_item_id != null && porId.get(String(p.cardapioweb_item_id)))
          || porNome.get(chaveNome(p.nome)) || null;
        if (it) { base = Number(it.preco_efetivo) || null; usados.add(String(it.id)); }
      } else {
        base = Number(p.preco_venda) || null;
      }
      if (foraDaLista(p, base)) continue;
      const hoje = Object.fromEntries(APPS.map((a) => [a.chave, precoHoje(p, a.chave)]));
      const temApp = APPS.some((a) => hoje[a.chave]);
      if (base === null && !temApp) continue;   // não está no cardápio nem nos apps
      lista.push({
        ...p, base, hoje, temApp,
        barato: base !== null && APPS.some((a) => hoje[a.chave] && hoje[a.chave].preco < base - 0.005),
        // Falta = está em algum app e em outro não se sabe o preço. Produto que
        // nunca foi para app nenhum não está faltando nada.
        falta: temApp && APPS.some((a) => !hoje[a.chave]),
      });
    }
    const sobra = (catalogo || []).filter((it) =>
      !usados.has(String(it.id)) && !foraDaLista({ nome: it.nome }, Number(it.preco_efetivo) || 0));
    return { linhas: lista, semCadastro: sobra };
  }, [pratos, catalogo, precoHoje]);

  const grupos = useMemo(() => {
    const q = semAcento(busca).trim();
    const m = new Map();
    linhas
      .filter((l) => (!q || semAcento(l.nome).includes(q))
        && (filtro === "ocultos" ? ocultos.has(l.id)
          : !ocultos.has(l.id) && (filtro === "todos" || (filtro === "barato" ? l.barato : l.falta))))
      .forEach((l) => {
        const g = l.linha_produto || "Sem linha";
        if (!m.has(g)) m.set(g, []);
        m.get(g).push(l);
      });
    // Quem já vende em app vem primeiro; o resto do cardápio, embaixo.
    const ordem = (g) => (g === "Combos" ? 0 : g.startsWith("Hambúrguer") ? 1 : g === "Sem linha" ? 3 : 2);
    return Array.from(m.entries())
      .sort(([a], [b]) => ordem(a) - ordem(b) || a.localeCompare(b))
      .map(([g, itens]) => [g, itens.sort((a, b) => b.temApp - a.temApp || a.nome.localeCompare(b.nome))]);
  }, [linhas, busca, filtro, ocultos]);

  const baratos = linhas.filter((l) => l.barato && !ocultos.has(l.id));
  const qtdOcultos = linhas.filter((l) => ocultos.has(l.id)).length;
  const foraDosApps = linhas.filter((l) => !l.temApp && !ocultos.has(l.id));

  if (lendo && !lidoEm && !falhaCatalogo) {
    return <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#6B6558" }}>
      <Loader2 size={16} /> Lendo os preços do CardápioWeb e dos aplicativos…
    </div>;
  }

  const celulaHoje = (l, app) => {
    const k = `${l.id}|${app.chave}`;
    const h = l.hoje[app.chave];
    if (editando?.chave === k) {
      return (
        <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
          <input autoFocus value={editando.texto} inputMode="decimal" aria-label={`Preço de ${l.nome} no ${app.nome}`}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setEditando({ chave: k, texto: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") gravarPreco(l.id, app.chave);
              if (e.key === "Escape") setEditando(null);
            }}
            style={{ ...campo, width: 72, padding: "7px 8px", textAlign: "right" }} />
          <button onClick={() => gravarPreco(l.id, app.chave)} style={btnMini} aria-label="Gravar preço"><Check size={15} /></button>
          <button onClick={() => setEditando(null)} style={btnMini} aria-label="Cancelar"><X size={15} /></button>
        </span>
      );
    }
    const barato = h && l.base !== null && h.preco < l.base - 0.005;
    const dica = !h ? "Digitar o preço que está no app"
      : `${h.de === "digitado" ? "Digitado" : h.de === "comum" ? "Preço que mais saiu; último pedido" : "Do pedido"} em ${new Date(h.em).toLocaleDateString("pt-BR")}. Toque para corrigir.`;
    return (
      <button title={dica} disabled={gravando === k}
        onClick={() => setEditando({ chave: k, texto: h ? h.preco.toFixed(2).replace(".", ",") : "" })}
        style={{ ...btnPreco, opacity: gravando === k ? 0.5 : 1,
                 ...(!h ? { color: "#6B6558", fontWeight: 400, fontSize: 12.5, textDecoration: "underline" }
                   : barato ? { color: "#A3281F", fontWeight: 800 } : {}) }}>
        {h ? brl(h.preco) : "digitar preço"}
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, color: "#22231F" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Preço de venda dos produtos</div>
          <div style={{ fontSize: 13, color: "#6B6558", marginTop: 3 }}>
            {lidoEm ? `CardápioWeb lido hoje às ${lidoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. ` : ""}
            Em cada app, o preço sugerido fica ao lado do preço de hoje.
          </div>
        </div>
        <button onClick={atualizar} disabled={lendo}
          style={{ ...btnEscuro, display: "flex", alignItems: "center", gap: 7, opacity: lendo ? 0.6 : 1 }}>
          <RefreshCw size={15} /> {lendo ? "Lendo…" : "Atualizar do CardápioWeb"}
        </button>
      </div>

      {falhaCatalogo && (
        <div style={{ ...caixa, background: "#FBF3D9", borderColor: "#E8D48A", color: "#6A5A10", fontSize: 13, display: "flex", gap: 8 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>Não consegui ler o CardápioWeb agora. {catalogo ? "Os preços abaixo são da última leitura."
            : "A coluna CardápioWeb mostra o último preço guardado no painel, que pode estar velho."} Motivo: {falhaCatalogo}</div>
        </div>
      )}

      <div style={caixa}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>Adicional de cada plataforma</div>
        <div style={{ fontSize: 13, color: "#6B6558", margin: "3px 0 12px" }}>
          Digite a porcentagem. O preço sugerido é o do CardápioWeb mais esse adicional, terminando em ,99.
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          {APPS.map((a) => (
            <label key={a.chave} style={{ flex: "1 1 200px", display: "flex", alignItems: "center", justifyContent: "space-between",
              gap: 10, border: "1px solid #E8E2D2", borderRadius: 10, padding: "8px 12px", fontSize: 15, fontWeight: 700 }}>
              {a.nome}
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                +<input value={textos[a.chave] ?? numeroBR(pcts[a.chave])} inputMode="decimal"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => { const v = e.target.value; setTextos((t) => ({ ...t, [a.chave]: v })); }}
                  onBlur={() => gravarPct(a)}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  style={{ ...campo, width: 68, height: 44, textAlign: "center", fontSize: 16, fontWeight: 700,
                           background: "#FBF7EC", borderColor: "#C9A227" }} />%
              </span>
            </label>
          ))}
        </div>
      </div>

      {baratos.length > 0 && (
        <div style={{ ...caixa, background: "#FBEAE6", borderColor: "#EBC4BB", color: "#5F1C15", fontSize: 13.5, lineHeight: 1.5 }}>
          <b>Mais barato no app do que no CardápioWeb:</b>{" "}
          {baratos.slice(0, 4).map((l) => l.nome.split("|")[0].trim()).join(", ")}
          {baratos.length > 4 ? ` e mais ${baratos.length - 4}.` : "."}
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 220px" }}>
          <Search size={15} color="#6B6558" style={{ position: "absolute", left: 12, top: 15 }} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto" aria-label="Buscar produto"
            style={{ ...campo, width: "100%", height: 44, paddingLeft: 34, fontSize: 14 }} />
        </div>
        {FILTROS.map((f) => (
          <button key={f.chave} onClick={() => setFiltro(f.chave)} aria-pressed={filtro === f.chave}
            style={{ ...btnFiltro, ...(filtro === f.chave ? { background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" } : {}) }}>
            {f.nome}{f.chave === "ocultos" ? ` (${qtdOcultos})` : ""}
          </button>
        ))}
      </div>

      {faltaSql && (
        <div style={{ ...caixa, background: "#FBF3D9", borderColor: "#E8D48A", color: "#6A5A10", fontSize: 13 }}>
          Para usar o botão Ocultar, falta rodar a <b>migração 299</b> no Supabase.
        </div>
      )}
      {!faltaSql && filtro === "todos" && !busca && foraDosApps.length > 0 && (
        <div style={{ ...caixa, background: "#FBF7EC", padding: "10px 14px", display: "flex", flexWrap: "wrap", alignItems: "center",
                      justifyContent: "space-between", gap: 10, fontSize: 13.5 }}>
          <span>{foraDosApps.length === 1 ? "1 produto não tem preço em nenhum app."
            : `${foraDosApps.length} produtos não têm preço em nenhum app.`}</span>
          <button onClick={() => ocultar(foraDosApps.map((l) => l.id), true)} disabled={ocultando}
            style={{ ...btnFiltro, borderRadius: 9, borderColor: "#22231F", fontWeight: 700, opacity: ocultando ? 0.6 : 1 }}>
            {ocultando ? "Ocultando…" : foraDosApps.length === 1 ? "Ocultar" : "Ocultar todos eles"}
          </button>
        </div>
      )}

      {grupos.length === 0 && (
        <div style={{ ...caixa, fontSize: 13, color: "#6B6558" }}>{filtro === "ocultos" && !busca ? "Nenhum produto oculto." : "Nenhum produto com esse filtro."}</div>
      )}

      {grupos.map(([nome, itens]) => (
        <div key={nome}>
          <div style={{ fontSize: 15, fontWeight: 800, margin: "6px 0 8px" }}>{nome}</div>
          <div style={{ overflowX: "auto", background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12 }}>
            <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", minWidth: 878, tableLayout: "fixed",
                            fontSize: 14, fontVariantNumeric: "tabular-nums" }}>
              <thead>
                <tr>
                  <th style={{ ...th, ...fixa, width: "18%" }}>Produto</th>
                  <th style={{ ...th, width: "10%" }}>CardápioWeb</th>
                  {APPS.map((a) => (
                    <React.Fragment key={a.chave}>
                      <th style={{ ...th, ...sug, width: "9.6%" }}>{a.nome}<br />sugerido</th>
                      <th style={{ ...th, width: "11%" }}>{a.nome}<br />hoje</th>
                    </React.Fragment>
                  ))}
                  {!faltaSql && <th style={{ ...th, width: "10%" }} aria-label="Ocultar" />}
                </tr>
              </thead>
              <tbody>
                {itens.map((l) => (
                  <tr key={l.id}>
                    <th scope="row" style={{ ...td, ...fixa, fontWeight: 700 }}>{l.nome.split("|")[0].trim()}</th>
                    <td style={{ ...td, fontWeight: 800 }}>
                      {l.base === null ? <span style={{ fontWeight: 400, fontSize: 12, color: "#6B6558" }}>não achei lá</span> : brl(l.base)}
                    </td>
                    {APPS.map((a) => (
                      <React.Fragment key={a.chave}>
                        <td style={{ ...td, ...sug }}>{l.base === null ? "—" : brl(sugerir(l.base, pctDe(a.chave)))}</td>
                        <td style={{ ...td, padding: "4px 3px" }}>{celulaHoje(l, a)}</td>
                      </React.Fragment>
                    ))}
                    {!faltaSql && (
                      <td style={{ ...td, padding: "4px 8px 4px 2px" }}>
                        <button onClick={() => ocultar([l.id], !ocultos.has(l.id))} disabled={ocultando}
                          aria-label={`${ocultos.has(l.id) ? "Mostrar" : "Ocultar"} ${l.nome}`}
                          style={{ minHeight: 36, padding: "0 9px", border: "1px solid #E8E2D2", borderRadius: 8, background: "#F6F1E7",
                                   color: "#22231F", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                          {ocultos.has(l.id) ? "Mostrar" : "Ocultar"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div style={{ fontSize: 12.5, lineHeight: 1.6, color: "#6B6558" }}>
        O preço de hoje no iFood, 99Food e Keeta vem dos pedidos dos últimos {DIAS_PEDIDOS} dias ou do que você digitou, o que for
        mais novo. Toque no preço para corrigir; deixe vazio para voltar ao dos pedidos. O sugerido é só uma conta: o preço no app
        você muda no próprio app. Ocultar tira o produto só desta tela.
        {semCadastro.length > 0 && (
          <> {semCadastro.length} {semCadastro.length === 1 ? "item do CardápioWeb ainda não está" : "itens do CardápioWeb ainda não estão"} no
            painel; para trazer, use "Importar do CardápioWeb" na aba Tabela de preços.</>
        )}
      </div>
    </div>
  );
}

// ---- estilos ------------------------------------------------------------
const caixa = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 14 };
const campo = { boxSizing: "border-box", padding: "8px 10px", borderRadius: 9, border: "1px solid #E8E2D2", background: "#FFFFFF",
                color: "#22231F", fontFamily: "inherit", fontSize: 14 };
const btnEscuro = { minHeight: 44, padding: "0 16px", border: "none", borderRadius: 9, background: "#22231F", color: "#F3EFE3",
                    fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
const btnFiltro = { minHeight: 44, padding: "0 14px", border: "1px solid #E8E2D2", borderRadius: 22, background: "#FFFFFF",
                    color: "#22231F", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
const btnPreco = { minHeight: 36, padding: "0 6px", border: "none", background: "transparent", color: "#22231F", fontSize: 14,
                   fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
const btnMini = { width: 30, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
                  border: "1px solid #E8E2D2", borderRadius: 8, background: "#F6F1E7", color: "#22231F", cursor: "pointer", flexShrink: 0 };
const th = { padding: "10px 9px", textAlign: "right", fontSize: 12, fontWeight: 700, color: "#6B6558", background: "#FFFFFF", lineHeight: 1.35 };
const td = { padding: "9px", textAlign: "right", borderTop: "1px solid #F0EBDD", whiteSpace: "nowrap" };
const sug = { background: "#FBF7EC", borderLeft: "1px solid #E8E2D2" };
const fixa = { position: "sticky", left: 0, zIndex: 1, textAlign: "left", background: "#FFFFFF", whiteSpace: "normal", overflowWrap: "anywhere" };

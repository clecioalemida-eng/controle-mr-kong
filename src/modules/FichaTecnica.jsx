// ===== src/modules/FichaTecnica.jsx =====
//
// Módulo "Ficha Técnica": as fichas desenhadas (as mesmas impressas na
// cozinha) para a equipe consultar no tablet ou no celular.
//
// Não confundir com Supply Chain › Fichas técnicas, que é a ficha de CUSTO
// (insumos e quantidades para o estoque e o preço). Aqui é a ficha de
// MONTAGEM e PREPARO, para quem está na chapa e na cozinha.
//
// As imagens de fábrica ficam no próprio site:
//   public/fichas/<slug>.jpg       (ficha inteira)
//   public/fichas/mini/<slug>.jpg  (miniatura da lista)
// Quando a gestão troca uma ficha por esta tela, a imagem nova vai para o
// Storage (bucket "fichas") e a coluna `arquivo` passa a apontar para ela.
//
// Permissão: chave "fichas" (migração 293). "ver" consulta; "editar" troca.
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { ChevronLeft, Loader2, Search, ZoomIn, ZoomOut, Printer, FileText, Upload } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { podeEditar } from "../lib/permissoes";

const ABAS = [
  { chave: "lanches", nome: "Lanches", icone: "🍔" },
  { chave: "molhos", nome: "Molhos e preparos", icone: "🥫" },
  { chave: "sobremesas", nome: "Sobremesas e bebidas", icone: "🍨" },
  { chave: "delivery", nome: "Delivery", icone: "🛵" },
];

// Ordem dos grupos dentro de cada aba.
const ORDEM_GRUPOS = ["Linha Gourmet", "Linha Tradicional", "Placas de montagem", "Molhos", "Preparos", "Sobremesas", "Bebidas", "Delivery"];

function semAcento(t) {
  return (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Endereço da imagem: a de fábrica (no site) ou a trocada (no Storage).
function enderecoFabrica(f, mini) {
  const v = encodeURIComponent(f.atualizado_em || "");
  return `/fichas/${mini ? "mini/" : ""}${f.slug}.jpg?v=${v}`;
}

export default function FichaTecnica({ permissoes, onVoltar, abaInicial, subInicial, onAba }) {
  const [fichas, setFichas] = useState(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState(ABAS.some((a) => a.chave === abaInicial) ? abaInicial : "lanches");
  const [aberta, setAberta] = useState(subInicial || null);
  const [busca, setBusca] = useState("");
  const [urlsTrocadas, setUrlsTrocadas] = useState({});
  const editar = podeEditar(permissoes, "fichas");

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from("fichas_visuais")
      .select("slug, nome, categoria, grupo, ordem, largura, altura, arquivo, original_url, atualizado_em")
      .order("ordem");
    if (error) { setErro("Não deu para abrir as fichas. Confira a internet e tente de novo."); setFichas([]); return; }
    setFichas(data || []);
    // As fichas trocadas pela tela ficam num bucket privado: pede um link
    // que vale por 1 hora para cada uma.
    const trocadas = (data || []).filter((f) => f.arquivo);
    const mapa = {};
    await Promise.all(trocadas.map(async (f) => {
      const { data: s } = await supabase.storage.from("fichas").createSignedUrl(f.arquivo, 3600);
      if (s?.signedUrl) mapa[f.slug] = s.signedUrl;
    }));
    setUrlsTrocadas(mapa);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  // Mantém a URL do painel: #fichas/<aba>/<ficha>
  useEffect(() => { if (onAba) onAba(aba, aberta); }, [aba, aberta, onAba]);

  const url = useCallback((f, mini) => (f.arquivo ? urlsTrocadas[f.slug] || "" : enderecoFabrica(f, mini)), [urlsTrocadas]);

  const contagem = useMemo(() => {
    const c = {};
    (fichas || []).forEach((f) => { c[f.categoria] = (c[f.categoria] || 0) + 1; });
    return c;
  }, [fichas]);

  const grupos = useMemo(() => {
    const termo = semAcento(busca.trim());
    const lista = (fichas || []).filter((f) => (termo ? semAcento(f.nome).includes(termo) : f.categoria === aba));
    const porGrupo = {};
    lista.forEach((f) => { (porGrupo[f.grupo] = porGrupo[f.grupo] || []).push(f); });
    return Object.entries(porGrupo).sort((a, b) => {
      const ia = ORDEM_GRUPOS.indexOf(a[0]); const ib = ORDEM_GRUPOS.indexOf(b[0]);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }, [fichas, aba, busca]);

  const ficha = (fichas || []).find((f) => f.slug === aberta);

  if (ficha) {
    return <FichaAberta ficha={ficha} src={url(ficha, false)} editar={editar} onFechar={() => setAberta(null)} onTrocada={carregar} />;
  }

  return (
    <div style={pagina}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
          <button onClick={onVoltar} aria-label="Voltar" style={botaoIcone}><ChevronLeft size={18} /></button>
          <h1 style={{ margin: 0, fontSize: 26 }}>📋 Ficha Técnica</h1>
        </div>
        <p style={{ ...pequeno, margin: "0 0 14px" }}>Toque na ficha para abrir grande. São as mesmas fichas impressas na cozinha.</p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
          {ABAS.map((a) => (
            <button key={a.chave} onClick={() => { setAba(a.chave); setBusca(""); }}
              style={{ ...pilula, ...(aba === a.chave && !busca ? pilulaAtiva : {}) }}>
              {a.icone} {a.nome}{contagem[a.chave] ? ` (${contagem[a.chave]})` : ""}
            </button>
          ))}
          <label style={{ ...pilula, marginLeft: "auto", cursor: "text", minWidth: 220, fontWeight: 500 }}>
            <Search size={16} color="#6E6458" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar ficha…"
              style={{ border: 0, outline: 0, background: "transparent", fontSize: 15, fontFamily: "inherit", width: "100%" }} />
          </label>
        </div>

        {fichas === null && <p><Loader2 size={16} /> Abrindo as fichas…</p>}
        {erro && <div style={alerta}>{erro}</div>}
        {fichas && !erro && grupos.length === 0 && <p style={pequeno}>{busca ? "Nenhuma ficha com esse nome." : "Nenhuma ficha nesta aba ainda."}</p>}

        {grupos.map(([grupo, lista]) => (
          <section key={grupo} style={{ marginBottom: 18 }}>
            <h2 style={{ fontSize: 16, letterSpacing: 0.5, textTransform: "uppercase", margin: "0 0 8px" }}>{grupo}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
              {lista.map((f) => {
                const largo = (f.largura || 0) > (f.altura || 0);
                return (
                  <button key={f.slug} onClick={() => setAberta(f.slug)}
                    style={{ ...cartao, padding: 0, overflow: "hidden", cursor: "pointer", textAlign: "center", gridColumn: largo ? "span 2" : undefined, fontFamily: "inherit" }}>
                    <div style={{ height: 200, overflow: "hidden", background: "#F4EFE7" }}>
                      {url(f, true)
                        ? <img src={url(f, true)} alt={`Ficha ${f.nome}`} loading="lazy" style={{ width: "100%", height: largo ? "100%" : "auto", objectFit: largo ? "cover" : undefined, display: "block" }} />
                        : <Loader2 size={18} style={{ marginTop: 90 }} />}
                    </div>
                    <div style={{ padding: "8px 6px", fontWeight: 800, fontSize: 14, color: "#231A18" }}>{f.nome}</div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function FichaAberta({ ficha, src, editar, onFechar, onTrocada }) {
  const [zoom, setZoom] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");
  const largo = (ficha.largura || 0) > (ficha.altura || 0);

  const imprimir = () => {
    const w = window.open("", "_blank");
    if (!w) { setAviso("O navegador bloqueou a janela de impressão. Libere as janelas do painel e tente de novo."); return; }
    w.document.write(`<!doctype html><html><head><title>Ficha ${ficha.nome}</title><style>
      @page { size: A4 ${largo ? "landscape" : "portrait"}; margin: 0 }
      html, body { margin: 0; padding: 0 }
      img { width: 100%; height: 100vh; object-fit: contain; display: block }
    </style></head><body><img src="${src}" onload="setTimeout(function(){window.print()},300)"></body></html>`);
    w.document.close();
  };

  // A gestão troca a ficha: a imagem vai para o Storage e a linha aponta
  // para ela. A de fábrica continua no site, e pode voltar a qualquer hora.
  const trocar = async (e) => {
    const arq = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!arq) return;
    if (!/^image\/(jpeg|png|webp)$/.test(arq.type)) { setAviso("Mande uma imagem (JPG ou PNG) da ficha."); return; }
    setEnviando(true); setAviso("");
    try {
      const dim = await new Promise((ok) => {
        const img = new Image();
        img.onload = () => ok({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => ok({ w: null, h: null });
        img.src = URL.createObjectURL(arq);
      });
      const ext = arq.type === "image/png" ? "png" : arq.type === "image/webp" ? "webp" : "jpg";
      const caminho = `${ficha.slug}-${Date.now()}.${ext}`;
      const { error: e1 } = await supabase.storage.from("fichas").upload(caminho, arq, { contentType: arq.type, upsert: false });
      if (e1) throw e1;
      const { error: e2 } = await supabase.from("fichas_visuais")
        .update({ arquivo: caminho, largura: dim.w, altura: dim.h, atualizado_em: new Date().toISOString() })
        .eq("slug", ficha.slug);
      if (e2) throw e2;
      setAviso("Ficha trocada. A equipe já vê a nova.");
      onTrocada && onTrocada();
    } catch {
      setAviso("Não deu para trocar a ficha. Confira a internet e tente de novo.");
    } finally {
      setEnviando(false);
    }
  };

  const voltarFabrica = async () => {
    setEnviando(true); setAviso("");
    const { error } = await supabase.from("fichas_visuais")
      .update({ arquivo: null, atualizado_em: new Date().toISOString() }).eq("slug", ficha.slug);
    setEnviando(false);
    if (error) { setAviso("Não deu para voltar a ficha. Tente de novo."); return; }
    setAviso("Voltou a ficha original do painel.");
    onTrocada && onTrocada();
  };

  const data = ficha.atualizado_em ? new Date(ficha.atualizado_em).toLocaleDateString("pt-BR") : "";

  return (
    <div style={pagina}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <button onClick={onFechar} aria-label="Voltar para as fichas" style={botaoIcone}><ChevronLeft size={18} /></button>
          <div>
            <h1 style={{ margin: 0, fontSize: 24 }}>{ficha.nome}</h1>
            <div style={pequeno}>{ficha.grupo}{data ? ` · atualizada em ${data}` : ""}</div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ ...cartao, padding: 0, overflow: zoom ? "auto" : "hidden", flex: largo ? "1 1 100%" : "0 1 620px", maxHeight: zoom ? "80vh" : undefined }}>
            {src
              ? <img src={src} alt={`Ficha ${ficha.nome}`} onClick={() => setZoom(!zoom)}
                  style={{ display: "block", width: zoom ? (largo ? "200%" : "180%") : "100%", cursor: zoom ? "zoom-out" : "zoom-in" }} />
              : <p style={{ padding: 20 }}><Loader2 size={16} /> Abrindo a ficha…</p>}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: "1 1 260px", maxWidth: 340 }}>
            <button onClick={() => setZoom(!zoom)} style={{ ...botao, ...escuro }}>{zoom ? <ZoomOut size={16} /> : <ZoomIn size={16} />} {zoom ? "Diminuir" : "Ampliar"}</button>
            <button onClick={imprimir} disabled={!src} style={botao}><Printer size={16} /> Imprimir A4</button>
            {ficha.original_url && (
              <a href={ficha.original_url} target="_blank" rel="noreferrer" style={{ ...botao, textDecoration: "none" }}><FileText size={16} /> Ficha original da Impacto</a>
            )}
            {editar && (
              <div style={{ ...cartao, marginTop: 8 }}>
                <b>Trocar esta ficha</b>
                <p style={{ ...pequeno, margin: "4px 0 10px" }}>Mande a imagem nova (JPG ou PNG). A equipe passa a ver a nova na hora.</p>
                <label style={{ ...botao, opacity: enviando ? 0.6 : 1 }}>
                  {enviando ? <Loader2 size={16} /> : <Upload size={16} />} {enviando ? "Enviando…" : "Escolher imagem"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={trocar} disabled={enviando} style={{ display: "none" }} />
                </label>
                {ficha.arquivo && (
                  <button onClick={voltarFabrica} disabled={enviando} style={{ ...botao, marginTop: 8, width: "100%" }}>Voltar à ficha original do painel</button>
                )}
              </div>
            )}
            {!editar && (
              <div style={{ background: "#FFF8E1", border: "1px solid #FFC72C", borderRadius: 12, padding: 12, fontSize: 14 }}>
                🔒 Viu algo errado na ficha? Avise a gerente: só a gestão troca a ficha.
              </div>
            )}
            {aviso && <div role="status" style={{ ...cartao, fontWeight: 600 }}>{aviso}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

const escuro = { background: "#231A18", borderColor: "#231A18", color: "#FFFFFF" };
const pagina = { fontFamily: "'Inter', system-ui, sans-serif", fontSize: 15, lineHeight: 1.5, color: "#231A18", background: "#FBF6EC", padding: 20, minHeight: "100vh", boxSizing: "border-box" };
const cartao = { background: "#FFFFFF", border: "1px solid #E9DFCE", borderRadius: 12, padding: 14, boxSizing: "border-box" };
const pequeno = { fontSize: 13, color: "#6E6458" };
const alerta = { background: "#FDECEB", border: "1px solid #E9A9A5", color: "#7A1A16", borderRadius: 12, padding: "12px 14px", marginBottom: 12 };
const botao = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, padding: "0 14px", borderRadius: 8, borderWidth: 1, borderStyle: "solid", borderColor: "#E9DFCE", background: "#FFFFFF", color: "#231A18", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", boxSizing: "border-box" };
const botaoIcone = { ...botao, width: 44, padding: 0 };
const pilula = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "0 16px", borderRadius: 999, border: "2px solid #E9DFCE", background: "#FFFFFF", color: "#4A3F36", fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" };
const pilulaAtiva = { background: "#C8102E", borderColor: "#C8102E", color: "#FFFFFF" };

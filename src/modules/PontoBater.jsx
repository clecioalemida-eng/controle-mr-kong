// ===== src/modules/PontoBater.jsx =====
//
// A tela que fica aberta no tablet.
//
// camera → reconheceu → a pessoa confirma → registrado → volta sozinha.
// Não reconheceu? PIN de 4 números, e a foto fica para a gerente conferir.
//
// Quem decide quem é a pessoa, qual é a próxima batida e que horas são é o
// banco (migração 290). Esta tela só mostra.
import React, { useState, useEffect, useRef, useCallback } from "react";
import { ChevronLeft, Check, LogOut } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { nomeTreino } from "../lib/treinos";
import { qrSvg } from "../lib/qrcode";
import { prepararRosto, lerRosto, abrirCamera, tirarFoto, guardarFoto, flagrarPin } from "../lib/rosto";

const NOMES = { entrada: "Entrada", saida_intervalo: "Saída para o intervalo", volta: "Volta do intervalo", saida: "Saída" };
const ORDEM = ["entrada", "saida_intervalo", "volta", "saida"];
const CARGO = { garcom: "Garçom", interno: "Equipe interna", caixa: "Caixa", bar: "Bar", chapa: "Chapa", espeteiro: "Espeteiro", cozinha: "Cozinha", limpeza: "Limpeza", gerente: "Gerente" };
const MOTIVOS = {
  nao_reconhecido: "Não reconheci seu rosto. Tente de novo ou use o PIN.",
  pin_errado: "PIN errado. Tente de novo.",
  pin_bloqueado: "Muitas tentativas erradas. Espere 5 minutos ou chame a gerente.",
  agora_mesmo: "Você acabou de bater o ponto. Espere 1 minuto.",
  completo: "Você já fechou o ponto de hoje.",
  fora_de_ordem: "Essa batida já foi feita. Olhe para a câmera de novo.",
};
const DICAS = { sem_rosto: "Centralize o rosto", varios: "Uma pessoa por vez", longe: "Chegue mais perto", ok: "Reconhecendo…" };
const horas = (m) => (m == null ? "" : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`);

// sairDaConta: na conta do tablet não há tela anterior; o botão vira "Sair".
export default function PontoBater({ onSair, sairDaConta = false }) {
  const video = useRef(null);
  const [passo, setPasso] = useState("camera"); // camera | confirma | pin | feito
  const passoRef = useRef("camera");
  const irPara = useCallback((p) => { passoRef.current = p; setPasso(p); }, []);
  const [pronto, setPronto] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [dica, setDica] = useState("Abrindo a câmera…");
  const [pessoa, setPessoa] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [treino, setTreino] = useState(null); // { faltam, semana, token }
  const [pin, setPin] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [agora, setAgora] = useState(new Date());
  const prova = useRef({ descritor: null, pin: null, foto: null, visto: null }); // o que comprova quem é
  const esperarSair = useRef(0); // depois de uma batida, não relê o mesmo rosto na hora
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t); }, []);

  const recomecar = useCallback(() => {
    prova.current = { descritor: null, pin: null, foto: null, visto: null };
    esperarSair.current = Date.now() + 8000;
    setPessoa(null); setResultado(null); setTreino(null); setPin(""); setAviso(""); setOcupado(false);
    irPara("camera");
  }, [irPara]);

  // Câmera, biblioteca e tela sempre acesa.
  useEffect(() => {
    let vivo = true, fluxo = null, trava = null;
    const acender = async () => { try { trava = await navigator.wakeLock?.request("screen"); } catch { /* sem suporte */ } };
    const voltouVisivel = () => { if (document.visibilityState === "visible") acender(); };
    (async () => {
      try {
        setErro(""); setPronto(false);
        fluxo = await abrirCamera();
        if (!vivo) { fluxo.getTracks().forEach((t) => t.stop()); return; }
        // Câmera que cai (outro app pegou, tablet dormiu): avisa em vez de congelar.
        fluxo.getVideoTracks()[0].addEventListener("ended", () => { if (vivo) setErro("A câmera parou."); });
        video.current.srcObject = fluxo;
        await video.current.play();
        setDica("Preparando o reconhecimento…");
        await prepararRosto();
        if (!vivo) return;
        setPronto(true); setDica(DICAS.sem_rosto);
      } catch (e) { if (vivo) setErro(e.message || String(e)); }
    })();
    acender();
    document.addEventListener("visibilitychange", voltouVisivel);
    return () => {
      vivo = false;
      fluxo?.getTracks().forEach((t) => t.stop());
      trava?.release?.().catch(() => {});
      document.removeEventListener("visibilitychange", voltouVisivel);
    };
  }, [tentativa]);

  // Fica olhando enquanto está na tela da câmera.
  useEffect(() => {
    if (!pronto || passo !== "camera") return undefined;
    let vivo = true, relogio = null, falhas = 0;
    const olhar = async () => {
      if (!vivo) return;
      let pausa = 350;
      try {
        const r = await lerRosto(video.current);
        if (!vivo || passoRef.current !== "camera") return;
        if (r.situacao === "sem_rosto") { esperarSair.current = 0; falhas = 0; setAviso(""); }
        if (r.situacao === "ok" && Date.now() < esperarSair.current) {
          setDica("Pronto. Próxima pessoa");
        } else {
          setDica(DICAS[r.situacao]);
          if (r.situacao === "ok") {
            const foto = await tirarFoto(video.current);
            const { data, error } = await supabase.rpc("ponto_identificar", { p_descritor: r.descritor });
            if (!vivo || passoRef.current !== "camera") return;
            if (error) { setAviso("Sem conexão com o painel. Tentando de novo…"); pausa = 3000; }
            else if (data.ok) {
              prova.current = { descritor: r.descritor, pin: null, foto };
              setPessoa(data); setAviso(""); irPara("confirma");
              return;
            } else {
              falhas += 1; pausa = 900;
              setDica("Olhe de frente para a câmera");
              if (falhas >= 3) setAviso(MOTIVOS.nao_reconhecido);
            }
          }
        }
      } catch { pausa = 1500; }
      if (vivo) relogio = setTimeout(olhar, pausa);
    };
    olhar();
    return () => { vivo = false; clearTimeout(relogio); };
  }, [pronto, passo, irPara]);

  // Largou a tela no meio? Volta sozinha, para não bater por outra pessoa.
  useEffect(() => {
    if (passo === "camera" || ocupado) return undefined;
    const t = setTimeout(recomecar, passo === "feito" && !treino ? 6000 : 20000);
    return () => clearTimeout(t);
  }, [passo, pin, ocupado, treino, recomecar]);

  const tocarPin = async (n) => {
    if (ocupado) return;
    setAviso("");
    const novo = (pin + n).slice(0, 4);
    setPin(novo);
    if (novo.length < 4) return;
    setOcupado(true);
    // A câmera olha quem digitou; o banco compara com o dono do PIN.
    const [flagra, { data, error }] = await Promise.all([
      flagrarPin(video.current), supabase.rpc("ponto_identificar", { p_pin: novo }),
    ]);
    setOcupado(false); setPin("");
    if (passoRef.current !== "pin") return;
    if (error) { setAviso("Sem conexão com o painel. Tente de novo."); return; }
    if (!data.ok) { setAviso(MOTIVOS[data.motivo] || MOTIVOS.pin_errado); return; }
    prova.current = { ...flagra, pin: novo };
    setPessoa(data); irPara("confirma");
  };

  const registrar = async (tipo) => {
    if (ocupado) return;
    setOcupado(true); setAviso("");
    const foto = await guardarFoto(prova.current.foto);
    const { data, error } = await supabase.rpc("ponto_registrar", {
      p_pessoa: pessoa.pessoa_id, p_tipo: tipo, p_foto: foto,
      p_descritor: prova.current.descritor, p_pin: prova.current.pin, p_visto: prova.current.visto,
    });
    setOcupado(false);
    if (error) { setAviso("Não consegui registrar. Confira a internet e toque de novo."); return; }
    if (!data.ok) { setAviso(MOTIVOS[data.motivo] || "Não consegui registrar. Tente de novo."); return; }
    setResultado(data); irPara("feito");
    // Lembrete do treino (migrações 301 e 302): só depois da batida gravada, e sem
    // atrapalhar se a resposta falhar.
    const dono = pessoa.pessoa_id, desta = prova.current;
    supabase.rpc("treino_aviso_ponto", { p_pessoa: dono }).then(({ data: falta }) => {
      if (falta?.token && passoRef.current === "feito" && prova.current === desta) setTreino(falta);
    });
  };

  const primeiro = (pessoa?.nome || "").split(" ")[0];
  const relogio = agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  const data = agora.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });
  const textoFeito = !resultado ? "" : {
    entrada: `Bom trabalho, ${primeiro}!`,
    saida_intervalo: `Bom intervalo, ${primeiro}!`,
    volta: `Seu intervalo foi de ${horas(resultado.intervalo_min)}.`,
    saida: `Você trabalhou ${horas(resultado.trabalhado_min)}. Até a próxima!`,
  }[resultado.tipo];

  const partes = treino ? [...treino.faltam.map(nomeTreino), ...(treino.aula ? [treino.faltam.length ? "a aula do dia" : "Aula do dia"] : []), ...(treino.semana ? [treino.faltam.length || treino.aula ? "o treino da semana" : "Treino da semana"] : [])] : [];
  const oQueFalta = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}` : partes[0];

  return (
    <div className={`ponto-tela passo-${passo}`}>
      <style>{CSS}</style>
      <div className="ponto-camera">
        <div className="ponto-topo">
          {!sairDaConta && <button onClick={onSair} className="ponto-sair" aria-label="Sair da tela de ponto"><ChevronLeft size={22} /></button>}
          <span>{data}</span>
          {sairDaConta && <button onClick={onSair} className="ponto-sair ponto-sair-conta"><LogOut size={18} /> Sair</button>}
        </div>
        <div className={`ponto-oval ${passo === "confirma" || passo === "feito" ? "certo" : ""}`}>
          <video ref={video} playsInline muted autoPlay />
        </div>
        <div className="ponto-dica" aria-live="polite">
          {erro ? "Câmera indisponível" : passo === "camera" ? dica : passo === "pin" ? "Olhe para a câmera" : passo === "confirma" ? (prova.current.pin ? "PIN conferido" : "Rosto reconhecido") : "Batida registrada"}
        </div>
      </div>

      <div className="ponto-lado">
        {passo === "camera" && (
          <>
            <div>
              <h1 className="ponto-hora">{relogio}</h1>
              <div className="ponto-chamada">{erro ? "A câmera não abriu" : "Olhe para a câmera"}</div>
              <p>{erro || "Tire boné e óculos escuros. O ponto sai em poucos segundos."}</p>
              {aviso && <p className="ponto-aviso" role="alert">{aviso}</p>}
            </div>
            <div className="ponto-botoes">
              {erro && <button className="escuro" onClick={() => setTentativa((n) => n + 1)}>Abrir a câmera de novo</button>}
              <button className="claro" onClick={() => { setAviso(""); setPin(""); irPara("pin"); }}>Usar PIN</button>
            </div>
          </>
        )}

        {passo === "pin" && (
          <>
            <div>
              <h1>Digite seu PIN</h1>
              <div className="ponto-pin" aria-label={`${pin.length} de 4 números`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? "cheio" : ""} />)}</div>
              {aviso && <p className="ponto-aviso" role="alert">{aviso}</p>}
            </div>
            <div className="ponto-teclas">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <button key={n} onClick={() => tocarPin(n)}>{n}</button>)}
              <button className="palavra" onClick={recomecar}>Voltar</button>
              <button onClick={() => tocarPin("0")}>0</button>
              <button className="palavra" onClick={() => setPin(pin.slice(0, -1))}>Apagar</button>
            </div>
          </>
        )}

        {passo === "confirma" && pessoa && (
          <>
            <div>
              <h1>Oi, {primeiro}!</h1>
              <p>{CARGO[pessoa.papel] || ""}</p>
            </div>
            <div className="ponto-lista">
              {ORDEM.map((t) => (
                <div key={t} className={t === pessoa.proxima ? "vez" : ""}>
                  <span>{NOMES[t]}</span>
                  <span>{pessoa[t] || (t === pessoa.proxima ? relogio : pessoa.proxima ? "a bater" : "—")}</span>
                </div>
              ))}
            </div>
            <div className="ponto-botoes">
              {aviso && <p className="ponto-aviso" role="alert">{aviso}</p>}
              {pessoa.proxima ? (
                <button className="vermelho" disabled={ocupado} onClick={() => registrar(pessoa.proxima)}>
                  {ocupado ? "Registrando…" : `Registrar ${NOMES[pessoa.proxima].toLowerCase()}`}
                </button>
              ) : <p className="ponto-aviso">{MOTIVOS.completo} Algo errado? Fale com a gerente.</p>}
              {pessoa.proxima === "saida_intervalo" && (
                <button className="claro" disabled={ocupado} onClick={() => registrar("saida")}>Ir embora sem intervalo</button>
              )}
              <button className="texto" disabled={ocupado} onClick={recomecar}>{pessoa.proxima ? `Não sou ${primeiro}` : "Voltar"}</button>
            </div>
          </>
        )}

        {passo === "feito" && resultado && treino && (
          <>
            <div>
              <h1 className="ponto-feito"><Check size={30} strokeWidth={3} /> {NOMES[resultado.tipo]} registrada, {resultado[resultado.tipo]}</h1>
              {resultado.tipo !== "entrada" && <p>{textoFeito}</p>}
              <div className="ponto-treino" role="alert">
                <div>
                  <h2>{primeiro}, falta o seu treino</h2>
                  <p><b>{oQueFalta}</b></p>
                  <p>Aponte a câmera do celular para o código e faça hoje. {treino.faltam.length || treino.aula ? "Leva uns 10 minutos." : "São 3 perguntas."}</p>
                </div>
                <div className="ponto-qr" role="img" aria-label="Código para abrir o treino no celular" dangerouslySetInnerHTML={{ __html: qrSvg(`${window.location.origin}/#treino/${treino.token}`) }} />
              </div>
            </div>
            <div className="ponto-botoes"><button className="escuro" onClick={recomecar}>Entendi</button></div>
          </>
        )}

        {passo === "feito" && resultado && !treino && (
          <>
            <div>
              <span className="ponto-ok"><Check size={46} strokeWidth={3} /></span>
              <h1>{NOMES[resultado.tipo]} registrada</h1>
              <div className="ponto-hora">{resultado[resultado.tipo]}</div>
              <p>{textoFeito}</p>
            </div>
            <div className="ponto-botoes"><button className="escuro" onClick={recomecar}>Próxima pessoa</button></div>
          </>
        )}
      </div>
    </div>
  );
}

const CSS = `
.ponto-tela{position:fixed;inset:0;display:flex;background:#fff;color:#231A18;font-family:'Inter',system-ui,sans-serif;-webkit-user-select:none;user-select:none}
.ponto-tela *{box-sizing:border-box}
.ponto-tela h1{margin:0;font-size:clamp(28px,4.4vmax,46px);line-height:1.1;font-weight:800}
.ponto-tela p{margin:8px 0 0;font-size:18px;line-height:1.45;color:#5E514C}
.ponto-tela button{font-family:inherit;cursor:pointer}
.ponto-tela button:focus-visible{outline:3px solid #185FA5;outline-offset:2px}
.ponto-camera{flex:0 0 45%;background:#C72B2E;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:16px;padding:24px;min-height:0}
.ponto-topo{width:100%;display:flex;align-items:center;justify-content:space-between;font-size:17px;gap:12px}
.ponto-sair{width:44px;height:44px;border:0;border-radius:10px;background:#A32224;color:#fff;display:flex;align-items:center;justify-content:center}
.ponto-sair-conta{width:auto;padding:0 14px;gap:8px;font-size:16px;font-weight:700}
.ponto-oval{flex:0 1 auto;height:min(56vh,440px);aspect-ratio:3/4;border-radius:50%;overflow:hidden;border:6px solid #F3C770;background:#7E1B1D;min-height:0}
.ponto-oval.certo{border-color:#fff}
.ponto-oval video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1);display:block}
.ponto-dica{font-size:22px;font-weight:700;text-align:center;min-height:30px}
.ponto-lado{flex:1;min-width:0;padding:clamp(18px,3vmax,40px);display:flex;flex-direction:column;justify-content:space-between;gap:18px;overflow-y:auto}
.ponto-hora{font-size:clamp(52px,8.4vmax,88px)!important;line-height:1!important;font-weight:800;font-variant-numeric:tabular-nums}
.ponto-chamada{margin-top:12px;font-size:26px;font-weight:700}
.ponto-tela .ponto-aviso{color:#8E2420;font-weight:700}
.ponto-botoes{display:grid;gap:10px}
.ponto-botoes button{min-height:60px;border-radius:12px;border:0;font-size:19px;font-weight:700;padding:8px 14px}
.ponto-botoes .vermelho{background:#C72B2E;color:#fff;min-height:76px;font-size:23px}
.ponto-botoes .escuro{background:#231A18;color:#fff}
.ponto-botoes .claro{background:#fff;color:#231A18;border:2px solid #231A18}
.ponto-botoes .texto{background:none;color:#231A18;text-decoration:underline;min-height:48px}
.ponto-botoes button:disabled{opacity:.6}
.ponto-lista{display:grid;gap:8px}
.ponto-lista>div{display:flex;justify-content:space-between;gap:12px;align-items:center;min-height:52px;padding:0 16px;border-radius:10px;background:#F4EDE2;font-size:19px;font-weight:600;font-variant-numeric:tabular-nums}
.ponto-lista>.vez{background:#231A18;color:#fff}
.ponto-pin{display:flex;gap:16px;margin-top:20px}
.ponto-pin i{width:22px;height:22px;border-radius:50%;border:2px solid #231A18}
.ponto-pin .cheio{background:#231A18}
.ponto-teclas{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.ponto-teclas button{height:clamp(56px,10vh,84px);border:0;border-radius:12px;background:#F4EDE2;color:#231A18;font-size:26px;font-weight:700}
.ponto-teclas .palavra{font-size:18px}
.ponto-tela .ponto-feito{font-size:clamp(22px,2.8vmax,32px);display:flex;align-items:center;gap:10px;color:#1F6B45}
.ponto-treino{background:#FFC23D;border-radius:16px;padding:clamp(16px,2.4vmax,28px);margin-top:16px;display:flex;flex-wrap:wrap;gap:18px;align-items:center;justify-content:center}
.ponto-treino>div:first-child{flex:1 1 240px}
.ponto-treino h2{margin:0;font-size:clamp(26px,3.6vmax,38px);line-height:1.12;font-weight:800;color:#231A18}
.ponto-tela .ponto-treino p{color:#231A18;font-size:20px}
.ponto-qr{flex:0 0 auto;width:clamp(170px,24vmin,240px);line-height:0}
.ponto-qr svg{width:100%;height:auto;border-radius:10px}
.ponto-ok{width:76px;height:76px;border-radius:50%;background:#185FA5;color:#fff;display:flex;align-items:center;justify-content:center;margin-bottom:16px}
@media (orientation:portrait){
.ponto-tela{flex-direction:column}
.ponto-camera{flex:0 0 auto;padding:12px 16px;gap:8px}
.ponto-oval{height:min(27vh,340px)}
.ponto-dica{font-size:18px;min-height:24px}
.ponto-lado{padding:18px;gap:12px}
.passo-pin .ponto-oval,.passo-confirma .ponto-oval,.passo-feito .ponto-oval{height:min(15vh,240px)}
.passo-pin .ponto-teclas button{height:clamp(48px,8.5vh,92px)}
.passo-confirma .ponto-lista>div{min-height:46px}
.ponto-botoes .vermelho{font-size:20px;min-height:66px}
}
`;

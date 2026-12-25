// ===== src/lib/rosto.js =====
//
// Reconhecimento de rosto do módulo Ponto.
//
// Tudo roda no próprio tablet: a imagem vira uma lista de 128 números e só
// essa lista vai para o banco, que compara com os cadastros. Nenhum
// serviço de fora recebe a imagem, e não tem mensalidade.
//
// A biblioteca é pesada (uns 8 MB), por isso só é carregada quando alguém
// abre o Ponto. O resto do painel continua leve.
import detectorBin from "@vladmandic/face-api/model/tiny_face_detector_model.bin?url";
import detectorMapa from "@vladmandic/face-api/model/tiny_face_detector_model-weights_manifest.json";
import pontosBin from "@vladmandic/face-api/model/face_landmark_68_model.bin?url";
import pontosMapa from "@vladmandic/face-api/model/face_landmark_68_model-weights_manifest.json";
import rostoBin from "@vladmandic/face-api/model/face_recognition_model.bin?url";
import rostoMapa from "@vladmandic/face-api/model/face_recognition_model-weights_manifest.json";
import { supabase } from "./supabaseClient";

let carregando = null;

async function carregarRede(faceapi, rede, url, mapa) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("Não consegui baixar o reconhecimento de rosto. Confira a internet.");
  const pesos = faceapi.tf.io.decodeWeights(await resp.arrayBuffer(), mapa.flatMap((m) => m.weights));
  rede.loadFromWeightMap(pesos);
}

export function prepararRosto() {
  if (!carregando) {
    carregando = (async () => {
      const faceapi = await import("@vladmandic/face-api");
      // Placa de vídeo é bem mais rápido; sem ela, cai para o processador.
      try { await faceapi.tf.setBackend("webgl"); await faceapi.tf.ready(); }
      catch { await faceapi.tf.setBackend("cpu"); await faceapi.tf.ready(); }
      await Promise.all([
        carregarRede(faceapi, faceapi.nets.tinyFaceDetector, detectorBin, detectorMapa),
        carregarRede(faceapi, faceapi.nets.faceLandmark68Net, pontosBin, pontosMapa),
        carregarRede(faceapi, faceapi.nets.faceRecognitionNet, rostoBin, rostoMapa),
      ]);
      return faceapi;
    })().catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

// Procura rostos no vídeo. Devolve { situacao, descritor }.
// situacao: "sem_rosto" | "varios" | "longe" | "ok"
export async function lerRosto(video) {
  const faceapi = await prepararRosto();
  if (!video || !video.videoWidth) return { situacao: "sem_rosto" };
  const achados = await faceapi
    .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  if (achados.length === 0) return { situacao: "sem_rosto" };
  // Vale o rosto maior (o mais perto). Outro quase do mesmo tamanho confunde.
  const ordem = achados
    .map((a) => ({ a, area: a.detection.box.width * a.detection.box.height }))
    .sort((x, y) => y.area - x.area);
  if (ordem[1] && ordem[1].area > ordem[0].area * 0.6) return { situacao: "varios" };
  const caixa = ordem[0].a.detection.box;
  if (caixa.height < video.videoHeight * 0.28) return { situacao: "longe", descritor: Array.from(ordem[0].a.descriptor) };
  return { situacao: "ok", descritor: Array.from(ordem[0].a.descriptor) };
}

export async function abrirCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Este navegador não libera a câmera. Abra o painel no Chrome ou no Safari.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
  } catch (e) {
    if (e?.name === "NotAllowedError") throw new Error("A câmera está bloqueada. Libere a câmera para este site nas configurações do navegador e abra de novo.");
    if (e?.name === "NotFoundError") throw new Error("Não achei câmera neste aparelho.");
    throw new Error("Não consegui abrir a câmera. Feche outros aplicativos que usam a câmera e tente de novo.");
  }
}

// Foto pequena da batida, guardada para a gerente conferir.
export function tirarFoto(video) {
  return new Promise((ok) => {
    if (!video?.videoWidth) { ok(null); return; }
    const largura = 320;
    const tela = document.createElement("canvas");
    tela.width = largura;
    tela.height = Math.round((video.videoHeight / video.videoWidth) * largura);
    tela.getContext("2d").drawImage(video, 0, 0, tela.width, tela.height);
    tela.toBlob((b) => ok(b), "image/jpeg", 0.7);
  });
}

// Falhou o envio da foto? A batida sai mesmo assim, só que sem foto —
// ninguém pode ficar sem bater ponto porque a internet engasgou.
export async function guardarFoto(blob) {
  if (!blob) return null;
  const caminho = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("ponto-fotos").upload(caminho, blob, { contentType: "image/jpeg" });
  return error ? null : caminho;
}

// Na batida por PIN: tira a foto e lê quem está na frente, no mesmo
// instante. Tenta até 3 vezes, porque a pessoa está olhando para o teclado.
// Nunca trava a batida: se algo falhar, vai o que tiver.
export async function flagrarPin(video) {
  let foto = null, visto = "sem_camera";
  for (let i = 0; i < 3; i++) {
    try {
      if (!video?.videoWidth || !video.srcObject?.active) break;
      foto = await tirarFoto(video);
      const r = await Promise.race([lerRosto(video), new Promise((_, no) => setTimeout(() => no(new Error("demorou")), 6000))]);
      if (r.descritor) return { foto, descritor: r.descritor, visto: null };
      visto = r.situacao;
    } catch { if (foto) visto = "sem_rosto"; break; }
    await new Promise((ok) => setTimeout(ok, 300));
  }
  return { foto, descritor: null, visto };
}

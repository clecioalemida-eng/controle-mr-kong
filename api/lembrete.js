// ===== api/lembrete.js =====
//
// Devolve o lembrete da aula do dia em formato de agenda (.ics), para o
// celular abrir a tela "Adicionar evento". Usado no Meu treino.
//   /api/lembrete?h=16  → todo dia às 16h, de terça a domingo
//
// Não lê nem grava nada no banco e não leva dado de ninguém: o link do
// evento é o do painel, e a pessoa entra com o login dela.
const LINK = "https://controle-mr-kong.vercel.app/#meutreino";
const dois = (n) => String(n).padStart(2, "0");

export default function handler(req, res) {
  const texto = String((req.query && req.query.h) || "16");
  const h = Number(texto);
  if (!/^\d{1,2}$/.test(texto) || h > 23) { res.status(400).send("Hora inválida."); return; }

  // Hora de Brasília (UTC-3 o ano todo). Começa no próximo horário que não cai na segunda.
  const agora = new Date(Date.now() - 3 * 3600 * 1000);
  const d = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), h));
  if (d <= agora) d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 1) d.setUTCDate(d.getUTCDate() + 1);
  const dia = `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}`;
  const carimbo = new Date().toISOString().replace(/[-:]|\.\d+/g, "");

  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mr Kong//Meu treino//PT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:aula-do-dia-${dois(h)}@mrkong`, `DTSTAMP:${carimbo}`,
    `DTSTART:${dia}T${dois(h)}0000`, "DURATION:PT15M",
    "RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR,SA,SU",
    "SUMMARY:Aula do dia - Mr. Kong",
    `DESCRIPTION:Abra o Meu treino e faça a aula: ${LINK}`,
    `URL:${LINK}`, "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Aula do dia - Mr. Kong", "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  // A norma pede linha de até 75 bytes; a continuação começa com espaço.
  ].map((l) => l.replace(/(.{60})(?=.)/g, "$1\r\n ")).join("\r\n");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="aula-do-dia.ics"');
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(ics);
}

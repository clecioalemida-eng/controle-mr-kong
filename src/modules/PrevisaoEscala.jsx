// ===== PrevisaoEscala.jsx =====
// Gente e Gestão › Previsão de escala — feita pela gerente, aprovada pelo
// administrador.
//
// A gerente entra pelo link #gente/previsao (com o login dela) e monta a
// escala de hoje até 7 dias à frente. A tela ajuda:
//   - áreas descobertas (cobertura_minima, migração 215), em faixas das
//     17h às 03h, com sugestões que se aplicam com um toque
// Só isso: a orientação da lei (8 h, intervalo, horas da semana, hora
// extra, risco de vínculo, documentação) fica na Escala do dia, com os
// administradores — ver ConferenciaLegal, no fim deste arquivo. As
// sugestões continuam, por trás, sem propor mais de 8 h nem tirar intervalo.
// Depois ela envia para aprovação; o administrador aprova ou devolve com
// comentário. Aprovada, a Escala do dia já abre com essas pessoas e
// horários.
//
// Escala padrão (migração 241, EscalaPadrao.jsx): cada dia da semana tem um
// modelo. "Usar escala padrão" põe os registrados no horário do modelo e
// abre as vagas de diarista, só pela função; a gerente escolhe a pessoa de
// cada vaga e quem cobre cada intervalo. Com vaga aberta não dá pra enviar.
//
// Treinamentos (migração 292): quem não passou no treino da função da
// noite aparece marcado. Com a regra ligada em Treinamentos > Regras, essa
// pessoa só entra com liberação da noite, e o dia não é enviado sem isso.
//
// Registrado com horário na Jornada: quem decide é a Jornada (folga e
// horário). Mexer aqui grava lá — um lugar só. Os demais (freela,
// diarista, registrado sem horário) ficam em previsoes_escala, com horário
// e função do dia.
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, AlertTriangle, Send, Check, X, RotateCcw, Settings, Search, UserPlus } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import {
  contaNoite, planoDoDia, casaFechada, diaEspecial, avisosDaSemana,
  iso, lerData, somaDias, segundaDa, horas,
  EXTRA_UTIL, EXTRA_DOMINGO, ADICIONAL_FERIADO,
} from "./Jornada";
import DocumentosPessoa, { cpfValido } from "./DocumentosPessoa";
import { PainelPadrao, EditorPadrao } from "./EscalaPadrao";

// ---------------------------------------------------------------------------
// Regras — mude aqui
// ---------------------------------------------------------------------------
const DIAS_A_FRENTE = 7;               // de hoje até 7 dias depois
const MAX_DIA = 8 * 60;                // ninguém passa de 8 h de trabalho no dia
const INTERVALO_LONGA = 60;            // mais de 6 h: 1 h de intervalo
const INTERVALO_ACORDO = 30;           // com acordo individual (convenção cl. 34ª)
const INTERVALO_CURTA = 15;            // de 4 h a 6 h
const PICO_INI = 20 * 60, PICO_FIM = 23 * 60;
const NOITES_ATENCAO = 3;              // freela com 3 noites na semana: atenção
const NOITES_RISCO = 4;                // 4 ou mais: risco de vínculo
const EIXO_INI = 17 * 60, EIXO_FIM = 27 * 60;   // 17:00 às 03:00 (a casa abre às 17h)
const PASSO = 15;                      // minutos de cada fatia da conta de cobertura
const HORARIO_PADRAO = { entrada: "18:00", saida: "02:00" };

const PAPEL_LABEL = { garcom: "Garçom", interno: "Equipe interna", caixa: "Caixa", bar: "Bar", chapa: "Chapa", cozinha: "Cozinha", limpeza: "Limpeza", gerente: "Gerente", espeteiro: "Espeteiro" };
const PAPEIS = ["garcom", "caixa", "bar", "chapa", "espeteiro", "cozinha", "limpeza", "gerente"];
const VINCULO = { registrado: "registrado", diarista: "diarista", freela: "freela" };
const DIAS_SEM = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_LONGO = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const p2 = (n) => String(n).padStart(2, "0");
const br = (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
function hojeData() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function minutos(t) { if (!t) return null; const [h, m] = String(t).split(":").map(Number); return Number.isNaN(h) ? null : h * 60 + (m || 0); }
// Hora da noite: o que é antes do meio-dia é madrugada (+24 h).
function minNoite(t) { const m = minutos(t); return m == null ? null : (m < 12 * 60 ? m + 1440 : m); }
function hhmm(min) { return min == null ? "" : `${p2(Math.floor(min / 60) % 24)}:${p2(Math.round(min % 60))}`; }
// Busca sem acento e sem diferença de maiúscula: "joao" acha "João".
function semAcento(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function brl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function primeiroNome(n) { return String(n || "").split(" ")[0]; }
function jornadaAtiva(p) { return p?.tipo_contrato === "registrado" && !!p.jornada_entrada && !!p.jornada_saida; }
// Risco de vínculo só existe para quem não tem carteira.
function semCarteira(p) { return p?.tipo_contrato === "diarista" || p?.tipo_contrato === "freela"; }
function pendenciasDe(p) {
  const f = [];
  if (!p.documento_path) f.push("documento");
  if (!String(p.cpf || "").trim()) f.push("CPF");
  if (!String(p.telefone || "").trim()) f.push("telefone");
  if (!String(p.endereco || "").trim()) f.push("endereço");
  return f;
}

// ---------------------------------------------------------------------------
// Turnos de um dia: quem trabalha, em que função e horário
// ---------------------------------------------------------------------------
export function turnosDoDia(dia, pessoas, prev, ajustes, cal) {
  if (casaFechada(dia, cal)) return [];
  const lista = [];
  pessoas.forEach((p) => {
    if (jornadaAtiva(p)) {
      const plano = planoDoDia(p, dia, ajustes, cal);
      if (plano.folga || !plano.conta) return;
      const c = plano.conta;
      // Função hoje do registrado fica na própria linha da Jornada (migração 225).
      lista.push({ p, papel: plano.ajuste?.papel_no_dia || p.papel, origem: "jornada", e: c.e, s: c.s, i1: c.i1, i2: c.i2, trabalhado: c.trabalhado, intervalo: c.intervalo,
        horario: plano.horario });
      return;
    }
    const r = prev[`${p.id}|${dia}`];
    if (!r) return;
    const c = contaNoite({ entrada: r.entrada, intervaloInicio: r.intervalo_inicio, intervaloFim: r.intervalo_fim, saida: r.saida });
    lista.push(c
      ? { p, papel: r.papel_no_dia || p.papel, origem: "previsao", linha: r, e: c.e, s: c.s, i1: c.i1, i2: c.i2, trabalhado: c.trabalhado, intervalo: c.intervalo }
      : { p, papel: r.papel_no_dia || p.papel, origem: "previsao", linha: r, semHorario: true });
  });
  return lista;
}

// "Quem trabalha" separado por setor, na ordem da casa. Quem está marcado
// entra no setor da função do dia (diarista com "Função hoje" diferente
// do cadastro muda de setor); quem não está, no setor do cadastro.
// Dentro do setor, ordem alfabética (a lista já vem ordenada).
const ORDEM_SETORES = [
  { chave: "gerente", titulo: "Gerência" },
  { chave: "caixa", titulo: "Caixa" },
  { chave: "garcom", titulo: "Salão (garçons)" },
  { chave: "chapa", titulo: "Chapa" },
  { chave: "espeteiro", titulo: "Espeteiro" },
  { chave: "cozinha", titulo: "Cozinha" },
  { chave: "bar", titulo: "Bar" },
  { chave: "limpeza", titulo: "Limpeza" },
  { chave: "interno", titulo: "Equipe interna" },
];
function gruposPorSetor(lista, turnos) {
  const porSetor = {};
  lista.forEach((p) => {
    const turno = turnos.find((t) => t.p.id === p.id);
    const setor = String(turno?.papel || p.papel || "").trim() || "sem";
    (porSetor[setor] = porSetor[setor] || []).push({ p, turno });
  });
  const conhecidos = ORDEM_SETORES.map((s) => s.chave);
  const outros = Object.keys(porSetor).filter((k) => k !== "sem" && !conhecidos.includes(k)).sort();
  return [
    ...ORDEM_SETORES.filter((s) => porSetor[s.chave]),
    ...outros.map((k) => ({ chave: k, titulo: PAPEL_LABEL[k] || k })),
    ...(porSetor.sem ? [{ chave: "sem", titulo: "Sem setor" }] : []),
  ].map((s) => ({ ...s, itens: porSetor[s.chave] }));
}

function conta(t, regra) {
  const papeis = regra.papeis || [];
  if (!papeis.length) return true;
  if (papeis.includes("responsavel") && (t.papel === "gerente" || t.p.responde_pela_casa)) return true;
  return papeis.includes(t.papel);
}
function trabalhaNa(t, m) { return !t.semHorario && t.e <= m && m < t.s && !(t.i1 != null && t.i1 <= m && m < t.i2); }

// Faixas descobertas de uma regra num dia. `extra` permite testar um
// turno a mais ou trocado (para as sugestões).
export function faixasDaRegra(regra, turnos) {
  const ini = minNoite(regra.inicio);
  let fim = minNoite(regra.fim);
  if (fim <= ini) fim += 1440;
  const fatias = [];
  for (let m = ini; m < fim; m += PASSO) {
    const n = turnos.filter((t) => conta(t, regra) && trabalhaNa(t, m)).length;
    fatias.push({ m, n, nivel: n >= regra.minimo ? "ok" : n === 0 ? "vazio" : "baixo" });
  }
  const faixas = [];
  fatias.forEach((f) => {
    const ult = faixas[faixas.length - 1];
    if (ult && ult.nivel === f.nivel && ult.fim === f.m) { ult.fim = f.m + PASSO; ult.n = Math.min(ult.n, f.n); }
    else faixas.push({ ini: f.m, fim: f.m + PASSO, nivel: f.nivel, n: f.n });
  });
  return faixas;
}
// Hora extra que a previsão gera para um registrado numa semana (segunda
// a domingo), com os motivos. Feriado e dia da categoria contam à parte
// (+100% / dobro) e não entram de novo na conta do limite da semana.
export function extrasDaSemana(p, diasSemana, ajustes, cal) {
  const r = avisosDaSemana(p, diasSemana, ajustes, {}, cal);
  const limite = r.regime.semanal * 60;
  const paraLimite = r.total - r.minFeriado - r.minCategoria;
  const excesso = Math.max(0, paraLimite - limite);
  const minDomingo = r.planos
    .filter((x) => !x.folga && x.conta && lerData(x.dia).getDay() === 0 && !diaEspecial(x.dia, cal))
    .reduce((t, x) => t + x.conta.legal, 0);
  const extra100 = Math.min(excesso, minDomingo);
  const extra60 = excesso - extra100;
  const feriado = r.minFeriado + r.minCategoria;
  const motivos = [];
  if (r.folgas < r.regime.folgas) motivos.push(`${7 - r.folgas} noites (falta ${r.regime.folgas - r.folgas} folga)`);
  r.planos.forEach((x) => {
    const nomeDia = `${DIAS_SEM[lerData(x.dia).getDay()]} ${br(lerData(x.dia))}`;
    if (!x.folga && x.ajuste && !x.ajuste.folga && (x.ajuste.entrada || x.ajuste.saida)) motivos.push(`horário diferente na ${nomeDia}`);
    const esp = diaEspecial(x.dia, cal);
    if (!x.folga && x.conta && esp) motivos.push(`${esp.tipo === "dia_categoria" ? "dia da categoria" : "feriado"} ${nomeDia}`);
  });
  if (excesso > 0 && minDomingo > 0 && extra100 > 0) motivos.push("trabalha domingo");
  return {
    p, regime: r.regime, previsto: paraLimite, limite, excesso, extra60, extra100, feriado, motivos,
    temExtra: excesso > 0.5 || feriado > 0.5,
    valorHora: (Number(p.salario_base) || 0) / r.regime.divisor,
  };
}
export function valorDaExtra(x) {
  return (x.extra60 / 60) * x.valorHora * (1 + EXTRA_UTIL)
    + (x.extra100 / 60) * x.valorHora * (1 + EXTRA_DOMINGO)
    + (x.feriado / 60) * x.valorHora * ADICIONAL_FERIADO;
}

function regrasDoDia(dia, regras, cal) {
  if (casaFechada(dia, cal)) return [];
  const dow = lerData(dia).getDay();
  return regras.filter((r) => r.ativo !== false && (r.dias || []).includes(dow));
}

// Intervalo de 1 h para um turno, fora do pico se der.
function intervaloSugerido(e, s) {
  if (s - e <= 6 * 60) return null;
  const candidatos = [19 * 60, 18 * 60 + 30, 18 * 60, 23 * 60, 23 * 60 + 30, 17 * 60 + 30];
  const ok = candidatos.find((i) => i >= e + 90 && i + 60 <= s - 60);
  if (ok != null) return [ok, ok + 60];
  const meio = Math.round((e + (s - e) / 2) / 30) * 30;
  return [meio, meio + 60];
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------
export default function PrevisaoEscala() {
  const hoje = useMemo(() => hojeData(), []);
  const dias = useMemo(() => Array.from({ length: DIAS_A_FRENTE + 1 }, (_, i) => iso(somaDias(hoje, i))), [hoje]);
  const [diaSel, setDiaSel] = useState(dias[0]);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [mostrarConfig, setMostrarConfig] = useState(false);
  const [busca, setBusca] = useState("");
  const [mostrarOutros, setMostrarOutros] = useState(false);
  const [novaAberta, setNovaAberta] = useState(false);
  const [completarId, setCompletarId] = useState(null);
  const [mostrarPadrao, setMostrarPadrao] = useState(false);

  // Da segunda da semana de hoje até o domingo da semana do último dia:
  // é o que precisa para contar noites e horas da semana.
  const de = iso(segundaDa(hoje));
  const ate = iso(somaDias(segundaDa(lerData(dias[dias.length - 1])), 6));

  const carregar = useCallback(async () => {
    setErro("");
    const { data: usuario } = await supabase.auth.getUser();
    const [rp, rprev, rdias, raj, rcal, rcob, rpres, rperfil, rpad, rvag, rcobi, rtre] = await Promise.all([
      // Todo mundo: os ativos na lista, os outros em "Outras pessoas".
      supabase.from("pessoas").select("*").order("nome"),
      supabase.from("previsoes_escala").select("*").gte("dia", de).lte("dia", ate),
      supabase.from("previsoes_escala_dias").select("*").gte("dia", dias[0]).lte("dia", dias[dias.length - 1]),
      supabase.from("escala_jornada").select("*").gte("dia", de).lte("dia", ate),
      supabase.from("calendario_casa").select("*").gte("dia", de).lte("dia", ate),
      supabase.from("cobertura_minima").select("*").order("ordem"),
      supabase.from("presencas_diarias").select("pessoa_id, dia, papel_no_dia, hora_entrada, hora_saida")
        .gte("dia", iso(somaDias(hoje, -60))).lte("dia", ate),
      usuario?.user ? supabase.from("perfis").select("nome, is_admin").eq("id", usuario.user.id).maybeSingle() : Promise.resolve({ data: null }),
      // Escala padrão, vagas e quem cobre (migração 241).
      supabase.from("escala_padrao").select("*"),
      supabase.from("vagas_escala").select("*").gte("dia", dias[0]).lte("dia", dias[dias.length - 1]),
      supabase.from("coberturas_intervalo").select("*").gte("dia", dias[0]).lte("dia", dias[dias.length - 1]),
      // Sem a migração 292 vem erro, e a tela segue como antes.
      supabase.rpc("treino_escala", { p_de: dias[0], p_ate: dias[dias.length - 1] }),
    ]);
    const falta = [rprev, rcob].find((r) => r.error);
    if (rp.error) setErro(rp.error.message);
    else if (falta) setErro(/cobertura_minima|entrada|papel_no_dia/.test(falta.error.message)
      ? "Falta rodar a migração 215 no Supabase." : falta.error.message);
    else if (rpad.error || rvag.error || rcobi.error) setErro("Falta rodar a migração 241 no Supabase (escala padrão).");
    setDados({
      pessoas: (rp.data || []).filter((p) => p.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })),
      inativos: (rp.data || []).filter((p) => !p.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })),
      prev: Object.fromEntries((rprev.data || []).map((r) => [`${r.pessoa_id}|${r.dia}`, r])),
      status: Object.fromEntries((rdias.data || []).map((r) => [r.dia, r])),
      ajustes: Object.fromEntries((raj.data || []).map((a) => [`${a.pessoa_id}|${a.dia}`, a])),
      cal: Object.fromEntries((rcal.data || []).map((c) => [c.dia, c])),
      regras: rcob.data || [],
      presencas: rpres.data || [],
      eu: { nome: rperfil.data?.nome || "", admin: !!rperfil.data?.is_admin },
      padrao: rpad.data || [],
      vagas: rvag.data || [],
      coberturas: rcobi.data || [],
      treino: rtre.error || !rtre.data ? null : { ...rtre.data, aprovados: new Set(rtre.data.aprovados) },
    });
  }, [de, ate, dias, hoje]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!dados) return <div style={{ fontSize: 13, color: "#8A8778", display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={15} /> Carregando…</div>;

  const { pessoas, inativos, prev, status, ajustes, cal, regras, presencas, eu, padrao, vagas, coberturas, treino } = dados;
  const statusDe = (dia) => status[dia]?.status || "rascunho";
  // A previsão pode ser mexida até o próprio dia (a janela já começa hoje).
  // Mexer num dia enviado ou aprovado devolve o dia para rascunho: ele
  // precisa ser enviado e aprovado de novo.
  const podeEditar = () => true;
  const alteradaDepois = (dia) => statusDe(dia) === "rascunho" && !!status[dia]?.aprovado_em;
  const confirmarMudanca = (dia) => {
    const st0 = statusDe(dia);
    if (st0 !== "aprovada" && st0 !== "enviada") return true;
    return window.confirm(`${DIAS_LONGO[lerData(dia).getDay()]} ${br(lerData(dia))} já foi ${st0 === "aprovada" ? "aprovado" : "enviado para aprovação"}.\n\nSe mudar, o dia volta para aprovação — depois toque em "Enviar para aprovação" de novo. Continuar?`);
  };
  const voltarParaRascunho = async (dia) => {
    if (!["aprovada", "enviada"].includes(statusDe(dia))) return;
    await supabase.from("previsoes_escala_dias").upsert({ dia, status: "rascunho", fechada: false, atualizado_em: new Date().toISOString() }, { onConflict: "dia" });
  };

  // ----- treino da função da noite (migração 292) -----
  // null: função sem treino. Senão "ok", "liberado" ou "falta".
  const treinoDe = (p, papel, dia) => {
    if (!treino || !(treino.treinos || []).includes(papel)) return null;
    if (treino.aprovados.has(`${p.id}|${papel}`)) return { estado: "ok" };
    const motivo = treino.liberados[`${p.id}|${dia}`];
    return motivo ? { estado: "liberado", motivo } : { estado: "falta", exigir: !!treino.exigir };
  };
  const liberarTreino = async (p, dia) => {
    const motivo = window.prompt(`${primeiroNome(p.nome)} ainda não passou no treino.\n\nPara liberar só a noite de ${br(lerData(dia))}, escreva o motivo:`, "");
    if (motivo === null) return false;
    const { error } = await supabase.rpc("treino_liberar", { p_pessoa: p.id, p_dia: dia, p_motivo: motivo });
    if (error) { setErro(error.message); return false; }
    await carregar();
    return true;
  };

  // ----- análise de cada dia -----
  const analise = (dia) => {
    const turnos = turnosDoDia(dia, pessoas, prev, ajustes, cal);
    const rs = regrasDoDia(dia, regras, cal).map((r) => ({ regra: r, faixas: faixasDaRegra(r, turnos) }));
    const descobertas = rs.flatMap(({ regra, faixas }) => faixas.filter((f) => f.nivel !== "ok").map((f) => ({ regra, ...f })));
    // Aqui só o que é cobertura. Horas, intervalo, hora extra, vínculo e
    // documentação (o lado da lei) ficam na Escala do dia › Conferência
    // legal, com os administradores. "Sem horário" fica: sem horário não
    // dá para saber o que a pessoa cobre.
    const alertas = turnos.filter((t) => t.semHorario)
      .map((t) => ({ t, nivel: "medio", texto: `${primeiroNome(t.p.nome)}: sem horário — ponha a entrada e a saída` }));
    return { turnos, rs, descobertas, alertas };
  };

  const resumoDias = dias.map((d) => {
    const a = analise(d);
    const vagasAbertas = vagas.filter((v) => v.dia === d).length;
    return { dia: d, fechada: casaFechada(d, cal), vazio: a.turnos.length === 0 && !vagasAbertas, problemas: a.descobertas.length + vagasAbertas };
  });
  const atual = analise(diaSel);
  const esp = diaEspecial(diaSel, cal);

  // ----- gravações -----
  const gravarPrevisao = async (p, dia, campos) => {
    if (!confirmarMudanca(dia)) return false;
    setOcupado(true);
    const { error } = await supabase.from("previsoes_escala").upsert({ pessoa_id: p.id, dia, ...campos }, { onConflict: "pessoa_id,dia" });
    if (!error) await voltarParaRascunho(dia);
    setOcupado(false);
    if (error) { setErro(/papel_no_dia|entrada/.test(error.message) ? "Falta rodar a migração 215 no Supabase." : error.message); return false; }
    await carregar();
    return true;
  };
  // Marcar alguém de "Outras pessoas": volta para a equipe ativa (assim
  // aparece também na Escala do dia) e já entra na previsão do dia.
  const voltarParaEquipe = async (p) => {
    if (!window.confirm(`Voltar ${p.nome} para a equipe ativa e escalar em ${br(lerData(diaSel))}?`)) return;
    setOcupado(true);
    const { error } = await supabase.from("pessoas").update({ ativo: true }).eq("id", p.id);
    setOcupado(false);
    if (error) { setErro(error.message); return; }
    const ultima = presencas.filter((x) => x.pessoa_id === p.id && x.hora_entrada && x.hora_saida).sort((a, b) => (a.dia < b.dia ? 1 : -1))[0];
    await gravarPrevisao(p, diaSel, {
      entrada: ultima ? String(ultima.hora_entrada).slice(0, 5) : HORARIO_PADRAO.entrada,
      saida: ultima ? String(ultima.hora_saida).slice(0, 5) : HORARIO_PADRAO.saida,
    });
  };
  const tirarPrevisao = async (p, dia) => {
    if (!confirmarMudanca(dia)) return;
    setOcupado(true);
    const { error } = await supabase.from("previsoes_escala").delete().eq("pessoa_id", p.id).eq("dia", dia);
    if (!error) await voltarParaRascunho(dia);
    setOcupado(false);
    if (error) { setErro(error.message); return; }
    carregar();
  };
  // Registrado da Jornada: folga ou horário do dia vão para escala_jornada.
  const gravarJornada = async (p, dia, campos) => {
    if (!confirmarMudanca(dia)) return false;
    setOcupado(true);
    const atualLinha = ajustes[`${p.id}|${dia}`] || {};
    const linha = { ...atualLinha, pessoa_id: p.id, dia, atualizado_em: new Date().toISOString(), ...campos };
    delete linha.id;
    const vazio = !linha.folga && !linha.entrada && !linha.saida && !linha.intervalo_inicio && !linha.intervalo_fim && !linha.papel_no_dia;
    const { error } = vazio
      ? await supabase.from("escala_jornada").delete().eq("pessoa_id", p.id).eq("dia", dia)
      : await supabase.from("escala_jornada").upsert(linha, { onConflict: "pessoa_id,dia" });
    if (!error) await voltarParaRascunho(dia);
    setOcupado(false);
    if (error) { setErro(/papel_no_dia/.test(error.message) ? "Falta rodar a migração 225 no Supabase." : error.message); return false; }
    await carregar();
    return true;
  };
  const mudarHorario = (t, dia, h) => (t.origem === "jornada"
    ? gravarJornada(t.p, dia, { folga: false, entrada: h.entrada, intervalo_inicio: h.intervalo_inicio || null, intervalo_fim: h.intervalo_fim || null, saida: h.saida })
    : gravarPrevisao(t.p, dia, { entrada: h.entrada, intervalo_inicio: h.intervalo_inicio || null, intervalo_fim: h.intervalo_fim || null, saida: h.saida }));

  // ----- sugestões para as faixas descobertas -----
  const sugestoes = [];
  if (podeEditar(diaSel)) {
    const semana = iso(segundaDa(lerData(diaSel)));
    const diasSemana = [0, 1, 2, 3, 4, 5, 6].map((i) => iso(somaDias(lerData(semana), i)));
    const noitesDe = (p) => diasSemana.filter((d) => prev[`${p.id}|${d}`] || presencas.some((x) => x.pessoa_id === p.id && x.dia === d)).length;
    const experiencia = (p, papeis) => presencas.filter((x) => x.pessoa_id === p.id && papeis.includes(x.papel_no_dia || p.papel)).length;
    const jaSugeridos = new Set();
    atual.descobertas.slice(0, 6).forEach((f) => {
      const papeis = f.regra.papeis || [];
      const papelAlvo = papeis.find((x) => x !== "responsavel") || null;
      // a) Mudar um intervalo que cai na faixa.
      const noIntervalo = atual.turnos.find((t) => conta(t, f.regra) && t.i1 != null && t.i1 < f.fim && t.i2 > f.ini);
      if (noIntervalo) {
        const dur = noIntervalo.i2 - noIntervalo.i1;
        const opcoes = [-60, -90, -120, -30, 60, 90, 120].map((d) => noIntervalo.i1 + d)
          .filter((i) => i >= noIntervalo.e + 60 && i + dur <= noIntervalo.s - 60);
        const boa = opcoes.find((i) => {
          const trocado = atual.turnos.map((t) => (t === noIntervalo ? { ...t, i1: i, i2: i + dur } : t));
          return faixasDaRegra(f.regra, trocado).every((x) => x.nivel === "ok" || x.fim <= f.ini || x.ini >= f.fim);
        });
        if (boa != null) {
          sugestoes.push({
            chave: `int-${noIntervalo.p.id}-${f.ini}`,
            texto: `${primeiroNome(noIntervalo.p.nome)} fazer o intervalo das ${hhmm(boa)} às ${hhmm(boa + dur)} — cobre ${f.regra.area.toLowerCase()} das ${hhmm(f.ini)} às ${hhmm(f.fim)}.`,
            aplicar: () => mudarHorario(noIntervalo, diaSel, { entrada: hhmm(noIntervalo.e), saida: hhmm(noIntervalo.s), intervalo_inicio: hhmm(boa), intervalo_fim: hhmm(boa + dur) }),
          });
          return;
        }
      }
      // b) Antecipar quem já está escalado nessa função e entra depois.
      const depois = atual.turnos.find((t) => !t.semHorario && conta(t, f.regra) && t.e > f.ini && t.e <= f.fim + 60 && t.origem === "previsao");
      if (depois && !jaSugeridos.has(depois.p.id)) {
        const e = f.ini;
        const s = Math.min(depois.s, e + MAX_DIA + 60);
        const int = intervaloSugerido(e, s);
        const trab = s - e - (int ? 60 : 0);
        jaSugeridos.add(depois.p.id);
        sugestoes.push({
          chave: `ant-${depois.p.id}-${f.ini}`,
          texto: `${primeiroNome(depois.p.nome)} entrar às ${hhmm(e)} e sair às ${hhmm(s)}${int ? `, intervalo das ${hhmm(int[0])} às ${hhmm(int[1])}` : ""} — ${horas(trab)}.${s < depois.s ? ` Depois das ${hhmm(s)}, confira quem cobre.` : ""}`,
          aplicar: () => gravarPrevisao(depois.p, diaSel, { entrada: hhmm(e), saida: hhmm(s), intervalo_inicio: int ? hhmm(int[0]) : null, intervalo_fim: int ? hhmm(int[1]) : null }),
        });
        return;
      }
      // c) Chamar alguém de fora da escala do dia.
      if (!papelAlvo) return;
      const escalados = new Set(atual.turnos.map((t) => t.p.id));
      const candidatos = pessoas
        .filter((p) => !escalados.has(p.id) && !jornadaAtiva(p) && !jaSugeridos.has(p.id))
        .map((p) => ({ p, noites: noitesDe(p), exp: experiencia(p, papeis), mesmo: papeis.includes(p.papel) }))
        .filter((c) => c.mesmo || c.exp > 0)
        .sort((a, b) => (a.noites >= NOITES_RISCO) - (b.noites >= NOITES_RISCO) || a.noites - b.noites || b.exp - a.exp);
      const c = candidatos[0];
      if (!c) return;
      jaSugeridos.add(c.p.id);
      const e = f.ini;
      const fimRegra = (() => { let x = minNoite(f.regra.fim); const i = minNoite(f.regra.inicio); return x <= i ? x + 1440 : x; })();
      const s = Math.min(fimRegra, e + MAX_DIA + 60, Math.max(f.fim, e + 4 * 60));
      const int = intervaloSugerido(e, s);
      const trab = s - e - (int ? 60 : 0);
      sugestoes.push({
        chave: `cha-${c.p.id}-${f.ini}`,
        texto: `${primeiroNome(c.p.nome)} (${PAPEL_LABEL[c.p.papel] || c.p.papel}${c.mesmo ? "" : `, fez ${PAPEL_LABEL[papelAlvo]?.toLowerCase()} ${c.exp}x`}) das ${hhmm(e)} às ${hhmm(s)}${int ? `, intervalo das ${hhmm(int[0])} às ${hhmm(int[1])}` : ""} — ${horas(trab)} como ${PAPEL_LABEL[papelAlvo]?.toLowerCase()}.`,
        aplicar: () => gravarPrevisao(c.p, diaSel, { entrada: hhmm(e), saida: hhmm(s), intervalo_inicio: int ? hhmm(int[0]) : null, intervalo_fim: int ? hhmm(int[1]) : null, papel_no_dia: c.p.papel === papelAlvo ? null : papelAlvo }),
      });
    });
  }

  // ----- envio e aprovação -----
  const diasAbertos = dias.filter((d) => !casaFechada(d, cal));
  const enviadas = dias.filter((d) => statusDe(d) === "enviada");
  const devolvidas = dias.filter((d) => statusDe(d) === "devolvida");
  const paraEnviar = diasAbertos.filter((d) => ["rascunho", "devolvida"].includes(statusDe(d)));
  const totalAlertas = resumoDias.reduce((t, r) => t + r.problemas, 0);

  const enviar = async () => {
    if (!paraEnviar.length) return;
    const comVaga = paraEnviar.filter((d) => vagas.some((v) => v.dia === d));
    if (comVaga.length) {
      setErro(`Ainda tem vaga de diarista sem pessoa em ${comVaga.map((d) => `${DIAS_SEM[lerData(d).getDay()]} ${br(lerData(d))}`).join(", ")}. Escolha a pessoa ou tire a vaga antes de enviar.`);
      return;
    }
    // Pega também quem entrou pela escala padrão, por vaga ou por sugestão.
    const semTreino = treino?.exigir ? paraEnviar.flatMap((d) => turnosDoDia(d, pessoas, prev, ajustes, cal)
      .filter((t) => treinoDe(t.p, t.papel, d)?.estado === "falta").map((t) => `${primeiroNome(t.p.nome)} (${DIAS_SEM[lerData(d).getDay()]} ${br(lerData(d))})`)) : [];
    if (semTreino.length) {
      setErro(`Sem o treino da função: ${semTreino.join(", ")}. Mande o link em Treinamentos, ou toque em "Liberar só hoje" ao lado do nome.`);
      return;
    }
    const comentario = window.prompt(`Enviar a previsão de ${br(lerData(paraEnviar[0]))} a ${br(lerData(paraEnviar[paraEnviar.length - 1]))} para aprovação?${totalAlertas ? `\n\nAinda há ${totalAlertas} faixa(s) descoberta(s). Se quiser, explique:` : "\n\nComentário (opcional):"}`, "");
    if (comentario === null) return;
    setOcupado(true);
    const agora = new Date().toISOString();
    const { error } = await supabase.from("previsoes_escala_dias").upsert(paraEnviar.map((dia) => ({
      dia, status: "enviada", fechada: false, enviado_por: eu.nome || "gerente", enviado_em: agora,
      comentario_gerente: comentario.trim() || null, atualizado_em: agora,
    })), { onConflict: "dia" });
    setOcupado(false);
    if (error) { setErro(/status|enviado/.test(error.message) ? "Falta rodar a migração 215 no Supabase." : error.message); return; }
    carregar();
  };
  const decidir = async (aprovar) => {
    let comentario = null;
    if (!aprovar) {
      comentario = window.prompt("O que precisa mudar? (vai para a gerente)", "");
      if (comentario === null) return;
    }
    setOcupado(true);
    const agora = new Date().toISOString();
    const { error } = await supabase.from("previsoes_escala_dias").upsert(enviadas.map((dia) => ({
      dia, status: aprovar ? "aprovada" : "devolvida", fechada: aprovar,
      aprovado_por: eu.nome || "administrador", aprovado_em: agora, comentario_aprovacao: comentario, atualizado_em: agora,
    })), { onConflict: "dia" });
    // A hora extra não se aprova aqui: é na Escala do dia › Conferência legal.
    setOcupado(false);
    if (error) { setErro(error.message); return; }
    carregar();
  };
  const reabrir = async (dia) => {
    const { error } = await supabase.from("previsoes_escala_dias").upsert({ dia, status: "rascunho", fechada: false, atualizado_em: new Date().toISOString() }, { onConflict: "dia" });
    if (error) { setErro(error.message); return; }
    carregar();
  };

  const st = statusDe(diaSel);
  const editavel = podeEditar(diaSel);
  const pendentesAprovacao = enviadas.length > 0 ? status[enviadas[0]] : null;

  return (
    <div>
      {erro && <div style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>}

      {/* Aprovação — só para o administrador */}
      {eu.admin && pendentesAprovacao && (
        <div style={{ ...card, border: "2px solid #22231F", marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
            Previsão de {br(lerData(enviadas[0]))} a {br(lerData(enviadas[enviadas.length - 1]))} — enviada por {pendentesAprovacao.enviado_por || "—"}
            {pendentesAprovacao.enviado_em ? ` em ${new Date(pendentesAprovacao.enviado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
          </div>
          <div style={{ fontSize: 12.5, marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {totalAlertas > 0 ? <span style={{ ...pill, ...COR.alto }}>{totalAlertas} faixa(s) descoberta(s)</span> : <span style={{ ...pill, ...COR.ok }}>cobertura completa</span>}
          </div>
          <div style={{ ...pequeno, marginTop: 4 }}>Horas, intervalos, hora extra e documentação: confira na Escala do dia.</div>
          {pendentesAprovacao.comentario_gerente && <div style={{ ...pequeno, marginTop: 6 }}>Comentário: “{pendentesAprovacao.comentario_gerente}”</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <button disabled={ocupado} onClick={() => decidir(true)} style={btnPrimario}><Check size={14} /> Aprovar</button>
            <button disabled={ocupado} onClick={() => decidir(false)} style={btn}><X size={14} /> Devolver com comentário</button>
          </div>
        </div>
      )}

      {/* Situação da semana */}
      <div style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <div>
          <b>{br(lerData(dias[0]))} a {br(lerData(dias[dias.length - 1]))}</b>{" "}
          {enviadas.length > 0 && <span style={{ ...pill, ...COR.az }}>aguardando aprovação</span>}
          {enviadas.length === 0 && devolvidas.length > 0 && <span style={{ ...pill, ...COR.alto }}>devolvida</span>}
          {enviadas.length === 0 && devolvidas.length === 0 && paraEnviar.length > 0 && <span style={{ ...pill, ...COR.medio }}>rascunho</span>}
          {paraEnviar.length === 0 && enviadas.length === 0 && <span style={{ ...pill, ...COR.ok }}>aprovada</span>}
          <div style={pequeno}>{totalAlertas ? `${totalAlertas} faixa(s) descoberta(s)` : "tudo coberto"}</div>
          {devolvidas.length > 0 && status[devolvidas[0]]?.comentario_aprovacao && (
            <div style={{ fontSize: 12, color: COR.alto.color, marginTop: 4 }}>Devolvida: “{status[devolvidas[0]].comentario_aprovacao}”</div>
          )}
        </div>
        {paraEnviar.length > 0 && (
          <button disabled={ocupado} onClick={enviar} style={btnPrimario}><Send size={14} /> Enviar para aprovação</button>
        )}
      </div>

      {/* Dias */}
      <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12, paddingBottom: 2 }}>
        {resumoDias.map((r) => {
          const d = lerData(r.dia);
          const on = r.dia === diaSel;
          return (
            <button key={r.dia} onClick={() => setDiaSel(r.dia)} style={{
              border: `1px solid ${on ? "#22231F" : "#E8E2D2"}`, background: on ? "#22231F" : "#FFFFFF", color: on ? "#F3EFE3" : "#22231F",
              borderRadius: 10, padding: "6px 10px", fontSize: 12, minWidth: 62, cursor: "pointer", font: "inherit", textAlign: "center",
            }}>
              <div>{DIAS_SEM[d.getDay()]} {p2(d.getDate())}</div>
              <div style={{ fontSize: 10, marginTop: 2, color: on ? "#F3EFE3" : r.fechada ? "#8A8778" : r.vazio ? "#8A8778" : r.problemas ? "#A32D2D" : "#1F6B42" }}>
                {r.fechada ? "fechada" : r.vazio ? "vazio" : alteradaDepois(r.dia) ? "alterado" : r.problemas ? `● ${r.problemas}` : statusDe(r.dia) === "aprovada" ? "✓ aprov." : "✓"}
              </div>
            </button>
          );
        })}
      </div>

      {casaFechada(diaSel, cal) ? (
        <div style={card}><span style={pequeno}>Casa fechada em {DIAS_LONGO[lerData(diaSel).getDay()]} {br(lerData(diaSel))}. Para abrir, use Jornada › Calendário da casa.</span></div>
      ) : (
        <>
          {esp && <div style={{ ...card, borderColor: "#A32D2D", color: "#A32D2D", fontSize: 12.5, marginBottom: 10 }}><b>{esp.nome}</b> — {esp.tipo === "dia_categoria" ? "dia da categoria: quem trabalhar recebe em dobro" : "feriado: quem trabalhar recebe as horas com +100%"}.</div>}
          {(st === "enviada" || st === "aprovada" || alteradaDepois(diaSel)) && (
            <div style={{ ...card, fontSize: 12.5, marginBottom: 10, ...(alteradaDepois(diaSel) ? { borderColor: "#E8A33D", background: "#FFF8E6" } : {}) }}>
              {st === "enviada" && "Enviado para aprovação. Ainda dá para mudar — se mudar, o dia volta para rascunho e precisa ser enviado de novo."}
              {st === "aprovada" && "Aprovado. Ainda dá para mudar até o dia — se mudar, volta para aprovação."}
              {alteradaDepois(diaSel) && <><b>Alterado depois de aprovado</b> — toque em “Enviar para aprovação” de novo.</>}
              {eu.admin && st === "aprovada" && <> <button onClick={() => reabrir(diaSel)} style={linkBtn}><RotateCcw size={12} /> Reabrir</button></>}
            </div>
          )}

          {/* Escala padrão, vagas, quadro do dia e quem cobre (EscalaPadrao.jsx) */}
          <PainelPadrao dia={diaSel} turnos={atual.turnos} pessoas={pessoas} presencas={presencas} ajustes={ajustes} cal={cal}
            padrao={padrao} vagas={vagas} coberturas={coberturas} editavel={editavel} ocupado={ocupado} setOcupado={setOcupado}
            aoMudar={carregar} setErro={setErro} confirmarMudanca={confirmarMudanca} voltarParaRascunho={voltarParaRascunho} />

          {/* Faixas de cobertura */}
          <div style={titulo}>{DIAS_LONGO[lerData(diaSel).getDay()]} {br(lerData(diaSel))} · áreas da casa</div>
          <div style={card}>
            <div style={{ display: "grid", gridTemplateColumns: "104px 1fr", fontSize: 9.5, color: "#8A8778", marginBottom: 4 }}>
              <div />
              <div style={{ display: "flex", justifyContent: "space-between" }}>{["17h", "19h", "21h", "23h", "01h", "03h"].map((h) => <span key={h}>{h}</span>)}</div>
            </div>
            {atual.rs.map(({ regra, faixas }) => (
              <div key={regra.id} style={{ display: "grid", gridTemplateColumns: "104px 1fr", gap: 6, alignItems: "center", fontSize: 12, marginBottom: 5 }}>
                <div>{regra.area}{regra.minimo > 1 ? ` · ${regra.minimo}+` : ""}</div>
                <div style={{ position: "relative", height: 18, background: "#F0EBDD", borderRadius: 5, overflow: "hidden" }}>
                  {faixas.map((f, i) => (
                    <i key={i} title={`${hhmm(f.ini)}–${hhmm(f.fim)} · ${f.n} pessoa(s)`} style={{
                      position: "absolute", top: 0, bottom: 0,
                      left: `${Math.max(0, (f.ini - EIXO_INI) / (EIXO_FIM - EIXO_INI) * 100)}%`,
                      width: `${Math.max(0, (Math.min(f.fim, EIXO_FIM) - Math.max(f.ini, EIXO_INI)) / (EIXO_FIM - EIXO_INI) * 100)}%`,
                      background: f.nivel === "ok" ? "#2F8F5B99" : f.nivel === "vazio" ? "#E5484D99" : "#FAC775",
                    }} />
                  ))}
                </div>
              </div>
            ))}
            {atual.rs.length === 0 && <div style={pequeno}>Nenhuma área configurada para este dia{dados.regras.length ? "" : " — rode a migração 215"}.</div>}
            <div style={{ ...pequeno, marginTop: 6 }}>Verde = coberto · vermelho = ninguém · amarelo = abaixo do mínimo. Quem está em intervalo não conta.</div>
          </div>

          {/* Ajuda */}
          <div style={titulo}>Ajuda da tela</div>
          <div style={card}>
            {atual.descobertas.map((f, i) => (
              <div key={`d${i}`} style={caixaAlerta}><b>{f.nivel === "vazio" ? "Descoberto" : "Abaixo do mínimo"}:</b> {f.regra.area.toLowerCase()} das {hhmm(f.ini)} às {hhmm(f.fim)}{f.nivel === "baixo" ? ` (${f.n} de ${f.regra.minimo})` : ""}.</div>
            ))}
            {sugestoes.map((s) => (
              <div key={s.chave} style={caixaSugestao}>
                <b>Sugestão:</b> {s.texto}{" "}
                <button disabled={ocupado} onClick={s.aplicar} style={{ ...btn, padding: "3px 9px", fontSize: 11.5 }}>Usar</button>
              </div>
            ))}
            {atual.alertas.map((a, i) => (
              <div key={`a${i}`} style={{ ...caixaAlerta, borderColor: "#B07A12", background: "#FAC77522" }}>{a.texto}</div>
            ))}
            {!atual.descobertas.length && !atual.alertas.length && <div style={{ fontSize: 12.5, color: COR.ok.color }}>Dia coberto.</div>}
          </div>

          {/* Quem trabalha */}
          <div style={titulo}>Quem trabalha</div>
          <div style={card}>
            <div style={{ position: "relative", marginBottom: 6 }}>
              <Search size={14} color="#8A8778" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome (inclui quem não vem há tempo)…"
                style={{ ...inp, width: "100%", boxSizing: "border-box", paddingLeft: 30 }} />
            </div>
            {gruposPorSetor(pessoas.filter((p) => !busca || semAcento(p.nome).includes(semAcento(busca))), atual.turnos).map((g) => {
              const hoje = g.itens.filter((x) => x.turno);
              const somaMin = hoje.reduce((s, x) => s + (x.turno.semHorario ? 0 : (x.turno.trabalhado || 0)), 0);
              const vazio = hoje.length === 0;
              return (
                <div key={g.chave}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 14, padding: "7px 10px", background: "#F6F1E7", borderRadius: 8 }}>
                    <b style={{ fontSize: 12, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5, color: vazio && g.chave !== "sem" ? "#A32D2D" : "#22231F" }}>{g.titulo}</b>
                    <span style={{ fontSize: 11.5, color: "#5F5E5A" }}>{vazio ? "ninguém hoje" : `${hoje.length} hoje`}</span>
                    <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 800 }}>{somaMin > 0 ? horas(somaMin) : "—"}</span>
                  </div>
                  {g.itens.map(({ p, turno }) => (
                    <div key={p.id}>
                      <LinhaPessoa p={p} dia={diaSel} turno={turno}
                        treino={treinoDe(p, turno?.papel || p.papel, diaSel)} liberarTreino={liberarTreino}
                        ajustes={ajustes} cal={cal} prev={prev} presencas={presencas} editavel={editavel && !ocupado}
                        semDoc={pendenciasDe(p).length > 0} onCompletar={() => setCompletarId(completarId === p.id ? null : p.id)}
                        gravarPrevisao={gravarPrevisao} tirarPrevisao={tirarPrevisao} gravarJornada={gravarJornada} mudarHorario={mudarHorario} />
                      {completarId === p.id && <CompletarCadastro p={p} aoMudar={carregar} setErro={setErro} fechar={() => setCompletarId(null)} />}
                    </div>
                  ))}
                </div>
              );
            })}
            {busca && pessoas.every((p) => !semAcento(p.nome).includes(semAcento(busca))) && <div style={{ ...pequeno, padding: "8px 0" }}>Ninguém da equipe ativa com esse nome.</div>}

            {/* Outras pessoas: quem está fora da equipe ativa */}
            {inativos.length > 0 && (() => {
              const lista = inativos.filter((p) => !busca || semAcento(p.nome).includes(semAcento(busca)));
              const aberto = mostrarOutros || !!busca;
              return (
                <div style={{ marginTop: 10, borderTop: "2px solid #E8E2D2" }}>
                  <button onClick={() => setMostrarOutros((x) => !x)} style={{ ...linkBtn, width: "100%", justifyContent: "space-between", padding: "8px 0", color: "#8A8778" }}>
                    <span style={{ fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4 }}>Outras pessoas · {inativos.length} fora da lista</span>
                    <span style={{ fontSize: 11 }}>{aberto ? "▴" : "tocar para abrir ▾"}</span>
                  </button>
                  {aberto && lista.map((p) => {
                    const ultima = presencas.filter((x) => x.pessoa_id === p.id).map((x) => x.dia).sort().pop();
                    return (
                      <div key={p.id} style={{ display: "grid", gridTemplateColumns: "24px 1fr", gap: 6, padding: "8px 0", borderTop: "1px solid #F0EBDD", fontSize: 12.5 }}>
                        <input type="checkbox" checked={false} disabled={!editavel || ocupado} onChange={() => voltarParaEquipe(p)} style={{ marginTop: 3 }} />
                        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <b>{p.nome}</b>
                          <span style={{ ...pill, background: "#E8E2D2", color: "#5F5E5A", fontSize: 9.5 }}>inativo</span>
                          <span style={pequeno}>{PAPEL_LABEL[p.papel] || p.papel} · {VINCULO[p.tipo_contrato] || p.tipo_contrato} · {ultima ? `última noite ${br(lerData(ultima))}` : "sem noite nos últimos 2 meses"}</span>
                        </div>
                      </div>
                    );
                  })}
                  {aberto && lista.length === 0 && <div style={{ ...pequeno, padding: "6px 0" }}>Ninguém com esse nome fora da lista.</div>}
                </div>
              );
            })()}

            {editavel && (
              <div style={{ marginTop: 12 }}>
                {!novaAberta
                  ? <button onClick={() => setNovaAberta(true)} style={btn}><UserPlus size={14} /> Incluir pessoa nova</button>
                  : <NovaPessoa dia={diaSel} buscaInicial={busca} gravarPrevisao={gravarPrevisao} aoMudar={carregar} setErro={setErro} fechar={() => setNovaAberta(false)} />}
              </div>
            )}
            <div style={{ ...pequeno, marginTop: 8 }}>Registrado com horário na Jornada: folga e horário vêm de lá (e mudar aqui grava lá). Os demais: marque e ponha o horário. "Função hoje" (todos) vale só para a noite; o cargo do cadastro não muda. Horas sem o intervalo.</div>
          </div>
        </>
      )}

      {eu.admin && (
        <div style={{ marginTop: 16 }}>
          <button onClick={() => setMostrarConfig((x) => !x)} style={{ ...linkBtn, display: "inline-flex", gap: 5, alignItems: "center" }}><Settings size={13} /> {mostrarConfig ? "Esconder" : "Cobertura mínima e quem responde pela casa"}</button>
          {mostrarConfig && <ConfigCobertura regras={regras} pessoas={pessoas} aoMudar={carregar} setErro={setErro} />}
          <div style={{ marginTop: 10 }}>
            <button onClick={() => setMostrarPadrao((x) => !x)} style={{ ...linkBtn, display: "inline-flex", gap: 5, alignItems: "center" }}><Settings size={13} /> {mostrarPadrao ? "Esconder" : "Escala padrão da semana"}</button>
            {mostrarPadrao && <EditorPadrao padrao={padrao} pessoas={pessoas} aoMudar={carregar} setErro={setErro} />}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabela das horas extras previstas
// ---------------------------------------------------------------------------
function TabelaExtras({ extras, comValor, acao }) {
  const col = comValor ? "1.2fr .7fr .7fr .8fr .7fr" : "1.2fr .7fr .7fr .8fr";
  return (
    <div style={{ marginTop: 8, fontSize: 12.5 }}>
      <div style={{ display: "grid", gridTemplateColumns: col, gap: 6, ...pequeno, fontWeight: 700, textTransform: "uppercase", fontSize: 10 }}>
        <div>Pessoa · semana</div><div style={{ textAlign: "right" }}>Previsto</div><div style={{ textAlign: "right" }}>Limite</div><div style={{ textAlign: "right" }}>Extra</div>{comValor && <div style={{ textAlign: "right" }}>≈ Valor</div>}
      </div>
      {extras.map((x) => (
        <div key={`${x.semana}-${x.p.id}`} style={{ borderTop: "1px solid #F0EBDD", padding: "6px 0" }}>
          <div style={{ display: "grid", gridTemplateColumns: col, gap: 6, alignItems: "center" }}>
            <div><b>{primeiroNome(x.p.nome)}</b> <span style={pequeno}>{br(lerData(x.semana))}–{br(somaDias(lerData(x.semana), 6))}</span></div>
            <div style={{ textAlign: "right" }}>{horas(x.previsto)}</div>
            <div style={{ textAlign: "right" }}>{horas(x.limite)}</div>
            <div style={{ textAlign: "right", fontWeight: 700, color: COR.alto.color }}>
              {horas(x.excesso + x.feriado)}
              <div style={pequeno}>{[x.extra60 > 0.5 && `${horas(x.extra60)} a 60%`, x.extra100 > 0.5 && `${horas(x.extra100)} dom.`, x.feriado > 0.5 && `${horas(x.feriado)} feriado`].filter(Boolean).join(" · ")}</div>
            </div>
            {comValor && <div style={{ textAlign: "right" }}>{x.valorHora > 0 ? brl(valorDaExtra(x)) : "sem salário"}</div>}
          </div>
          {x.motivos.length > 0 && <div style={pequeno}>{x.motivos.join(" · ")}</div>}
          {acao && acao(x)}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Conferência legal do dia — vai na Escala do dia (só administradores)
// ---------------------------------------------------------------------------
// O lado da lei da escala: mais de 8 h, intervalo, horas da semana, folgas,
// risco de vínculo de quem não tem carteira e documentação. E a hora extra
// que a previsão gera na semana, aprovada aqui, pessoa por pessoa, com o
// motivo (vai para previsoes_extras, que a Jornada › Planejado × ponto
// compara com o ponto).
//
// `participacao` é o que está marcado na Escala do dia (pessoa_id →
// { incluido, entrada, saida, intervalo em minutos }): mexeu lá, a
// conferência acompanha.
export function ConferenciaLegal({ dia, participacao = {} }) {
  const semana = iso(segundaDa(lerData(dia)));
  const diasSemana = useMemo(() => [0, 1, 2, 3, 4, 5, 6].map((i) => iso(somaDias(lerData(semana), i))), [semana]);
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [completarId, setCompletarId] = useState(null);

  const carregar = useCallback(async () => {
    setErro("");
    const { data: usuario } = await supabase.auth.getUser();
    const [rp, rprev, raj, rcal, rpres, rext, rperfil] = await Promise.all([
      supabase.from("pessoas").select("*").eq("ativo", true),
      supabase.from("previsoes_escala").select("pessoa_id, dia").gte("dia", diasSemana[0]).lte("dia", diasSemana[6]),
      supabase.from("escala_jornada").select("*").gte("dia", diasSemana[0]).lte("dia", diasSemana[6]),
      supabase.from("calendario_casa").select("*").gte("dia", diasSemana[0]).lte("dia", diasSemana[6]),
      supabase.from("presencas_diarias").select("pessoa_id, dia").gte("dia", diasSemana[0]).lte("dia", diasSemana[6]),
      supabase.from("previsoes_extras").select("*").eq("semana", semana),
      usuario?.user ? supabase.from("perfis").select("nome").eq("id", usuario.user.id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    if (rp.error) setErro(rp.error.message);
    else if (rext.error) setErro(/previsoes_extras/.test(rext.error.message) ? "Falta rodar a migração 220 no Supabase." : rext.error.message);
    setD({
      pessoas: rp.data || [],
      prev: new Set((rprev.data || []).map((r) => `${r.pessoa_id}|${r.dia}`)),
      pres: new Set((rpres.data || []).map((r) => `${r.pessoa_id}|${r.dia}`)),
      ajustes: Object.fromEntries((raj.data || []).map((a) => [`${a.pessoa_id}|${a.dia}`, a])),
      cal: Object.fromEntries((rcal.data || []).map((c) => [c.dia, c])),
      aprovadas: Object.fromEntries((rext.data || []).map((x) => [x.pessoa_id, x])),
      eu: rperfil.data?.nome || "",
    });
  }, [semana, diasSemana]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!d) return null;
  const { pessoas, prev, pres, ajustes, cal, aprovadas, eu } = d;

  // ----- pessoa por pessoa, quem está marcado hoje -----
  const linhas = pessoas
    .filter((p) => participacao[p.id]?.incluido)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }))
    .map((p) => {
      const part = participacao[p.id];
      const pontos = [];
      const e = minNoite(part.entrada);
      let s = minNoite(part.saida);
      let trabalhado = null;
      if (e != null && s != null) {
        if (s <= e) s += 1440;
        const intervalo = Number(part.intervalo) || 0;
        trabalhado = s - e - intervalo;
        const minInt = p.acordo_intervalo_reduzido ? INTERVALO_ACORDO : INTERVALO_LONGA;
        if (trabalhado > MAX_DIA) pontos.push({ nivel: "alto", texto: `passa de 8 h (${horas(trabalhado)})` });
        if (trabalhado > 6 * 60 && intervalo < minInt) pontos.push({ nivel: "alto", texto: `sem ${minInt === 60 ? "1 h" : "30 min"} de intervalo` });
        else if (trabalhado > 4 * 60 && trabalhado <= 6 * 60 && intervalo < INTERVALO_CURTA) pontos.push({ nivel: "medio", texto: "sem os 15 min de intervalo" });
      } else {
        pontos.push({ nivel: "medio", texto: "sem horário de entrada e saída" });
      }
      if (jornadaAtiva(p)) {
        const r = avisosDaSemana(p, diasSemana, ajustes, {}, cal);
        const para = r.total - r.minFeriado - r.minCategoria;
        if (para > r.regime.semanal * 60 + 0.5) pontos.push({ nivel: "alto", texto: `semana planejada com ${horas(para)} de ${r.regime.semanal} h` });
        if (r.folgas < r.regime.folgas) pontos.push({ nivel: "alto", texto: `${r.folgas} folga(s) na semana — a regra pede ${r.regime.folgas}` });
      } else if (semCarteira(p)) {
        const noites = diasSemana.filter((x) => x === dia || prev.has(`${p.id}|${x}`) || pres.has(`${p.id}|${x}`)).length;
        if (noites >= NOITES_RISCO) pontos.push({ nivel: "alto", texto: `${noites}ª noite na semana — ${VINCULO[p.tipo_contrato]} vindo sempre vira risco de vínculo` });
        else if (noites >= NOITES_ATENCAO) pontos.push({ nivel: "medio", texto: `${noites} noites na semana — atenção ao risco de vínculo` });
      }
      const falta = pendenciasDe(p);
      if (falta.length) pontos.push({ nivel: "doc", texto: `falta ${falta.join(", ")}` });
      return { p, trabalhado, pontos };
    });
  const nAtencao = linhas.filter((l) => l.pontos.some((x) => x.nivel === "alto" || x.nivel === "medio")).length;
  const nDoc = linhas.filter((l) => l.pontos.some((x) => x.nivel === "doc")).length;

  // ----- hora extra que a previsão gera na semana -----
  const extras = pessoas.filter(jornadaAtiva)
    .map((p) => ({ semana, ...extrasDaSemana(p, diasSemana, ajustes, cal) }))
    .filter((x) => x.temExtra);
  const totalExtra = extras.reduce((t, x) => t + x.excesso + x.feriado, 0);
  const totalValor = extras.reduce((t, x) => t + valorDaExtra(x), 0);
  const igualAprovada = (x, a) => a
    && Math.abs((a.minutos_extra60 || 0) - x.extra60) < 5
    && Math.abs((a.minutos_extra100 || 0) - x.extra100) < 5
    && Math.abs((a.minutos_feriado || 0) - x.feriado) < 5;

  const aprovarExtra = async (x) => {
    const anterior = aprovadas[x.p.id]?.motivo || "";
    let motivo = null;
    while (!motivo) {
      const m = window.prompt(`Aprovar ${horas(x.excesso + x.feriado)} de hora extra de ${primeiroNome(x.p.nome)} na semana ${br(lerData(semana))}–${br(somaDias(lerData(semana), 6))}?\n\nQual o motivo?`, anterior);
      if (m === null) return;
      motivo = m.trim() || null;
    }
    setOcupado(true);
    const { error } = await supabase.from("previsoes_extras").upsert({
      semana, pessoa_id: x.p.id, minutos_extra60: Math.round(x.extra60), minutos_extra100: Math.round(x.extra100),
      minutos_feriado: Math.round(x.feriado), motivo, aprovado_por: eu || "administrador", aprovado_em: new Date().toISOString(),
    }, { onConflict: "semana,pessoa_id" });
    setOcupado(false);
    if (error) { setErro(/previsoes_extras/.test(error.message) ? "Falta rodar a migração 220 no Supabase." : error.message); return; }
    carregar();
  };

  const corPonto = (n) => (n === "alto" ? COR.alto : n === "doc" ? COR.medio : COR.medio);

  return (
    <div style={{ marginBottom: 14 }}>
      {erro && <div style={avisoErro}><AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} /><div>{erro}</div></div>}
      <div style={{ ...card, marginBottom: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>Conferência legal do dia</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {nAtencao > 0 ? <span style={{ ...pill, ...COR.alto }}>{nAtencao} pessoa(s) para olhar</span> : <span style={{ ...pill, ...COR.ok }}>todos dentro da regra</span>}
          {nDoc > 0 && <span style={{ ...pill, ...COR.medio }}>{nDoc} sem documentação</span>}
        </div>
        {linhas.length === 0 && <div style={pequeno}>Ninguém marcado ainda neste dia.</div>}
        {linhas.map(({ p, trabalhado, pontos }) => (
          <div key={p.id} style={{ borderTop: "1px solid #F0EBDD", padding: "7px 0", fontSize: 12.5 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <b>{p.nome}</b>
              <span style={pequeno}>{VINCULO[p.tipo_contrato] || p.tipo_contrato}{trabalhado != null ? ` · ${horas(trabalhado)} hoje` : ""}</span>
              {pontos.length === 0 && <span style={{ ...pill, ...COR.ok, marginLeft: "auto" }}>dentro da regra</span>}
            </div>
            {pontos.length > 0 && (
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginTop: 4, alignItems: "center" }}>
                {pontos.map((x, i) => <span key={i} style={{ ...pill, ...corPonto(x.nivel), fontWeight: 600 }}>{x.texto}</span>)}
                {pontos.some((x) => x.nivel === "doc") && (
                  <button onClick={() => setCompletarId(completarId === p.id ? null : p.id)} style={{ ...btn, padding: "2px 8px", fontSize: 11 }}>Completar cadastro</button>
                )}
              </div>
            )}
            {completarId === p.id && <CompletarCadastro p={p} aoMudar={carregar} setErro={setErro} fechar={() => setCompletarId(null)} />}
          </div>
        ))}
        <div style={{ ...pequeno, marginTop: 6 }}>Horas pelo relógio, sem o intervalo. A conta pela lei (hora noturna) aparece embaixo de cada registrado, em “Jornada”.</div>
      </div>

      {extras.length > 0 && (
        <div style={{ ...card, borderColor: "#E8A33D" }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
            Hora extra prevista na semana {br(lerData(semana))}–{br(somaDias(lerData(semana), 6))} · {horas(totalExtra)}
            {totalValor > 0 && <span style={{ ...pill, ...COR.alto, marginLeft: 6 }}>≈ {brl(totalValor)}</span>}
          </div>
          <TabelaExtras extras={extras} comValor acao={(x) => {
            const a = aprovadas[x.p.id];
            const ok = igualAprovada(x, a);
            return (
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
                {ok
                  ? <span style={{ ...pill, ...COR.ok }}>✓ aprovada{a.aprovado_por ? ` por ${primeiroNome(a.aprovado_por)}` : ""}</span>
                  : <button disabled={ocupado} onClick={() => aprovarExtra(x)} style={{ ...btnPrimario, padding: "3px 10px", fontSize: 11.5 }}><Check size={12} /> {a ? "Mudou — aprovar de novo" : "Aprovar"}</button>}
                {a?.motivo && <span style={pequeno}>Motivo: “{a.motivo}”</span>}
              </div>
            );
          }} />
          <div style={{ ...pequeno, marginTop: 6 }}>Valor = salário ÷ divisor × 1,6 (dia comum) ou × 2 (domingo e feriado) — convenção de Rio Verde. O aprovado vai para Jornada › Planejado × ponto, para comparar com o que o ponto mostrar.</div>
        </div>
      )}
    </div>
  );
}
// ---------------------------------------------------------------------------
// Uma pessoa no dia
// ---------------------------------------------------------------------------
function LinhaPessoa({ p, dia, turno, treino, liberarTreino, ajustes, cal, prev, presencas, editavel, semDoc, onCompletar, gravarPrevisao, tirarPrevisao, gravarJornada, mudarHorario }) {
  const daJornada = jornadaAtiva(p);
  const plano = daJornada ? planoDoDia(p, dia, ajustes, cal) : null;
  const linha = prev[`${p.id}|${dia}`];
  const marcado = !!turno;
  const [h, setH] = useState(null);
  useEffect(() => {
    if (!turno || turno.semHorario) { setH(linha ? { entrada: hhmm(minutos(linha.entrada)), intervalo_inicio: "", intervalo_fim: "", saida: hhmm(minutos(linha.saida)) } : null); return; }
    setH({ entrada: hhmm(turno.e), intervalo_inicio: turno.i1 != null ? hhmm(turno.i1) : "", intervalo_fim: turno.i2 != null ? hhmm(turno.i2) : "", saida: hhmm(turno.s) });
  }, [turno, linha]);

  const travado = treino?.estado === "falta" && treino.exigir;
  const marcar = async () => {
    // Para pôr na escala sem o treino, só com liberação. Tirar é livre.
    if (!marcado && travado && !(await liberarTreino(p, dia))) return;
    if (daJornada) { await gravarJornada(p, dia, { folga: !plano.folga ? true : false }); return; }
    if (marcado) { await tirarPrevisao(p, dia); return; }
    // Horário inicial: o da última noite que a pessoa trabalhou, ou o padrão.
    const ultima = presencas.filter((x) => x.pessoa_id === p.id && x.hora_entrada && x.hora_saida).sort((a, b) => (a.dia < b.dia ? 1 : -1))[0];
    await gravarPrevisao(p, dia, {
      entrada: ultima ? String(ultima.hora_entrada).slice(0, 5) : HORARIO_PADRAO.entrada,
      saida: ultima ? String(ultima.hora_saida).slice(0, 5) : HORARIO_PADRAO.saida,
    });
  };
  const salvarHorario = () => { if (h && turno) mudarHorario(turno, dia, h); else if (h) gravarPrevisao(p, dia, h); };
  // Função só desta noite. O cargo do cadastro não muda. Registrado grava
  // na linha da Jornada do dia; os demais, na previsão.
  const papelHoje = (daJornada ? plano?.ajuste?.papel_no_dia : linha?.papel_no_dia) || "";
  const mudarPapel = (papel) => (daJornada
    ? gravarJornada(p, dia, { papel_no_dia: papel || null })
    : gravarPrevisao(p, dia, { papel_no_dia: papel || null }));

  // Sem cor de alerta: a conferência de lei (8 h, intervalo) fica na
  // Escala do dia, com os administradores.
  const corHoras = "#5F5E5A";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "24px 1fr", gap: 6, padding: "8px 0", borderTop: "1px solid #F0EBDD", fontSize: 12.5 }}>
      <input type="checkbox" checked={marcado} disabled={!editavel} onChange={marcar} style={{ marginTop: 3 }} />
      <div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <b>{p.nome}</b>
          {semDoc && onCompletar && <button onClick={onCompletar} style={{ ...btn, padding: "2px 8px", fontSize: 11 }}>Completar cadastro</button>}
          {daJornada && plano?.folga && !plano.fechado && <span style={{ ...pill, background: "#E8E2D2", color: "#5F5E5A", fontSize: 9.5 }}>folga na Jornada</span>}
          {turno?.papel && p.papel && turno.papel !== p.papel && <span style={{ ...pill, background: "#E6F0FA", color: "#185FA5", fontSize: 9.5 }}>cadastro: {PAPEL_LABEL[p.papel] || p.papel}</span>}
          <span style={pequeno}>{PAPEL_LABEL[turno?.papel || p.papel] || p.papel || "sem setor no cadastro"} ·{VINCULO[p.tipo_contrato] || p.tipo_contrato}{daJornada ? " · horário da Jornada" : ""}</span>
          {treino?.estado === "falta" && <span style={{ ...pill, ...(travado ? COR.alto : COR.medio) }}>sem treino</span>}
          {treino?.estado === "liberado" && <span title={treino.motivo} style={{ ...pill, ...COR.az }}>treino: liberado hoje</span>}
          {travado && marcado && editavel && <button onClick={() => liberarTreino(p, dia)} style={{ ...btn, padding: "2px 8px", fontSize: 11 }}>Liberar só hoje</button>}
          {turno && !turno.semHorario && <span style={{ marginLeft: "auto", fontWeight: 700, color: corHoras }}>{horas(turno.trabalhado)}</span>}
        </div>
        {marcado && h && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-end", marginTop: 6 }}>
            <Hora rot="Entrada" v={h.entrada} on={(v) => setH({ ...h, entrada: v })} dis={!editavel} />
            <Hora rot="Intervalo de" v={h.intervalo_inicio} on={(v) => setH({ ...h, intervalo_inicio: v })} dis={!editavel} />
            <Hora rot="até" v={h.intervalo_fim} on={(v) => setH({ ...h, intervalo_fim: v })} dis={!editavel} />
            <Hora rot="Saída" v={h.saida} on={(v) => setH({ ...h, saida: v })} dis={!editavel} />
            <div>
              <div style={pequeno}>Função hoje</div>
              <select disabled={!editavel} value={papelHoje} onChange={(e) => mudarPapel(e.target.value)} style={{ ...inp, padding: "5px 6px" }}>
                <option value="">{PAPEL_LABEL[p.papel] || p.papel || "sem setor"} (cadastro)</option>
                {PAPEIS.filter((x) => x !== p.papel).map((x) => <option key={x} value={x}>{PAPEL_LABEL[x]}</option>)}
              </select>
            </div>
            {editavel && <button onClick={salvarHorario} style={{ ...btn, padding: "5px 10px", fontSize: 12 }}>Salvar horário</button>}
          </div>
        )}
      </div>
    </div>
  );
}
// ---------------------------------------------------------------------------
// Completar cadastro (telefone, CPF, endereço, documento) — ali mesmo
// ---------------------------------------------------------------------------
function CompletarCadastro({ p, aoMudar, setErro, fechar }) {
  const [f, setF] = useState({ telefone: p.telefone || "", cpf: p.cpf || "", endereco: p.endereco || "" });
  const [salvo, setSalvo] = useState(false);
  const salvar = async () => {
    const { error } = await supabase.from("pessoas").update({
      telefone: f.telefone.trim() || null, cpf: f.cpf.trim() || null, endereco: f.endereco.trim() || null,
    }).eq("id", p.id);
    if (error) { setErro(/endereco/.test(error.message) ? "Falta rodar a migração 199 no Supabase." : error.message); return; }
    setSalvo(true);
    aoMudar();
  };
  return (
    <div style={{ margin: "0 0 10px 30px", padding: 10, background: "#FBF9F3", border: "1px solid #E8E2D2", borderRadius: 10, display: "grid", gap: 8 }}>
      <div style={{ fontSize: 12.5 }}><b>Completar o cadastro de {primeiroNome(p.nome)}</b> <span style={pequeno}>· falta {pendenciasDe(p).join(", ")}</span></div>
      <CamposContato f={f} setF={setF} />
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={salvar} style={btn}><Check size={13} /> Salvar dados</button>
        <button onClick={fechar} style={linkBtn}>Fechar</button>
        {salvo && <span style={{ ...pequeno, color: COR.ok.color }}>salvo</span>}
      </div>
      <DocumentosPessoa pessoa={p} aoAtualizar={aoMudar} />
    </div>
  );
}
function CamposContato({ f, setF }) {
  const cpfRuim = f.cpf && f.cpf.replace(/\D/g, "").length === 11 && !cpfValido(f.cpf);
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} placeholder="Telefone" style={{ ...inp, flex: 1, minWidth: 130 }} />
        <input value={f.cpf} onChange={(e) => setF({ ...f, cpf: e.target.value })} placeholder="CPF" style={{ ...inp, flex: 1, minWidth: 130 }} />
      </div>
      {cpfRuim && <div style={{ fontSize: 11, color: COR.alto.color }}>Esse CPF não fecha nos dígitos — confira.</div>}
      <input value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} placeholder="Endereço (rua, número, bairro, cidade)" style={inp} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Incluir pessoa nova (diarista ou freela) e já escalar no dia
// ---------------------------------------------------------------------------
function NovaPessoa({ dia, buscaInicial, gravarPrevisao, aoMudar, setErro, fechar }) {
  const [f, setF] = useState({ nome: buscaInicial || "", papel: "garcom", tipo_contrato: "freela", telefone: "", cpf: "", endereco: "" });
  const [criada, setCriada] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    if (f.nome.trim().split(/\s+/).length < 2) { setErro("Escreva o nome completo (nome e sobrenome)."); return; }
    setSalvando(true);
    const { data, error } = await supabase.from("pessoas").insert({
      nome: f.nome.trim(), papel: f.papel, tipo_contrato: f.tipo_contrato, ativo: true,
      telefone: f.telefone.trim() || null, cpf: f.cpf.trim() || null, endereco: f.endereco.trim() || null,
    }).select().single();
    if (error) {
      setSalvando(false);
      setErro(/espeteiro|papel_check/.test(error.message) ? "A função espeteiro ainda não existe no banco — rode a migração 215."
        : /freela|tipo_contrato/.test(error.message) ? "O vínculo freela ainda não existe no banco — rode a migração 198."
        : error.message);
      return;
    }
    await gravarPrevisao(data, dia, { entrada: HORARIO_PADRAO.entrada, saida: HORARIO_PADRAO.saida });
    setSalvando(false);
    setCriada(data);
  };
  if (criada) {
    return (
      <div style={{ padding: 10, background: "#FBF9F3", border: "1px solid #E8E2D2", borderRadius: 10, display: "grid", gap: 8 }}>
        <div style={{ fontSize: 12.5 }}><b>{criada.nome}</b> incluído(a) e escalado(a) em {br(lerData(dia))}, das {HORARIO_PADRAO.entrada} às {HORARIO_PADRAO.saida} — ajuste o horário na lista.
          Agora anexe a foto do documento: a IA lê e preenche o que faltar.</div>
        <DocumentosPessoa pessoa={criada} aoAtualizar={aoMudar} />
        <button onClick={() => { setCriada(null); fechar(); }} style={{ ...btn, justifySelf: "start" }}>Pronto</button>
      </div>
    );
  }
  return (
    <div style={{ padding: 10, background: "#FBF9F3", border: "1px solid #E8E2D2", borderRadius: 10, display: "grid", gap: 8 }}>
      <b style={{ fontSize: 13 }}>Incluir pessoa nova</b>
      <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Nome completo" style={inp} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })} style={{ ...inp, flex: 1 }}>
          {PAPEIS.filter((x) => x !== "gerente").map((x) => <option key={x} value={x}>{PAPEL_LABEL[x]}</option>)}
        </select>
        <select value={f.tipo_contrato} onChange={(e) => setF({ ...f, tipo_contrato: e.target.value })} style={{ ...inp, flex: 1 }}>
          <option value="freela">Freela (eventual)</option>
          <option value="diarista">Diarista</option>
        </select>
      </div>
      <CamposContato f={f} setF={setF} />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button disabled={salvando} onClick={salvar} style={btnPrimario}>{salvando ? <Loader2 size={13} /> : <Check size={13} />} Salvar e escalar neste dia</button>
        <button onClick={fechar} style={linkBtn}>Cancelar</button>
      </div>
      <div style={pequeno}>Depois de salvar, aparece o anexo do documento. Salário, PIX e fiado ficam só com o administrador, em Pessoas. Registrado também é cadastrado lá.</div>
    </div>
  );
}

function Hora({ rot, v, on, dis }) {
  return (
    <div>
      <div style={pequeno}>{rot}</div>
      <input type="time" disabled={dis} value={v || ""} onChange={(e) => on(e.target.value)} style={{ ...inp, width: 92 }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cobertura mínima (administrador)
// ---------------------------------------------------------------------------
function ConfigCobertura({ regras, pessoas, aoMudar, setErro }) {
  const [linhas, setLinhas] = useState(() => regras.map((r) => ({ ...r, inicio: hhmm(minutos(r.inicio)), fim: hhmm(minutos(r.fim)) })));
  const [salvo, setSalvo] = useState(false);
  const muda = (i, campo, valor) => setLinhas((l) => l.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
  const alternarDia = (i, d) => setLinhas((l) => l.map((x, j) => (j === i ? { ...x, dias: (x.dias || []).includes(d) ? x.dias.filter((y) => y !== d) : [...(x.dias || []), d].sort() } : x)));
  const salvar = async () => {
    setSalvo(false);
    for (const [i, l] of linhas.entries()) {
      const papeis = l.quem === undefined ? l.papeis : (l.quem === "qualquer" ? null : [l.quem]);
      const linha = { area: l.area, papeis, dias: l.dias, inicio: l.inicio, fim: l.fim, minimo: Number(l.minimo) || 1, ordem: i + 1, ativo: l.ativo !== false };
      const { error } = l.id
        ? await supabase.from("cobertura_minima").update(linha).eq("id", l.id)
        : await supabase.from("cobertura_minima").insert(linha);
      if (error) { setErro(error.message); return; }
    }
    setSalvo(true);
    aoMudar();
  };
  const apagar = async (l, i) => {
    if (l.id) { const { error } = await supabase.from("cobertura_minima").delete().eq("id", l.id); if (error) { setErro(error.message); return; } }
    setLinhas((x) => x.filter((_, j) => j !== i));
    aoMudar();
  };
  const alternarResponde = async (p) => {
    const { error } = await supabase.from("pessoas").update({ responde_pela_casa: !p.responde_pela_casa }).eq("id", p.id);
    if (error) { setErro(error.message); return; }
    aoMudar();
  };
  const quemDe = (l) => (l.quem !== undefined ? l.quem : (!l.papeis || !l.papeis.length ? "qualquer" : l.papeis[0]));

  return (
    <div style={{ ...card, marginTop: 8, display: "grid", gap: 8 }}>
      <b style={{ fontSize: 13 }}>Cobertura mínima</b>
      {linhas.map((l, i) => (
        <div key={l.id || `n${i}`} style={{ borderTop: "1px solid #F0EBDD", paddingTop: 8, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <input value={l.area} onChange={(e) => muda(i, "area", e.target.value)} style={{ ...inp, width: 140 }} />
            <select value={quemDe(l)} onChange={(e) => muda(i, "quem", e.target.value)} style={inp}>
              <option value="qualquer">qualquer um</option>
              <option value="responsavel">responsável (gerente ou marcado)</option>
              {PAPEIS.map((x) => <option key={x} value={x}>{PAPEL_LABEL[x]}</option>)}
            </select>
            <input type="time" value={l.inicio} onChange={(e) => muda(i, "inicio", e.target.value)} style={{ ...inp, width: 92 }} />
            <input type="time" value={l.fim} onChange={(e) => muda(i, "fim", e.target.value)} style={{ ...inp, width: 92 }} />
            <input type="number" min="1" value={l.minimo} onChange={(e) => muda(i, "minimo", e.target.value)} style={{ ...inp, width: 56 }} title="mínimo de pessoas" />
            <button onClick={() => apagar(l, i)} style={{ ...linkBtn, color: "#8A8778" }} aria-label="Apagar área">✕</button>
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {[2, 3, 4, 5, 6, 0, 1].map((d) => (
              <button key={d} onClick={() => alternarDia(i, d)} style={{ ...pill, border: "1px solid #E8E2D2", cursor: "pointer", ...((l.dias || []).includes(d) ? { background: "#22231F", color: "#F3EFE3" } : { background: "#FFFFFF", color: "#8A8778" }) }}>{DIAS_SEM[d]}</button>
            ))}
          </div>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => setLinhas((l) => [...l, { area: "Nova área", quem: "qualquer", dias: [0, 2, 3, 4, 5, 6], inicio: "18:00", fim: "02:00", minimo: 1 }])} style={btn}>+ Área</button>
        <button onClick={salvar} style={btnPrimario}>Salvar cobertura</button>
        {salvo && <span style={{ ...pequeno, color: COR.ok.color }}>salvo</span>}
      </div>
      <div style={pequeno}>Segunda já é casa fechada (a não ser que o Calendário da casa abra). Fim menor que o início = madrugada.</div>

      <b style={{ fontSize: 13, marginTop: 6 }}>Quem responde pela casa (além da gerente)</b>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {pessoas.filter((p) => p.papel !== "gerente").map((p) => (
          <button key={p.id} onClick={() => alternarResponde(p)} style={{ ...pill, border: "1px solid #E8E2D2", cursor: "pointer", ...(p.responde_pela_casa ? { background: "#22231F", color: "#F3EFE3" } : { background: "#FFFFFF", color: "#5F5E5A" }) }}>
            {primeiroNome(p.nome)}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Estilo
// ---------------------------------------------------------------------------
const COR = {
  ok: { background: "#2F8F5B22", color: "#1F6B42" },
  medio: { background: "#FAC77555", color: "#854F0B" },
  alto: { background: "#E5484D22", color: "#A32D2D" },
  az: { background: "#37A0E522", color: "#185FA5" },
};
const card = { background: "#FFFFFF", border: "1px solid #E8E2D2", borderRadius: 12, padding: 12 };
const titulo = { fontSize: 12, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: "#8A8778", margin: "18px 0 8px" };
const pequeno = { fontSize: 11, color: "#8A8778" };
const pill = { display: "inline-block", fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 999 };
const caixaAlerta = { borderLeft: "3px solid #A32D2D", background: "#E5484D0D", borderRadius: 6, padding: "8px 10px", fontSize: 12.5, marginBottom: 6, lineHeight: 1.5 };
const caixaSugestao = { borderLeft: "3px solid #185FA5", background: "#37A0E50F", borderRadius: 6, padding: "8px 10px", fontSize: 12.5, marginBottom: 6, lineHeight: 1.5 };
const avisoErro = { display: "flex", gap: 8, background: "#FBF3D9", border: "1px solid #E8D48A", color: "#7A6A1E", borderRadius: 10, padding: "12px 14px", fontSize: 13, marginBottom: 12 };
const inp = { padding: "6px 8px", borderRadius: 8, border: "1px solid #E8E2D2", fontSize: 12.5, background: "#FFFFFF", color: "#22231F" };
const btn = { background: "#F6F1E7", border: "1px solid #E8E2D2", color: "#22231F", borderRadius: 8, padding: "7px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 5, alignItems: "center" };
const btnPrimario = { ...btn, background: "#22231F", color: "#F3EFE3", borderColor: "#22231F" };
const linkBtn = { background: "none", border: "none", color: "#8A6A0F", fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0, display: "inline-flex", gap: 4, alignItems: "center" };

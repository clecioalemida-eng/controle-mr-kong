// Edge Function: sincronizar-vendas-diarias
//
// Job de fundo. Baixa do CardápioWeb TODOS os pedidos de uma NOITE e grava:
//
//   - public.pedidos_cache      → o detalhe cru de cada pedido
//   - public.dias_sincronizados → marca a noite como completa
//   - public.vendas_diarias     → total e quantidade da noite (Dashboard)
//
// É o `pedidos_cache` que permite ao `cardapioweb-proxy` responder
// Pagamentos, Vendas, Pedidos e Curva ABC sem tocar no endpoint de
// histórico do CardápioWeb — o único limitado a 5 consultas por minuto.
//
// NOITE, NÃO DIA DE CALENDÁRIO (mudança de 05/12/2026)
// O Mr. Kong abre às 17h e fecha às 3h–4h. Até aqui a função baixava o dia
// de calendário (00h às 23h59) às 04h da manhã, e gravava cada pedido com
// a data do relógio. Resultado, medido na sexta 04/12: a "sexta" do cache
// tinha 10 pedidos da madrugada de quinta e nenhum da madrugada de sexta —
// 58 pedidos onde o CardápioWeb tinha 84, e os itens do Comercial, a baixa
// por venda e o CMV saíam errados.
//
// Agora:
//   - a noite D vai de D 05:00 até D+1 04:59:59 (horário de Brasília), a
//     mesma regra do banco: crm_dia_operacional(ts) = (ts em SP − 5h)::date;
//   - o campo `dia` de cada pedido é a NOITE em que ele entrou;
//   - o cron roda às 05:30 (08:30 UTC), depois de a noite fechar
//     (migração 227 mudou o horário).
//
// Como é chamada:
//   - pg_cron, todo dia às 08:30 UTC (05:30 BRT), com body {} → a noite de ontem
//   - manualmente, com { data_inicio, data_fim } em YYYY-MM-DD → essas noites
//   - { forcar: true } refaz noites que já estão marcadas como sincronizadas
//
// Usa SUPABASE_SERVICE_ROLE_KEY (injetada automaticamente no runtime), então
// grava sem depender de RLS de usuário. NÃO exige usuário logado: quem chama
// é o cron, que só tem a anon key.

import { createClient } from "npm:@supabase/supabase-js@2";

const BASE_URL = Deno.env.get("CARDAPIOWEB_BASE_URL") ?? "https://integracao.cardapioweb.com";

// O histórico do CardápioWeb aceita 5 consultas por minuto. 12s entre
// consultas = exatamente 5/min, com folga de arredondamento.
const PAUSA_ENTRE_CONSULTAS = 12000;
// O detalhe de pedido cai noutro limite (300 req / 3 min), bem mais folgado.
const TAMANHO_LOTE_DETALHE = 10;
// Teto de noites por chamada, pra não estourar o tempo de execução da função.
const MAX_DIAS_POR_CHAMADA = 8;
// A noite troca às 05h de Brasília: o que entra até 04:59 é da noite anterior.
const HORA_VIRADA = 5;

Deno.serve(async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const token = Deno.env.get("CARDAPIOWEB_API_TOKEN");
    if (!token) {
      return json({ error: "CARDAPIOWEB_API_TOKEN não configurado nos secrets do projeto." }, 500, corsHeaders);
    }
    const headersCW = { "X-API-KEY": token, Accept: "application/json" };

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } }
    );

    const body = await req.json().catch(() => ({}));
    const forcar = body?.forcar === true;

    // ---- que noites sincronizar ---------------------------------------
    let dias: string[] = [];
    if (body?.data_inicio && body?.data_fim) {
      dias = diasDoIntervalo(String(body.data_inicio).slice(0, 10), String(body.data_fim).slice(0, 10));
    } else {
      dias = [noiteDe(new Date(Date.now() - 86400000))]; // a noite de ontem
    }

    if (dias.length === 0) {
      return json({ error: "Período inválido." }, 400, corsHeaders);
    }
    if (dias.length > MAX_DIAS_POR_CHAMADA) {
      return json({
        error: `Período grande demais para uma chamada só (${dias.length} noites). Chame em fatias de até ${MAX_DIAS_POR_CHAMADA}.`,
      }, 400, corsHeaders);
    }

    // nunca sincroniza a noite em andamento nem o futuro: os pedidos
    // continuariam entrando depois de a gente marcar como pronta
    const noiteAtual = noiteDe(new Date());
    const ignorados = dias.filter((d) => d >= noiteAtual);
    dias = dias.filter((d) => d < noiteAtual);

    // pula o que já está sincronizado (a menos que forcar)
    let jaFeitos: string[] = [];
    if (!forcar && dias.length > 0) {
      const { data } = await admin.from("dias_sincronizados").select("dia").in("dia", dias);
      jaFeitos = (data || []).map((r: any) => r.dia);
      dias = dias.filter((d) => !jaFeitos.includes(d));
    }

    // ---- sincroniza noite a noite -------------------------------------
    const resultados: any[] = [];
    for (let i = 0; i < dias.length; i++) {
      const dia = dias[i];
      if (i > 0) await esperar(PAUSA_ENTRE_CONSULTAS);

      const pedidos = await buscarPedidosDaNoite(headersCW, dia);

      // detalhe cru de cada pedido, com a NOITE em que ele entrou
      if (pedidos.length > 0) {
        const linhas = pedidos.map((p: any) => ({
          id: String(p.id),
          dia: p.created_at ? noiteDe(new Date(p.created_at)) : dia,
          criado_em: p.created_at ?? null,
          status: p.status ?? null,
          total: typeof p.total === "number" ? round2(p.total) : null,
          payload: p,
          gravado_em: new Date().toISOString(),
        }));
        for (let j = 0; j < linhas.length; j += 500) {
          const { error } = await admin
            .from("pedidos_cache")
            .upsert(linhas.slice(j, j + 500), { onConflict: "id" });
          if (error) throw new Error(`Erro ao gravar pedidos_cache da noite ${dia}: ${error.message}`);
        }
      }

      // O agregado é refeito pelo banco a partir do detalhe, por noite.
      // Inclui a noite anterior por segurança: um pedido que mudou de
      // status no CardápioWeb pode ter sido regravado.
      const fechados = pedidos.filter((p: any) => p.status === "closed");
      const { error: errVendas } = await admin.rpc("recalcular_vendas_diarias", {
        p_inicio: somarDias(dia, -1),
        p_fim: dia,
      });
      if (errVendas) throw new Error(`Erro ao recalcular vendas_diarias da noite ${dia}: ${errVendas.message}`);
      const { data: agregado } = await admin
        .from("vendas_diarias").select("faturamento_bruto, qtd_pedidos").eq("dia", dia).maybeSingle();
      const faturamentoBruto = round2(Number(agregado?.faturamento_bruto) || 0);

      const { error: errDia } = await admin.from("dias_sincronizados").upsert({
        dia,
        pedidos: pedidos.length,
        sincronizado_em: new Date().toISOString(),
      }, { onConflict: "dia" });
      if (errDia) throw new Error(`Erro ao marcar a noite ${dia}: ${errDia.message}`);

      resultados.push({
        noite: dia,
        faturamento_bruto: faturamentoBruto,
        qtd_pedidos: Number(agregado?.qtd_pedidos) || 0,
        fechados: fechados.length,
        pedidos_guardados: pedidos.length,
      });
    }

    return json({
      ok: true,
      noites_sincronizadas: resultados,
      pulados_ja_sincronizados: jaFeitos,
      ignorados_noite_aberta: ignorados,
    }, 200, corsHeaders);
  } catch (e) {
    return json({ error: String(e instanceof Error ? e.message : e) }, 500, corsHeaders);
  }
});

// ---------------------------------------------------------------------
// Busca histórico + detalhe de uma noite inteira: D 05:00 → D+1 04:59:59
// (horário de Brasília, -03:00)
// ---------------------------------------------------------------------
async function buscarPedidosDaNoite(headersCW: Record<string, string>, dia: string) {
  const hh = String(HORA_VIRADA).padStart(2, "0");
  const hhFim = String(HORA_VIRADA - 1).padStart(2, "0");
  const inicio = `${dia}T${hh}:00:00-03:00`;
  const fim = `${somarDias(dia, 1)}T${hhFim}:59:59-03:00`;

  let pagina = 1;
  let totalPaginas = 1;
  const basicos: any[] = [];
  do {
    if (pagina > 1) await esperar(PAUSA_ENTRE_CONSULTAS);

    const url = new URL(BASE_URL + "/api/partner/v1/orders/history");
    url.searchParams.set("start_date", inicio);
    url.searchParams.set("end_date", fim);
    url.searchParams.append("status[]", "closed");
    url.searchParams.append("status[]", "canceled");
    url.searchParams.set("page", String(pagina));
    url.searchParams.set("per_page", "100");

    const res = await fetch(url.toString(), { headers: headersCW });
    const texto = await res.text();
    let dados: any;
    try {
      dados = JSON.parse(texto);
    } catch {
      if (res.status === 429 || /retry later/i.test(texto)) {
        throw new Error(
          "O CardápioWeb limitou a quantidade de consultas por minuto (máximo de 5 consultas de histórico por minuto) — aguarde cerca de 1 minuto e tente de novo."
        );
      }
      throw new Error(`Resposta inesperada do CardápioWeb: ${texto.slice(0, 200)}`);
    }
    if (!res.ok) throw new Error(`Erro ao buscar histórico da noite ${dia}: ${JSON.stringify(dados)}`);

    basicos.push(...(dados.orders || []));
    totalPaginas = dados.pagination?.total_pages ?? 1;
    pagina++;
  } while (pagina <= totalPaginas);

  // detalhe de cada pedido, em lotes paralelos
  const detalhados: any[] = [];
  for (let i = 0; i < basicos.length; i += TAMANHO_LOTE_DETALHE) {
    const lote = basicos.slice(i, i + TAMANHO_LOTE_DETALHE);
    const resultados = await Promise.all(
      lote.map((p: any) =>
        fetch(`${BASE_URL}/api/partner/v1/orders/${p.id}`, { headers: headersCW })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );
    for (let k = 0; k < resultados.length; k++) {
      // se o detalhe falhar, guarda pelo menos o básico — melhor que perder o pedido
      detalhados.push(resultados[k] ?? lote[k]);
    }
  }
  return detalhados;
}

// ---------------------------------------------------------------------
// A noite de um instante: horário de Brasília (-03:00) menos 5 horas.
// Igual a crm_dia_operacional(ts) no banco. Não depende do TZ do runtime.
function noiteDe(d: Date) {
  return new Date(d.getTime() - (3 + HORA_VIRADA) * 3600 * 1000).toISOString().slice(0, 10);
}
function somarDias(dia: string, n: number) {
  const x = new Date(`${dia}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
function diasDoIntervalo(de: string, ate: string) {
  const dias: string[] = [];
  const inicio = new Date(`${de}T12:00:00Z`);
  const fim = new Date(`${ate}T12:00:00Z`);
  if (isNaN(inicio.getTime()) || isNaN(fim.getTime()) || inicio > fim) return dias;
  const atual = new Date(inicio);
  while (atual <= fim) {
    dias.push(atual.toISOString().slice(0, 10));
    atual.setUTCDate(atual.getUTCDate() + 1);
  }
  return dias;
}
function esperar(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
function round2(n: number) {
  return Math.round((n || 0) * 100) / 100;
}
function json(body: unknown, status: number, extraHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

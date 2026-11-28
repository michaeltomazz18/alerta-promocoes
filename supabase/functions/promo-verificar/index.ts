import { createClient } from "jsr:@supabase/supabase-js@2";
import { extrairPreco } from "./preco.ts";
import { buscarPorNome, type Oferta } from "./busca.ts";
import { analisar, precoHabitual } from "./historico.ts";
import { montarMensagens, publicarResumo, veredito } from "./resumo.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Só aceita páginas https em domínios públicos
function validarUrl(u: string): URL {
  const url = new URL(u);
  const h = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.port || !h.includes(".") || h.includes(":") ||
      /^[\d.]+$/.test(h) || /\.(local|internal|localhost)\.?$/.test(h)) throw new Error("Link não permitido");
  return url;
}

async function baixar(link: string): Promise<string> {
  let url = validarUrl(link);
  const signal = AbortSignal.timeout(15000);
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url, {
      redirect: "manual", signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    const destino = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && destino) {
      await r.body?.cancel();
      url = validarUrl(new URL(destino, url).href);
      continue;
    }
    if (!r.ok || !r.body) { await r.body?.cancel(); throw new Error(`A loja respondeu com erro ${r.status} (pode estar bloqueando robôs)`); }
    const partes: string[] = [];
    const dec = new TextDecoder();
    let tam = 0;
    for await (const c of r.body) {
      partes.push(dec.decode(c, { stream: true }));
      if ((tam += c.length) > 4_000_000) break;
    }
    return partes.join("");
  }
  throw new Error("Redirecionamentos demais");
}

async function discord(webhook: string, content: string) {
  const r = await fetch(webhook, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
  await r.body?.cancel();
  if (!r.ok) throw new Error(`Discord respondeu ${r.status}`);
}

// deno-lint-ignore no-explicit-any
async function verificar(item: any, webhook?: string, chave?: string) {
  const agora = new Date().toISOString();
  let preco: number | null = null;
  let erro: string | null = null;
  let oferta: Oferta | null = null;
  try {
    if (item.url) {
      preco = extrairPreco(await baixar(item.url));
      if (!preco) erro = "Preço não encontrado na página (produto esgotado ou loja não compatível)";
    } else if (!chave) {
      erro = "Configure a chave do SerpApi para buscar por nome";
    } else {
      oferta = await buscarPorNome(item.nome, item.preco_alvo == null ? null : Number(item.preco_alvo), chave, item.termo_busca);
      preco = oferta?.preco ?? null;
      if (!preco) erro = "Nenhuma oferta compatível nas buscas feitas. Tente um nome mais curto";
    }
  } catch (e) { erro = (e as Error).message.slice(0, 200); }
  if (!preco) {
    if (item.preco_atual != null) erro = `Não consegui atualizar nesta tentativa, o preço mostrado é anterior. ${erro}`;
    await db.from("promo_itens").update({ erro, verificado_em: agora }).eq("id", item.id);
    return;
  }
  if (oferta?.corNaoConfirmada) {
    // não entra no histórico nem gera alerta: pode ser outra cor
    await db.from("promo_itens").update({
      oferta_loja: oferta.loja, oferta_titulo: oferta.titulo, oferta_url: oferta.url, termo_busca: oferta.termo ?? null,
      preco_atual: preco, preco_em: agora, verificado_em: agora, erro: null, preco_referencia: null, preco_avisado: null,
      analise: "⚠️ Cor não confirmada: o título do anúncio não informa a cor. Sem análise de histórico",
      veredito: "🟡 Confira a cor no anúncio antes de comprar",
    }).eq("id", item.id);
    return;
  }
  const desde = new Date(Date.now() - 60 * 86400_000).toISOString();
  const { data: leituras, error: falha } = await db.from("promo_precos").select("preco,em")
    .eq("item_id", item.id).gte("em", desde).order("em", { ascending: false }).limit(1000);
  if (falha) return; // sem histórico confiável, tenta de novo na próxima verificação
  const habitual = precoHabitual(leituras ?? []);
  const ref = habitual.valor;
  const alvo = item.preco_alvo == null ? null : Number(item.preco_alvo);
  const parecer = analisar(preco, habitual);
  const emPromo = alvo != null ? preco <= alvo : parecer.boa;
  const analise = [parecer.texto, oferta?.mercado].filter(Boolean).join(". ");
  let avisado = item.preco_avisado == null ? null : Number(item.preco_avisado);
  if (!emPromo) avisado = null;
  else if (avisado == null || preco < avisado) {
    if (!webhook) erro = "Em promoção, mas o webhook do Discord não está configurado";
    else {
      try {
        const motivo = (alvo != null ? `Seu preço-alvo: ${reais(alvo)}\n` : "") + `Análise: ${analise}`;
        const onde = oferta ? `Loja: ${oferta.loja}\nAnúncio: ${oferta.titulo.slice(0, 200)}\n` : "";
        await discord(webhook, `🔥 **Promoção: ${item.nome}**\n${item.lista === "sarah" ? "Pesquisas da Sarah" : "Minhas pesquisas"}\nAgora: **${reais(preco)}**\n${motivo}\n${onde}${item.url ?? oferta?.url}`);
        avisado = preco;
      } catch (e) { erro = "Falha ao avisar no Discord: " + (e as Error).message.slice(0, 120); }
    }
  }
  await db.from("promo_itens").update({
    oferta_loja: oferta?.loja ?? null, oferta_titulo: oferta?.titulo ?? null, oferta_url: oferta?.url ?? null,
    preco_atual: preco, preco_referencia: ref, preco_avisado: avisado, verificado_em: agora, erro, analise,
    preco_em: agora, veredito: veredito(preco, alvo, parecer), termo_busca: oferta?.termo ?? null,
  }).eq("id", item.id);
  await db.from("promo_precos").insert({ item_id: item.id, preco });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método não permitido" }, 405);

  // Autenticação: agendamento (segredo) ou usuário dono logado
  let usuario: string | null = null;
  const segredo = req.headers.get("x-cron-secret");
  if (segredo) {
    const { data } = await db.from("promo_segredo").select("valor").single();
    if (data?.valor !== segredo) return json({ erro: "Não autorizado" }, 401);
  } else {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const { data } = await db.auth.getUser(token);
    if (!data.user) return json({ erro: "Não autorizado" }, 401);
    const { data: dono } = await db.from("promo_donos").select("user_id").eq("user_id", data.user.id).maybeSingle();
    if (!dono) return json({ erro: "Não autorizado" }, 403);
    usuario = data.user.id;
  }

  const corpo = await req.json().catch(() => ({}));

  if (usuario && corpo.testar) {
    const { data } = await db.from("promo_config").select("discord_webhook").eq("user_id", usuario).maybeSingle();
    if (!data?.discord_webhook) return json({ erro: "Salve o webhook primeiro" }, 400);
    try { await discord(data.discord_webhook, "✅ Alerta de promoções conectado!"); }
    catch (e) { return json({ erro: (e as Error).message }, 502); }
    return json({ ok: true });
  }

  let q = db.from("promo_itens").select("*").eq("ativo", true).order("verificado_em", { nullsFirst: true }).limit(60);
  if (usuario) q = q.eq("user_id", usuario);
  if (typeof corpo.item_id === "string") q = q.eq("id", corpo.item_id);
  else {
    if (corpo.lista === "minhas" || corpo.lista === "sarah") q = q.eq("lista", corpo.lista);
    // Buscas por nome gastam cota do SerpApi. No resumo das 08:00, atualiza o que não foi visto há 3 horas;
    // na verificação de 3 em 3 horas, só as nunca verificadas; no botão do site, no máximo uma vez por dia
    const horas = corpo.resumo ? 3 : 23;
    const limite = new Date(Date.now() - horas * 3600_000).toISOString();
    q = q.or(segredo && !corpo.resumo ? "url.not.is.null,verificado_em.is.null"
      : `url.not.is.null,verificado_em.is.null,verificado_em.lt.${limite}`);
  }
  const { data: itens, error } = await q;
  if (error) return json({ erro: "Falha ao ler itens" }, 500);

  const { data: configs } = await db.from("promo_config").select("*");
  const porUsuario = new Map((configs ?? []).map((c) => [c.user_id, c]));

  const inicio = Date.now();
  let feitos = 0;
  for (let i = 0; i < itens.length && Date.now() - inicio < 80_000; i += 6) {
    const lote = itens.slice(i, i + 6);
    await Promise.allSettled(lote.map((it) => verificar(it, porUsuario.get(it.user_id)?.discord_webhook, porUsuario.get(it.user_id)?.serpapi_key)));
    feitos += lote.length;
  }
  if (corpo.resumo) {
    let enviados = 0;
    const falhas: string[] = [];
    for (const c of configs ?? []) {
      if (!c.discord_webhook || (usuario && c.user_id !== usuario)) continue;
      try {
        const lidos = await db.from("promo_itens").select("*").eq("user_id", c.user_id).eq("ativo", true).order("criado_em");
        const anterior = await db.from("promo_resumo").select("mensagens").eq("user_id", c.user_id).maybeSingle();
        if (lidos.error || anterior.error) throw new Error("Falha ao ler o banco");
        await publicarResumo(c.discord_webhook, montarMensagens(lidos.data), anterior.data?.mensagens ?? [], async (ids) => {
          const { error } = await db.from("promo_resumo").upsert({ user_id: c.user_id, mensagens: ids, enviado_em: new Date().toISOString() });
          if (error) console.error("Falha ao guardar o resumo", error.message);
        });
        enviados++;
      } catch (e) { falhas.push((e as Error).message.slice(0, 150)); }
    }
    if (!enviados) return json({ erro: falhas[0] ?? "Salve o webhook do Discord primeiro" }, 502);
    return json({ ok: true, verificados: feitos, resumo: true });
  }
  return json({ ok: true, verificados: feitos });
});

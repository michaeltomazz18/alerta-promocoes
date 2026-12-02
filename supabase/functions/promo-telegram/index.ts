import { createClient } from "jsr:@supabase/supabase-js@2";
import { melhorMomento, montarMomento } from "./momento.ts";
import { melhoresDoLote, montarAviso, montarResumoBusca, normalizar, VALIDADE } from "./oferta.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

// linha da mensagem que mais se parece com o produto, para mostrar no site
function titulo(texto: string, nome: string): string {
  const termos = normalizar(nome).split(" ");
  const pontos = (l: string) => { const p = ` ${normalizar(l)} `; return termos.filter((t) => p.includes(` ${t} `)).length; };
  const linhas = texto.split("\n").map((l) => l.replace(/[*_~`]/g, "").trim()).filter(Boolean);
  return linhas.reduce((melhor, l) => pontos(l) > pontos(melhor) ? l : melhor, linhas[0] ?? "").slice(0, 160);
}

// Recebe mensagens do coletor. Do que virou aviso são guardados o preço, o parecer e uma linha de título,
// para aparecer no site. O restante das mensagens não é gravado.
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "Método não permitido" }, 405);
  const chave = req.headers.get("x-telegram-chave") ?? "";
  if (!/^[a-f0-9]{64}$/.test(chave)) return json({ erro: "Não autorizado" }, 401);
  const { data: config } = await db.from("promo_config").select("user_id,discord_webhook").eq("telegram_chave", chave).maybeSingle();
  if (!config) return json({ erro: "Não autorizado" }, 401);
  if (!config.discord_webhook) return json({ erro: "Webhook do Discord não configurado" }, 400);

  const corpo = await req.json().catch(() => null);
  if (!Array.isArray(corpo?.mensagens) || corpo.mensagens.length > 200) return json({ erro: "Pedido inválido" }, 400);

  const itens = await db.from("promo_itens").select("*").eq("user_id", config.user_id).eq("ativo", true);
  const desde = new Date(Date.now() - VALIDADE).toISOString();
  const vistos = await db.from("promo_tg_vistos").select("chat_id,msg_id,item_id,preco,oculto").eq("user_id", config.user_id)
    .not("titulo", "is", null).gte("criado_em", desde).order("preco").limit(1000);
  if (itens.error || vistos.error) return json({ erro: "Falha ao ler o banco" }, 500);

  // Guarda as ofertas que superam a melhor atual. O aviso só sai no último lote da busca,
  // para chegar uma única mensagem por produto, com o menor preço encontrado.
  let novas = 0, avisos = 0, falhas = 0;
  for (const { item, msg, r, em } of melhoresDoLote(corpo.mensagens, itens.data, vistos.data)) {
    const { error } = await db.from("promo_tg_vistos").upsert({
      user_id: config.user_id, chat_id: msg.chat_id.slice(0, 40), msg_id: msg.msg_id, item_id: item.id, preco: r.preco,
      criado_em: new Date(em).toISOString(), notificado: false, oculto: false,
      chat_nome: String(msg.chat_nome ?? "").slice(0, 80), titulo: titulo(msg.texto, item.nome),
      link: /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(msg.link ?? "") ? msg.link : null,
      veredito: `${r.veredito}. ${r.analise}`, avisos: r.avisos.join(" · ") || null,
    });
    if (error) { console.error("Falha ao registrar oferta", error.message); falhas++; } else novas++;
  }

  let momentos = 0;
  if (corpo.fim === true) {
    const enviar = async (content: string) => {
      try {
        const resposta = await fetch(config.discord_webhook, {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        });
        await resposta.body?.cancel();
        return resposta.ok;
      } catch { return false; }
    };
    const marcar = async (itemId: string) => {
      const { error } = await db.from("promo_tg_vistos").update({ notificado: true })
        .eq("user_id", config.user_id).eq("item_id", itemId).eq("notificado", false);
      if (error) console.error("Falha ao marcar aviso", error.message);
    };
    const enviados = new Set<string>();

    // 1) Melhor momento para comprar: compara a oferta recente com o histórico do site e do Telegram
    const historico = new Date(Date.now() - 60 * 86400_000).toISOString();
    for (const item of itens.data) {
      const site = await db.from("promo_precos").select("preco,em").eq("item_id", item.id)
        .gte("em", historico).order("em", { ascending: false }).limit(1000);
      const tg = await db.from("promo_tg_vistos").select("preco,criado_em,avisos,oculto,link").eq("user_id", config.user_id)
        .eq("item_id", item.id).not("titulo", "is", null).gte("criado_em", historico).order("criado_em", { ascending: false }).limit(1000);
      if (site.error || tg.error) { falhas++; continue; }
      const m = melhorMomento(item, site.data, tg.data);
      if (!m) continue;
      if (!(await enviar(montarMomento(item.nome, m, m.oferta.link)))) { falhas++; enviados.add(item.id); continue; }
      momentos++;
      enviados.add(item.id);
      const { error } = await db.from("promo_itens").update({ momento_preco: m.preco, momento_em: new Date().toISOString() }).eq("id", item.id);
      if (error) console.error("Falha ao guardar o aviso de momento", error.message);
      await marcar(item.id);
    }

    // 2) Aviso curto para as demais ofertas que superaram a melhor anterior
    const pendentes = await db.from("promo_tg_vistos").select("item_id,preco,link").eq("user_id", config.user_id)
      .eq("notificado", false).eq("oculto", false).gte("criado_em", desde).order("preco").limit(500);
    if (pendentes.error) return json({ erro: "Falha ao ler o banco" }, 500);
    for (const p of pendentes.data) {
      const item = itens.data.find((i) => i.id === p.item_id);
      if (!item || enviados.has(p.item_id)) continue;
      enviados.add(p.item_id);
      if (falhas >= 3) break;
      if (!(await enviar(montarAviso(item, { preco: Number(p.preco) }, p.link)))) { falhas++; continue; }
      avisos++;
      await marcar(p.item_id);
    }

    // 3) Busca pedida pelo botão: sempre responde, mesmo sem novidade
    if (corpo.manual === true) {
      const atuais = await db.from("promo_tg_vistos").select("item_id,preco,chat_nome,link").eq("user_id", config.user_id)
        .eq("oculto", false).not("titulo", "is", null).gte("criado_em", desde).order("preco").limit(1000);
      if (atuais.error) falhas++;
      else for (const texto of montarResumoBusca(itens.data, atuais.data, Number(corpo.lidas))) if (!(await enviar(texto))) { falhas++; break; }
    }
  }
  return json({ ok: true, novas, avisos: avisos + momentos, momentos, falhas });
});

import { createClient } from "jsr:@supabase/supabase-js@2";
import { analisarMensagem, montarAviso, normalizar } from "./oferta.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const MAX_AVISOS = 8; // por execução; o restante vai na próxima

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
  const desde = new Date(Date.now() - 86400_000).toISOString();
  const vistos = await db.from("promo_tg_vistos").select("chat_id,msg_id,item_id,preco").eq("user_id", config.user_id).gte("criado_em", desde).limit(1000);
  if (itens.error || vistos.error) return json({ erro: "Falha ao ler o banco" }, 500);

  // não repete a mesma mensagem nem o mesmo produto pelo mesmo preço em 24 horas
  const mensagensVistas = new Set(vistos.data.map((v) => `${v.chat_id}|${v.msg_id}|${v.item_id}`));
  const precosVistos = new Set(vistos.data.map((v) => `${v.item_id}|${Number(v.preco)}`));
  let avisos = 0, falhas = 0;
  for (const msg of corpo.mensagens) {
    if (avisos >= MAX_AVISOS || falhas >= 3) break;
    if (typeof msg?.texto !== "string" || !Number.isSafeInteger(msg.msg_id) || typeof msg.chat_id !== "string") continue;
    const texto = msg.texto.slice(0, 4000);
    for (const item of itens.data) {
      if (avisos >= MAX_AVISOS) break;
      if (mensagensVistas.has(`${msg.chat_id}|${msg.msg_id}|${item.id}`)) continue;
      const r = analisarMensagem(texto, item);
      if (!r || precosVistos.has(`${item.id}|${r.preco}`)) continue;
      try {
        const resposta = await fetch(config.discord_webhook, {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: montarAviso(item, { ...msg, texto }, r), allowed_mentions: { parse: [] } }),
        });
        await resposta.body?.cancel();
        if (!resposta.ok) { falhas++; continue; }
      } catch { falhas++; continue; }
      avisos++;
      precosVistos.add(`${item.id}|${r.preco}`);
      const { error } = await db.from("promo_tg_vistos").insert({ user_id: config.user_id, chat_id: msg.chat_id.slice(0, 40), msg_id: msg.msg_id, item_id: item.id, preco: r.preco,
        chat_nome: String(msg.chat_nome ?? "").slice(0, 80), titulo: titulo(texto, item.nome),
        link: /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(msg.link ?? "") ? msg.link : null,
        veredito: `${r.veredito}. ${r.analise}`, avisos: r.avisos.join(" · ") || null });
      if (error) console.error("Falha ao registrar aviso", error.message);
    }
  }
  return json({ ok: true, avisos, falhas });
});

// Resumo diário no Discord: uma seção por pessoa; apaga o resumo anterior depois de enviar o novo
const PRIMEIROS = ["Keven", "Sarah"];
// o nome é digitado no site: tira o que o Discord trataria como formatação
export const nomeLimpo = (n: unknown) => String(n ?? "").replace(/[*_~`|<>\[\]\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 40) || "Sem nome";
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const quando = (d: string) => new Date(d).toLocaleString("pt-BR", {
  timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const limpar = (s: string) => s.replace(/\s+/g, " ").trim();

export function veredito(preco: number, alvo: number | null, parecer: { boa: boolean; texto: string }): string {
  if (alvo != null) {
    return preco <= alvo ? `🟢 Bom dia para comprar: está dentro do seu preço-alvo de ${brl(alvo)}`
      : `🔴 Ainda não: está acima do seu preço-alvo de ${brl(alvo)}`;
  }
  if (parecer.boa) return "🟢 Bom dia para comprar";
  if (parecer.texto.startsWith("Coletando")) return "⚪ Ainda não dá para saber: falta histórico";
  if (parecer.texto.startsWith("Caro")) return "🔴 Não é um bom dia para comprar";
  return "🟡 Se puder, espere";
}

// deno-lint-ignore no-explicit-any
export function blocoItem(i: any, agora = new Date()): string {
  const linhas = [`**${limpar(i.nome).slice(0, 150)}**`];
  const atual = i.preco_em && agora.getTime() - new Date(i.preco_em).getTime() < 4 * 3600_000;
  if (!atual) {
    linhas.push("⚠️ Não consegui atualizar o preço hoje, então não há recomendação");
    if (i.preco_atual != null && i.preco_em) linhas.push(`Último preço: ${brl(Number(i.preco_atual))} em ${quando(i.preco_em)}`);
    if (i.erro) linhas.push(`Motivo: ${String(i.erro).slice(0, 200)}`);
  } else {
    linhas.push(`Preço: **${brl(Number(i.preco_atual))}**${i.oferta_loja ? ` · ${limpar(i.oferta_loja).slice(0, 60)}` : ""}`);
    if (i.veredito) linhas.push(i.veredito);
    if (i.analise) linhas.push(`Análise: ${String(i.analise).slice(0, 300)}`);
  }
  const link = String(i.url ?? i.oferta_url ?? "").replace(/[<>\s]/g, "");
  const completo = [...linhas, `[Ver oferta](<${link}>)`].join("\n");
  return link.startsWith("https://") && completo.length <= 1800 ? completo : linhas.join("\n");
}

// Divide em mensagens dentro do limite de 2000 caracteres do Discord
// deno-lint-ignore no-explicit-any
export function montarMensagens(itens: any[], agora = new Date()): string[] {
  const data = agora.toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit" });
  const saida: string[] = [];
  const posicao = (p: string) => PRIMEIROS.includes(p) ? PRIMEIROS.indexOf(p) : PRIMEIROS.length;
  const pessoas = [...new Set<string>(itens.map((i) => i.lista))].sort((a, b) => posicao(a) - posicao(b) || a.localeCompare(b, "pt-BR"));
  if (!pessoas.length) return [`📋 __**Radar de Promoções**__ · ${data}\n\nNenhum produto ativo.`];
  for (const pessoa of pessoas) {
    const titulo = `📋 __**Pesquisas de ${nomeLimpo(pessoa)}**__ · ${data}`;
    const blocos = itens.filter((i) => i.lista === pessoa).map((i) => blocoItem(i, agora));
    let atual = titulo;
    for (const b of blocos) {
      if (atual.length + b.length + 2 > 1950) { saida.push(atual); atual = `${titulo} (continuação)`; }
      atual += `\n\n${b}`;
    }
    saida.push(atual);
  }
  return saida;
}

export async function publicarResumo(webhook: string, mensagens: string[], antigas: string[],
  salvar: (ids: string[]) => Promise<void>, buscar: typeof fetch = fetch) {
  const novas: string[] = [];
  const apagar = async (id: string) => {
    try {
      const r = await buscar(`${webhook}/messages/${id}`, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(10000) });
      await r.body?.cancel();
      return r.ok || r.status === 404;
    } catch { return false; }
  };
  try {
    for (const content of mensagens) {
      const r = await buscar(`${webhook}?wait=true`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      });
      if (!r.ok) { await r.body?.cancel(); throw new Error(`Discord respondeu ${r.status}`); }
      novas.push(String((await r.json()).id));
    }
  } catch (e) {
    // envio incompleto: mantém o resumo anterior e guarda o que saiu para apagar na próxima vez
    await salvar([...antigas, ...novas]);
    throw e;
  }
  const sobraram: string[] = [];
  for (const id of antigas) if (!(await apagar(id))) sobraram.push(id);
  await salvar([...sobraram, ...novas]);
}

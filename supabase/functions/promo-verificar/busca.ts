import { mediana } from "./historico.ts";

// Busca por nome no Google Shopping (via SerpApi) e escolhe a oferta mais barata compatível
export type Oferta = { preco: number; titulo: string; loja: string; url: string; mercado?: string };

const normalizar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/(\d)\s+(tb|gb|mhz|hz|w|pol)\b/g, "$1$2").replace(/[^a-z0-9]+/g, " ").trim();

const DESCARTAR = ["usado", "seminovo", "recondicionado", "remanufaturado", "open box"];

// deno-lint-ignore no-explicit-any
export function escolherOferta(resultados: any[], consulta: string, alvo: number | null): Oferta | null {
  const termos = normalizar(consulta).split(" ");
  const compativeis: Oferta[] = [];
  for (const r of resultados) {
    const titulo = String(r.title ?? "");
    const palavras = ` ${normalizar(titulo)} `;
    const preco = Number(r.extracted_price);
    const url = String(r.product_link ?? r.link ?? "");
    if (!(preco > 0) || !url.startsWith("https://") || r.second_hand_condition) continue;
    if (!termos.every((t) => palavras.includes(` ${t} `))) continue;
    if (DESCARTAR.some((d) => palavras.includes(` ${d} `) && !termos.includes(d))) continue;
    compativeis.push({ preco, titulo, loja: String(r.source ?? "Loja"), url });
  }
  if (!compativeis.length) return null;
  // muito abaixo do esperado costuma ser acessório, anúncio errado ou golpe
  const piso = alvo != null ? alvo * 0.4 : mediana(compativeis.map((o) => o.preco)) * 0.5;
  const validas = compativeis.filter((o) => o.preco >= piso).sort((a, b) => a.preco - b.preco);
  if (!validas.length) return null;
  // retrato do momento: compara a mais barata com os outros anúncios de hoje (só informativo)
  let mercado: string | undefined;
  if (validas.length >= 3) {
    const meio = mediana(validas.map((o) => o.preco));
    mercado = `Hoje: ${Math.round((1 - validas[0].preco / meio) * 100)}% abaixo do preço do meio entre ${validas.length} anúncios compatíveis`;
  }
  return { ...validas[0], mercado };
}

export async function buscarPorNome(consulta: string, alvo: number | null, chave: string): Promise<Oferta | null> {
  const p = new URLSearchParams({
    engine: "google_shopping", q: consulta, gl: "br", hl: "pt-br", google_domain: "google.com.br", api_key: chave,
  });
  let r: Response;
  // a mensagem de erro original pode conter a URL com a chave, por isso é substituída
  try { r = await fetch(`https://serpapi.com/search.json?${p}`, { signal: AbortSignal.timeout(30000) }); }
  catch { throw new Error("Não foi possível falar com o SerpApi"); }
  const dados = await r.json().catch(() => null);
  if (r.status === 401) throw new Error("Chave do SerpApi inválida");
  if (r.status === 429) throw new Error("Limite de buscas do SerpApi atingido");
  if (!r.ok || !dados) throw new Error(`SerpApi respondeu com erro ${r.status}`);
  return escolherOferta(dados.shopping_results ?? [], consulta, alvo);
}

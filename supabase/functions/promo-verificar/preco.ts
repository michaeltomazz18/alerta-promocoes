// Extração de preço a partir do HTML de uma página de produto
export function paraNumero(v: unknown): number | null {
  if (typeof v === "number") return v > 0 ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[^\d.,]/g, "");
  if (s.includes(",") && s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// deno-lint-ignore no-explicit-any
function acharProdutos(no: any, saida: any[] = [], nivel = 0): any[] {
  if (!no || typeof no !== "object" || nivel > 8) return saida;
  if (Array.isArray(no)) { for (const x of no) acharProdutos(x, saida, nivel + 1); return saida; }
  if ([no["@type"]].flat().some((t) => t === "Product" || t === "ProductGroup")) saida.push(no);
  for (const k of ["@graph", "mainEntity", "hasVariant"]) acharProdutos(no[k], saida, nivel + 1);
  return saida;
}

export function extrairPreco(html: string): number | null {
  // 1) JSON-LD (considera só o primeiro produto, para não pegar itens relacionados)
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let dados;
    try { dados = JSON.parse(m[1].trim()); } catch { continue; }
    const produto = acharProdutos(dados).find((p) => p.offers);
    if (!produto) continue;
    const precos: number[] = [];
    for (const o of [produto.offers].flat()) {
      if (String(o?.availability ?? "").includes("OutOfStock")) continue;
      if (o?.priceCurrency && o.priceCurrency !== "BRL") continue;
      const p = paraNumero(o?.price ?? o?.lowPrice ?? o?.priceSpecification?.price);
      if (p) precos.push(p);
    }
    return precos.length ? Math.min(...precos) : null;
  }
  // 2) meta tags
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/(?:property|itemprop|name)=["'](?:product:price:amount|og:price:amount|price)["']/i.test(tag)) continue;
    const p = paraNumero(tag.match(/content=["']([^"']+)["']/i)?.[1]);
    if (p) return p;
  }
  return null;
}

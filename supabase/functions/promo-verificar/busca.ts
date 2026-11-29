import { mediana } from "./historico.ts";

// Busca por nome no Google Shopping (via SerpApi) e escolhe a oferta mais barata compatível
export type Oferta = { preco: number; titulo: string; loja: string; url: string; mercado?: string; termo?: string; corNaoConfirmada?: boolean };

const normalizar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/\bc\//g, "com ").replace(/\b(fan|cooler|ventoinha)s\b/g, "$1")
  .replace(/(\d)\s+(tb|gb|mhz|hz|w|pol|mm|cm)\b/g, "$1$2").replace(/[^a-z0-9]+/g, " ")
  .replace(/\b(white|branca)\b/g, "branco").replace(/\b(black|preta)\b/g, "preto").trim();

// palavras que os anúncios costumam omitir: não são exigidas no título
const OPCIONAIS = ["com", "de", "da", "do", "para", "e", "pwm", "placa", "video", "gaming", "full", "modular"];
const CORES_PEDIDAS = ["branco", "preto"];
const CITA_COR = / (branco|preto|ice|snow|rosa|pink|vermelho|azul|roxo|verde|cinza|prata) /;
// em nomes de modelo, estas palavras também indicam a versão branca
const APELIDOS: Record<string, string[]> = { branco: ["ice", "snow"] };

// Versão curta para quando o nome completo não acha nada: tira "kit N", medidas e acessórios
export function simplificar(consulta: string): string {
  return normalizar(consulta).replace(/\bkit( com)?( \d+)?\b/g, " ").split(" ")
    .filter((t) => t && !OPCIONAIS.includes(t) && !["controladora", "branco", "preto", "full", "modular"].includes(t) && !/^\d+(mm|cm)$/.test(t)).join(" ");
}

// Anúncio de conjunto (kit, PC montado, processador + placa-mãe) quando a procura é por uma peça só
const CPU = / (ryzen [3579] (pro )?\d{4}[a-z0-9]*|i[3579] \d{4,5}[a-z]*) /;
const PLACA_MAE = / (placa mae|motherboard|(a[356]20|b[3-8][567]0|x[3-8]70|h[3-8][1-7]0|z[3-8][79]0)[a-z]?) /;
export function ehConjunto(textoOriginal: string, textoNormalizado: string, nomeNormalizado: string): boolean {
  const t = ` ${textoNormalizado} `, n = ` ${nomeNormalizado} `;
  const montado = / (pc gamer|pc completo|computador|notebook|laptop) /;
  if (montado.test(t) && !montado.test(n)) return true;
  // em memórias, "kit" costuma ser só o par de módulos
  if (/ (kit|combo) /.test(t) && !/ (kit|combo) | ddr\d/.test(n)) return true;
  if (/ (kit|combo) (de )?(upgrade|processador|placa) /.test(t) && !/ (kit|combo) /.test(n)) return true;
  if (/\S\s+\+\s+(\S+\s+){0,3}?(placa|processador|ryzen|core i\d|mem[oó]ria|ssd|[abhxz]\d{3}m?\b)/i.test(textoOriginal) && !n.includes(" kit ")) return true;
  const procuraCpu = CPU.test(n) || n.includes(" processador ");
  const procuraPlaca = !procuraCpu && PLACA_MAE.test(n);
  return (procuraCpu && PLACA_MAE.test(t)) || (procuraPlaca && CPU.test(t));
}

const DESCARTAR = ["usado", "seminovo", "recondicionado", "remanufaturado", "open box"];

// deno-lint-ignore no-explicit-any
export function escolherOferta(resultados: any[], consulta: string, alvo: number | null, semCor = false): Oferta | null {
  const nome = normalizar(consulta);
  const memoria = /\bddr\d/.test(nome); // em memórias, os anúncios variam entre "Memória", "RAM" ou nenhum dos dois
  const termos = nome.split(" ").filter((t) => !OPCIONAIS.includes(t) && !(memoria && (t === "ram" || t === "memoria"))
    && !(semCor && CORES_PEDIDAS.includes(t)));
  const compativeis: Oferta[] = [];
  for (const r of resultados) {
    const titulo = String(r.title ?? "");
    const palavras = ` ${normalizar(titulo)} `;
    const preco = Number(r.extracted_price);
    const url = String(r.product_link ?? r.link ?? "");
    if (!(preco > 0) || !url.startsWith("https://") || r.second_hand_condition) continue;
    if (!termos.every((t) => [t, ...(APELIDOS[t] ?? [])].some((v) => palavras.includes(` ${v} `)))) continue;
    if (semCor && CITA_COR.test(palavras)) continue; // se o anúncio cita uma cor, ela precisa ser a pedida
    if (DESCARTAR.some((d) => palavras.includes(` ${d} `) && !termos.includes(d))) continue;
    if (ehConjunto(titulo, palavras.trim(), nome)) continue;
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

async function pesquisar(termo: string, chave: string) {
  const p = new URLSearchParams({
    engine: "google_shopping", q: termo, gl: "br", hl: "pt-br", google_domain: "google.com.br", api_key: chave,
  });
  let r: Response;
  // a mensagem de erro original pode conter a URL com a chave, por isso é substituída
  try { r = await fetch(`https://serpapi.com/search.json?${p}`, { signal: AbortSignal.timeout(30000) }); }
  catch { throw new Error("Não foi possível falar com o SerpApi"); }
  const dados = await r.json().catch(() => null);
  if (r.status === 401) throw new Error("Chave do SerpApi inválida");
  if (r.status === 429) throw new Error("Limite de buscas do SerpApi atingido");
  if (!r.ok || !dados) throw new Error(`SerpApi respondeu com erro ${r.status}`);
  return dados.shopping_results ?? [];
}

// Tenta, nesta ordem: o termo que funcionou da última vez, o nome completo e o nome simplificado.
// Cada tentativa gasta 1 busca. O filtro sempre usa o nome original.
export function tentativas(consulta: string, anterior?: string | null): string[] {
  return [...new Set([anterior ?? "", normalizar(consulta), simplificar(consulta)])].filter(Boolean);
}

export async function buscarPorNome(consulta: string, alvo: number | null, chave: string, anterior?: string | null,
  procurar: (termo: string, chave: string) => Promise<unknown[]> = pesquisar): Promise<Oferta | null> {
  const vistos: { termo: string; resultados: unknown[] }[] = [];
  for (const termo of tentativas(consulta, anterior)) {
    const resultados = await procurar(termo, chave);
    const oferta = escolherOferta(resultados, consulta, alvo);
    if (oferta) return { ...oferta, termo };
    vistos.push({ termo, resultados });
  }
  // Pediu uma cor e nenhum título confirma: usa anúncios que não citam cor nenhuma, com aviso (sem gastar buscas)
  if (!normalizar(consulta).split(" ").some((t) => CORES_PEDIDAS.includes(t))) return null;
  for (const v of vistos) {
    const oferta = escolherOferta(v.resultados, consulta, alvo, true);
    if (oferta) return { ...oferta, mercado: undefined, termo: v.termo, corNaoConfirmada: true };
  }
  return null;
}

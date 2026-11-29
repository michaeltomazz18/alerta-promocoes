// Compara mensagens de grupos do Telegram com os produtos monitorados (regras fixas, sem IA)
export const normalizar = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/\bc\//g, "com ").replace(/\b(fan|cooler|ventoinha)s\b/g, "$1")
  .replace(/(\d)\s+(tb|gb|mhz|hz|w|pol|mm|cm)\b/g, "$1$2").replace(/[^a-z0-9]+/g, " ")
  .replace(/\b(white|branca)\b/g, "branco").replace(/\b(black|preta)\b/g, "preto").trim();

const OPCIONAIS = ["com", "de", "da", "do", "para", "e", "pwm", "placa", "video", "gaming", "full", "modular"];
const CORES = ["branco", "preto"];
const CITA_COR = / (branco|preto|ice|snow|rosa|pink|vermelho|azul|roxo|verde|cinza|prata) /;
const APELIDOS: Record<string, string[]> = { branco: ["ice", "snow"] };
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
const DESCARTAR = / (usado|seminovo|recondicionado|remanufaturado|open box) /;

// Os termos precisam estar em até 3 linhas seguidas, para não misturar produtos de uma lista
export function combina(texto: string, nome: string): { cor: boolean } | null {
  const procurado = normalizar(nome);
  const memoria = /\bddr\d/.test(procurado);
  const todos = procurado.split(" ").filter((t) => !OPCIONAIS.includes(t) && !(memoria && (t === "ram" || t === "memoria")));
  const cor = todos.find((t) => CORES.includes(t));
  const termos = todos.filter((t) => !CORES.includes(t));
  if (!termos.length) return null;
  const inteiro = ` ${normalizar(texto)} `;
  if (DESCARTAR.test(inteiro) || ehConjunto(texto, inteiro.trim(), procurado)) return null;
  const linhas = texto.split("\n").map(normalizar).filter(Boolean);
  for (let i = 0; i < linhas.length; i++) {
    const trecho = ` ${linhas.slice(i, i + 3).join(" ")} `;
    if (!termos.every((t) => trecho.includes(` ${t} `))) continue;
    if (!cor) return { cor: true };
    if ([cor, ...(APELIDOS[cor] ?? [])].some((v) => trecho.includes(` ${v} `))) return { cor: true };
    if (!CITA_COR.test(trecho)) return { cor: false };
  }
  return null;
}

// Valores em R$, ignorando preço antigo ("de R$"), parcela, cupom, desconto e frete
export function precos(texto: string): number[] {
  const saida: number[] = [];
  for (const m of texto.matchAll(/R\$[\s*_~]*(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?/gi)) {
    const antes = texto.slice(Math.max(0, m.index - 20), m.index).toLowerCase().replace(/[*_~]/g, "");
    const depois = texto.slice(m.index + m[0].length, m.index + m[0].length + 20).toLowerCase();
    if (/(\bde:?\s*|\d+\s*x\s*(de\s*)?|cupom( de)?:?\s*|desconto de\s*|economize\s*|frete:?\s*)$/.test(antes)) continue;
    if (/^[\s*_~]*(off\b|de desconto|de cashback|de volta)/.test(depois)) continue;
    const n = Number(m[1].replace(/\./g, "") + (m[2] ?? "").replace(",", "."));
    if (n > 0) saida.push(n);
  }
  return saida;
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (f: number) => `${Math.round(Math.abs(f) * 100)}%`;
const numero = (v: unknown) => v == null ? null : Number(v);

// deno-lint-ignore no-explicit-any
export function analisarMensagem(texto: string, item: any) {
  const achou = combina(texto, item.nome);
  if (!achou) return null;
  const alvo = numero(item.preco_alvo), habitual = numero(item.preco_referencia), ultimo = numero(item.preco_atual);
  const base = habitual ?? ultimo ?? alvo;
  const valores = precos(texto);
  // valor muito pequeno em relação ao esperado costuma ser cupom ou acessório
  const validos = base == null ? valores : valores.filter((v) => v >= base * 0.35);
  if (!validos.length) return null;
  const preco = Math.min(...validos);
  const compara = (ref: number, rotulo: string) => {
    const d = 1 - preco / ref;
    return Math.abs(d) < 0.02 ? `Igual ao ${rotulo} (${brl(ref)})`
      : `${pct(d)} ${d > 0 ? "abaixo" : "acima"} do ${rotulo} (${brl(ref)})`;
  };
  let veredito: string, analise: string;
  if (alvo != null) {
    veredito = preco <= alvo ? "🟢 Dentro do seu preço-alvo" : "🔴 Acima do seu preço-alvo";
    analise = compara(alvo, "preço-alvo");
  } else if (habitual != null) {
    veredito = preco <= habitual * 0.9 ? "🟢 Parece uma boa oferta" : preco > habitual * 1.02 ? "🔴 Não compensa agora" : "🟡 Perto do normal";
    analise = compara(habitual, "preço habitual");
  } else if (ultimo != null) {
    veredito = preco < ultimo * 0.98 ? "🟡 Mais barata que a do radar, mas ainda sem histórico" : "⚪ Sem vantagem clara, ainda sem histórico";
    analise = compara(ultimo, "último preço do radar");
  } else {
    veredito = "⚪ Sem preço salvo para comparar";
    analise = "O radar ainda não tem preço deste produto";
  }
  const avisos: string[] = [];
  if (!achou.cor) avisos.push("⚠️ A mensagem não confirma a cor");
  if (base != null && preco < base * 0.6) avisos.push("⚠️ Muito abaixo do esperado: confira o produto e a loja");
  if (valores.length > 3) avisos.push("⚠️ Mensagem com vários valores: confira qual é o preço");
  return { preco, veredito, analise, avisos };
}

const limpar = (s: string) => s.replace(/\s+/g, " ").trim();

// deno-lint-ignore no-explicit-any
export function montarAviso(item: any, msg: any, r: NonNullable<ReturnType<typeof analisarMensagem>>): string {
  const link = /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(msg.link ?? "") ? `\n[Abrir no Telegram](<${msg.link}>)` : "";
  // crases removidas para o trecho não escapar do bloco de código
  const trecho = String(msg.texto).replace(/`/g, "'").trim().slice(0, 700);
  return [
    `📨 **Telegram: ${limpar(item.nome).slice(0, 150)}**`,
    item.lista === "sarah" ? "Pesquisas da Sarah" : "Minhas pesquisas",
    `Preço lido na mensagem: **${brl(r.preco)}**`, r.veredito, `Análise: ${r.analise}`, ...r.avisos,
    `Grupo: ${limpar(String(msg.chat_nome ?? "")).slice(0, 80)}`,
    "```\n" + trecho + "\n```",
  ].join("\n") + link;
}

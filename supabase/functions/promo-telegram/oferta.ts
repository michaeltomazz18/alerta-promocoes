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
  // máquina completa (notebook, PC): cita processador junto com tela, SSD, RAM ou Windows, e o que se procura não é o processador
  const processador = / (core ultra|intel core|core i[3579]|ryzen [3579]) /;
  if (processador.test(t) && (/ (tela|ssd|windows|ram|notebook|gamer) /.test(t) || /\d\s*(gb|tb) ram|ram \d/.test(t)) &&
      !processador.test(n) && !CPU.test(n) && !n.includes(" processador ")) return true;
  if (/ (predator|helios|nitro|legion|loq|ideapad|vivobook|alienware|zephyrus|victus|omen|katana|cyborg|thinkpad|inspiron) /.test(t) && !/ (predator|helios|nitro|legion|loq|ideapad|vivobook|alienware|zephyrus|victus|omen|katana|cyborg|thinkpad|inspiron) /.test(n)) return true;
  // em memórias, "kit" costuma ser só o par de módulos
  if (/ (kit|combo) /.test(t) && !/ (kit|combo) | ddr\d/.test(n)) return true;
  if (/ (kit|combo) (de )?(upgrade|processador|placa) /.test(t) && !/ (kit|combo) /.test(n)) return true;
  if (/\S\s+\+\s+(\S+\s+){0,3}?(placa|processador|ryzen|core i\d|mem[oó]ria|ssd|[abhxz]\d{3}m?\b)/i.test(textoOriginal) && !n.includes(" kit ")) return true;
  const procuraCpu = CPU.test(n) || n.includes(" processador ");
  const procuraPlaca = !procuraCpu && PLACA_MAE.test(n);
  return (procuraCpu && PLACA_MAE.test(t)) || (procuraPlaca && CPU.test(t));
}
// Versão diferente do mesmo número de modelo (5070 Ti, 5070 Super, 7800 XT...) só vale se foi pedida
const VARIACOES = ["ti", "super", "xt", "xtx", "gre"];
export function outraVariacao(textoNormalizado: string, nomeNormalizado: string): boolean {
  const t = ` ${textoNormalizado} `, termos = nomeNormalizado.split(" ");
  return termos.filter((x) => /^\d{3,4}$/.test(x)).some((m) =>
    VARIACOES.some((v) => !termos.includes(v) && (t.includes(` ${m} ${v} `) || t.includes(` ${m}${v} `))));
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
    if (!termos.every((t) => trecho.includes(` ${t} `)) || outraVariacao(trecho.trim(), procurado)) continue;
    if (!cor) return { cor: true };
    if ([cor, ...(APELIDOS[cor] ?? [])].some((v) => trecho.includes(` ${v} `))) return { cor: true };
    if (!CITA_COR.test(trecho)) return { cor: false };
  }
  return null;
}

// Valores ("R$ 99" ou "99 reais"), ignorando preço antigo ("de R$"), parcela, cupom, desconto e frete
export function precos(texto: string): number[] {
  const saida: number[] = [];
  const NUM = String.raw`(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?`;
  for (const m of texto.matchAll(new RegExp(String.raw`R\$[\s*_~]*${NUM}|(?<![\d.,$])(?<!R\$ )${NUM}[\s*_~]*reais\b`, "gi"))) {
    const antes = texto.slice(Math.max(0, m.index - 20), m.index).toLowerCase().replace(/[*_~]/g, "");
    const depois = texto.slice(m.index + m[0].length, m.index + m[0].length + 20).toLowerCase();
    if (/(\bde:?\s*|\d+\s*x\s*(de\s*)?|cupom( de)?:?\s*|desconto de\s*|economize\s*|frete:?\s*)$/.test(antes)) continue;
    if (/^[\s*_~]*(off\b|de desconto|de cashback|de volta)/.test(depois)) continue;
    const n = Number((m[1] ?? m[3]).replace(/\./g, "") + (m[2] ?? m[4] ?? "").replace(",", "."));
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

// Aviso curto no Discord: componente, valor e link da mensagem (os detalhes ficam no site)
export function montarAviso(item: { nome: string }, r: { preco: number }, link?: unknown): string {
  const valido = typeof link === "string" && /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(link);
  return `**${limpar(item.nome).slice(0, 150)}**: ${brl(r.preco)}` + (valido ? `\n[Ver oferta](<${link}>)` : "");
}

// Resumo enviado quando a busca é pedida pelo botão: a melhor oferta de cada produto nas últimas 48 horas
// deno-lint-ignore no-explicit-any
export function montarResumoBusca(itens: any[], ofertas: any[], lidas: number): string[] {
  const nomeSeguro = (s: unknown) => String(s ?? "").replace(/[*_~`|<>\[\]\\]/g, "").replace(/\s+/g, " ").trim();
  const cabecalho = `📲 **Busca no Telegram concluída**\n${Number.isFinite(lidas) && lidas > 0 ? `${lidas} mensagens lidas. ` : ""}Melhor oferta de cada produto nas últimas 48 horas:`;
  const linhas = itens.map((item) => {
    const o = ofertas.find((x) => x.item_id === item.id);
    const nome = `**${limpar(item.nome).slice(0, 80)}**`;
    if (!o) return `${nome}: nenhuma oferta encontrada`;
    const link = typeof o.link === "string" && /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(o.link) ? ` · [Ver oferta](<${o.link}>)` : "";
    const grupo = nomeSeguro(o.chat_nome).slice(0, 40);
    return `${nome}: ${brl(Number(o.preco))}${grupo ? ` (${grupo})` : ""}${link}`;
  });
  const saida: string[] = [];
  let atual = cabecalho;
  for (const l of linhas) {
    if (atual.length + l.length + 1 > 1900) { saida.push(atual); atual = "📲 **Busca no Telegram** (continuação)"; }
    atual += `\n${l}`;
  }
  saida.push(atual);
  return saida;
}

export const VALIDADE = 48 * 3600_000; // depois disso a oferta deixa de ser "a atual"

// Para cada produto, a mensagem mais barata do lote que supera a melhor oferta ainda válida.
// Preço suspeito ou mensagem com vários valores não vira "melhor": um engano bloquearia as ofertas reais.
// deno-lint-ignore no-explicit-any
export function melhoresDoLote(mensagens: any[], itens: any[], existentes: any[], agora = Date.now()) {
  const saida = [];
  for (const item of itens) {
    const doItem = existentes.filter((v) => v.item_id === item.id);
    const ocultas = doItem.filter((v) => v.oculto);
    let limite = Math.min(Infinity, ...doItem.filter((v) => !v.oculto).map((v) => Number(v.preco)));
    let melhor = null;
    for (const msg of mensagens) {
      if (typeof msg?.texto !== "string" || !Number.isSafeInteger(msg.msg_id) || typeof msg.chat_id !== "string") continue;
      const em = Number(msg.data) * 1000;
      if (!(em >= agora - VALIDADE && em <= agora + 3600_000)) continue;
      const texto = msg.texto.slice(0, 4000);
      const r = analisarMensagem(texto, item);
      if (!r || r.preco >= limite || r.avisos.some((a) => /Muito abaixo|vários valores/.test(a))) continue;
      if (ocultas.some((v) => Number(v.preco) === r.preco || (v.chat_id === msg.chat_id && Number(v.msg_id) === msg.msg_id))) continue;
      limite = r.preco;
      melhor = { item, msg: { ...msg, texto }, r, em };
    }
    if (melhor) saida.push(melhor);
  }
  return saida;
}

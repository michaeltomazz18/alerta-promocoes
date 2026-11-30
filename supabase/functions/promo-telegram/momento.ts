// Decide se agora é um bom momento para comprar, juntando o histórico do site e do Telegram
import { analisar, mediana, precoHabitual } from "./historico.ts";

export const FRESCA = 12 * 3600_000; // oferta mais antiga que isso pode já ter acabado
const REPETIR = 48 * 3600_000; // depois disso, o mesmo preço volta a ser uma oportunidade nova

type Leitura = { preco: number | string; em: string };
// deno-lint-ignore no-explicit-any
type Oferta = any;

const confiavel = (o: Oferta) => !/Muito abaixo|vários valores/.test(o.avisos ?? "");
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string | number) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });

// Menor preço de cada dia, sem os dias muito fora da curva (kit ou produto errado no histórico)
export function semAbsurdos(leituras: Leitura[]): Leitura[] {
  const menores = new Map<string, Leitura>();
  for (const l of leituras) {
    const atual = menores.get(dia(l.em));
    if (!atual || Number(l.preco) < Number(atual.preco)) menores.set(dia(l.em), l);
  }
  const dias = [...menores.values()];
  if (!dias.length) return [];
  const meio = mediana(dias.map((l) => Number(l.preco)));
  return dias.filter((l) => Number(l.preco) >= meio * 0.55 && Number(l.preco) <= meio * 1.6);
}

// deno-lint-ignore no-explicit-any
export function melhorMomento(item: any, leiturasSite: Leitura[], ofertas: Oferta[], agora = new Date()) {
  const validas = ofertas.filter((o) => !o.oculto && confiavel(o));
  const recente = validas.filter((o) => agora.getTime() - Date.parse(o.criado_em) <= FRESCA)
    .sort((a, b) => Number(a.preco) - Number(b.preco))[0];
  if (!recente) return null;
  const preco = Number(recente.preco);
  const alvo = item.preco_alvo == null ? null : Number(item.preco_alvo);
  let motivo: string;
  if (alvo != null) {
    if (preco > alvo) return null;
    motivo = `Dentro do seu preço-alvo (${brl(alvo)})`;
  } else {
    const h = precoHabitual(semAbsurdos([...leiturasSite, ...validas.map((o) => ({ preco: o.preco, em: o.criado_em }))]), agora);
    if (!analisar(preco, h).boa || h.valor == null || h.minimo == null) return null;
    motivo = `${Math.round((1 - preco / h.valor) * 100)}% abaixo do habitual (${brl(h.valor)}, ${h.dias} dias de histórico)` +
      (preco < h.minimo ? ". Menor preço já registrado" : "");
  }
  // já avisado: só repete se ficar mais barato ou depois de 48 horas
  if (item.momento_em && agora.getTime() - Date.parse(item.momento_em) < REPETIR && preco >= Number(item.momento_preco)) return null;
  return { oferta: recente, preco, motivo, semCor: /não confirma a cor/.test(recente.avisos ?? "") };
}

export function montarMomento(nome: string, m: { preco: number; motivo: string; semCor: boolean }, link?: unknown): string {
  const valido = typeof link === "string" && /^https:\/\/t\.me\/[A-Za-z0-9_\/]+$/.test(link);
  return `🟢 **Melhor momento para comprar**\n**${nome.replace(/\s+/g, " ").trim().slice(0, 150)}**: ${brl(m.preco)}\n${m.motivo}` +
    (m.semCor ? "\n⚠️ A mensagem não confirma a cor" : "") + (valido ? `\n[Ver oferta](<${link}>)` : "");
}

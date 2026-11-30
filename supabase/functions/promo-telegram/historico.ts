// Compara com o histórico: o "preço habitual" é a mediana do menor preço de cada dia anterior
export const DIAS_MINIMOS = 3;

export function mediana(v: number[]): number {
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });

export function precoHabitual(leituras: { preco: number | string; em: string }[], agora = new Date()) {
  const menores = new Map<string, number>();
  for (const l of leituras) {
    const d = dia(new Date(l.em));
    if (d === dia(agora)) continue; // o dia atual não entra na comparação
    menores.set(d, Math.min(Number(l.preco), menores.get(d) ?? Infinity));
  }
  const dias = menores.size;
  if (!dias) return { dias, valor: null, minimo: null, oscilacao: 0 };
  const precos = [...menores.values()];
  const m = mediana(precos);
  return {
    dias, valor: Math.round(m * 100) / 100, minimo: Math.min(...precos),
    // quanto o preço costuma se afastar do habitual (desvio absoluto mediano, em fração)
    oscilacao: mediana(precos.map((p) => Math.abs(p - m))) / m,
  };
}

const pct = (f: number) => `${Math.round(f * 100)}%`;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Decide sozinho se é uma boa oferta. Exige as duas condições:
// 1) desconto sobre o habitual maior que a variação normal (entre 5% e 15%)
// 2) preço no máximo 2% acima do menor já visto no período
export function analisar(preco: number, h: ReturnType<typeof precoHabitual>) {
  if (h.valor == null || h.minimo == null || h.dias < DIAS_MINIMOS) {
    return { boa: false, texto: `Coletando histórico: ${h.dias} de ${DIAS_MINIMOS} dias` };
  }
  const desconto = 1 - preco / h.valor;
  const corte = Math.min(0.15, Math.max(0.05, 2 * h.oscilacao));
  const base = `habitual de ${brl(h.valor)}, ${h.dias} dias de histórico`;
  if (desconto >= corte - 1e-9 && preco <= h.minimo * 1.02) {
    const nivel = preco < h.minimo ? "Ótima oferta: menor preço registrado" : "Boa oferta";
    return { boa: true, texto: `${nivel}. ${pct(desconto)} abaixo do ${base}` };
  }
  if (desconto >= corte - 1e-9) return { boa: false, texto: `Abaixo do habitual, mas já esteve por ${brl(h.minimo)}. Vale esperar` };
  if (desconto <= -0.02) return { boa: false, texto: `Caro agora: ${pct(-desconto)} acima do ${base}` };
  return { boa: false, texto: `Preço dentro do normal (${base})` };
}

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
  return { dias, valor: dias ? Math.round(mediana([...menores.values()]) * 100) / 100 : null };
}

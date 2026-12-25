/** Lê número digitado no padrão brasileiro: "28,5", "1.200", "1.200,50". */
export function lerNumero(texto: string): number {
  const t = texto.trim().replace(/\s/g, '');
  if (!t) return NaN;
  let limpo = t;
  if (t.includes(',')) limpo = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) limpo = t.replace(/\./g, '');
  return /^\d*\.?\d+$|^\d+\.$/.test(limpo) ? Number(limpo) : NaN;
}

/** Número para dentro de um campo de edição (sem ponto de milhar). */
export function paraCampo(n: number): string {
  return Number.isFinite(n) ? String(n).replace('.', ',') : '';
}

/** Número para leitura: 1234.5 vira "1.234,5". */
export function mostrar(n: number, casasMax = 2): string {
  if (!Number.isFinite(n)) return '–';
  const [int, dec] = Math.abs(n).toFixed(casasMax).split('.');
  const milhar = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const decimal = dec?.replace(/0+$/, '');
  return (n < 0 ? '-' : '') + milhar + (decimal ? ',' + decimal : '');
}

export function novoId(): string {
  return Math.random().toString(36).slice(2, 10);
}

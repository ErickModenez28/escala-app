// Datas são guardadas como texto "AAAA-MM-DD", no horário do celular.
export function paraISO(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function deISO(iso: string): Date {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d, 12);
}

export function hoje(): string {
  return paraISO(new Date());
}

export function somarDias(iso: string, dias: number): string {
  const d = deISO(iso);
  d.setDate(d.getDate() + dias);
  return paraISO(d);
}

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function dataCurta(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

export function dataFalada(iso: string, ref = hoje()): string {
  if (iso === ref) return `Hoje, ${dataCurta(iso)}`;
  if (iso === somarDias(ref, -1)) return `Ontem, ${dataCurta(iso)}`;
  if (iso === somarDias(ref, 1)) return `Amanhã, ${dataCurta(iso)}`;
  return `${DIAS[deISO(iso).getDay()]}, ${dataCurta(iso)}`;
}

export function horaAgora(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "630", "0630", "6:30" ou "6" viram "06:30"/"06:00". Devolve null se não for horário. */
export function lerHora(texto: string): string | null {
  const t = texto.trim();
  const m = /^(\d{1,2})[:h.,](\d{2})$/.exec(t) ?? /^(\d{1,2})(\d{2})$/.exec(t) ?? /^(\d{1,2})h?()$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** Para o que vai ser lido depois, quando "amanhã" já não quer dizer nada: "Sexta, 25 de dezembro de 2026". */
export function dataCompleta(iso: string): string {
  const d = deISO(iso), dia = DIAS[d.getDay()];
  return `${dia[0].toUpperCase()}${dia.slice(1)}, ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

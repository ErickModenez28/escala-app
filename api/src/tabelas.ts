// O que cada tabela aceita vindo do celular. Coluna fora desta lista nunca chega ao banco.
type Conferir = (v: unknown) => boolean;

const ID = /^[A-Za-z0-9-]{1,64}$/;
export const ehId: Conferir = (v) => typeof v === 'string' && ID.test(v);
const texto = (max: number): Conferir => (v) => typeof v === 'string' && v.length <= max && !v.includes('\0');
const nome: Conferir = (v) => texto(120)(v) && (v as string).trim() !== '';
const sim: Conferir = (v) => v === 0 || v === 1;
const numero: Conferir = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const comSinal: Conferir = (v) => typeof v === 'number' && Number.isFinite(v);
const idOuNada: Conferir = (v) => v === null || ehId(v);
const data: Conferir = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const dataOuNada: Conferir = (v) => v === null || data(v);
const json = (max: number, forma: (x: unknown) => boolean): Conferir => (v) => {
  if (!texto(max)(v)) return false;
  try {
    return forma(JSON.parse(v as string));
  } catch {
    return false;
  }
};
const objeto = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);

export const TABELAS: Record<string, { id: Conferir; colunas: Record<string, Conferir> }> = {
  // A ordem importa: quem é citado por outra tabela vem antes.
  motoristas: { id: ehId, colunas: { nome, telefone: texto(40), ativo: sim } },
  caminhoes: { id: ehId, colunas: { nome, motorista_id: idOuNada, proprio: sim, ativo: sim, parado_de: dataOuNada, parado_ate: dataOuNada, parado_motivo: texto(120) } },
  cargas: { id: ehId, colunas: { nome, valor: numero, ativo: sim } },
  lancamentos: {
    id: ehId,
    colunas: {
      caminhao_id: ehId, motorista_id: idOuNada, data, destino: texto(200), obs: texto(1000),
      valores: json(4000, objeto), detalhe: json(8000, Array.isArray), pontos: numero, manual: sim, criado_em: texto(40),
    },
  },
  ajustes: { id: ehId, colunas: { caminhao_id: ehId, data, pontos: comSinal, motivo: texto(300), criado_em: texto(40) } },
  escalas: { id: data, colunas: { itens: json(60_000, Array.isArray) } },
  config: { id: (v) => v === 'regras', colunas: { valor: json(60_000, (x) => objeto(x) && Array.isArray((x as { fatores?: unknown }).fatores)) } },
};
export const NOMES = Object.keys(TABELAS);

export type Linha = { id: string; atualizado_em: number; excluido: 0 | 1 } & Record<string, string | number | null>;

/** Devolve o motivo da recusa, ou null se a linha serve. */
export function conferirLinha(tabela: string, l: unknown): string | null {
  const t = TABELAS[tabela];
  if (!t || !objeto(l)) return 'linha inválida';
  const linha = l as Record<string, unknown>;
  if (!t.id(linha.id)) return 'id inválido';
  if (!Number.isSafeInteger(linha.atualizado_em) || (linha.atualizado_em as number) < 0) return 'atualizado_em inválido';
  if (!sim(linha.excluido)) return 'excluido inválido';
  for (const [c, ok] of Object.entries(t.colunas)) if (!ok(linha[c] ?? null)) return `${c} inválido`;
  return null;
}

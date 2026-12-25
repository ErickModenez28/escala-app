import type { Consulta } from './banco.ts';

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

const periodo = (x: unknown) => objeto(x) && data((x as { de?: unknown }).de) && dataOuNada((x as { ate?: unknown }).ate);
const presenca: Conferir = (v) => v === null || json(6000, (x) => objeto(x) && dataOuNada((x as { desde?: unknown }).desde)
  && Array.isArray((x as { fora?: unknown }).fora) && (x as { fora: unknown[] }).fora.every(periodo))(v);

export const TABELAS: Record<string, { id: Conferir; colunas: Record<string, Conferir> }> = {
  // A ordem importa: quem é citado por outra tabela vem antes.
  motoristas: { id: ehId, colunas: { nome, telefone: texto(40), ativo: sim } },
  caminhoes: { id: ehId, colunas: { nome, motorista_id: idOuNada, proprio: sim, ativo: sim, parado_de: dataOuNada, parado_ate: dataOuNada, parado_motivo: texto(120), presenca } },
  cargas: { id: ehId, colunas: { nome, valor: numero, ativo: sim } },
  lancamentos: {
    id: ehId,
    colunas: {
      caminhao_id: ehId, motorista_id: idOuNada, data, destino: texto(200), obs: texto(1000),
      valores: json(4000, objeto), detalhe: json(8000, Array.isArray), pontos: numero, manual: sim, criado_em: texto(40), conferir: sim,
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

/** Tudo de uma tabela vai num comando só: o banco fica longe da API e cada ida custa caro. Devolve o último "seq" usado. */
export async function gravarLinhas(q: Consulta, t: string, empresa: string, linhas: Linha[], seq: number, teto: number): Promise<number> {
  const cols = Object.keys(TABELAS[t].colunas);
  const novas = new Map<string, Record<string, unknown>>();
  for (const l of linhas) {
    seq++;
    // Vale a edição mais nova. Celular com relógio adiantado não ganha para sempre.
    const em = Math.min(l.atualizado_em, teto);
    const outra = novas.get(l.id);
    if (outra && em <= (outra.atualizado_em as number)) continue;
    // Emoji cortado ao meio não é JSON válido para o Postgres.
    novas.set(l.id, { id: l.id, seq, atualizado_em: em, excluido: l.excluido,
      ...Object.fromEntries(cols.map((c) => { const v = l[c] ?? null; return [c, typeof v === 'string' ? v.toWellFormed() : v]; })) });
  }
  if (novas.size)
    await q(
      `INSERT INTO ${t} AS x (empresa_id, id, seq, atualizado_em, excluido, ${cols.join(', ')})
       SELECT $1::uuid, id, seq, atualizado_em, excluido, ${cols.join(', ')} FROM jsonb_populate_recordset(NULL::${t}, $2::text::jsonb)
       ON CONFLICT (empresa_id, id) DO UPDATE SET seq = excluded.seq, atualizado_em = excluded.atualizado_em,
         excluido = excluded.excluido, ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}
       WHERE excluded.atualizado_em > x.atualizado_em`,
      [empresa, JSON.stringify([...novas.values()])]);
  return seq;
}

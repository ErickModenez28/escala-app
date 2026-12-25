import type { Criterio, Fator, Periodo, Regras, Valores } from './regras';

const fixo = (f: Fator) => f.id === 'km' || f.id === 'carga' || f.id === 'peso';

export type Motorista = { id: string; nome: string; telefone: string; ativo: boolean };

export type Caminhao = {
  id: string; nome: string; motoristaId: string | null; proprio: boolean; ativo: boolean;
  /** Férias, manutenção... "ate" null = sem data para voltar. */
  parada: Parada | null;
};
export type Parada = { de: string; ate: string | null; motivo: string };
/** Pontos que o dono somou ou tirou na mão. */
export type Ajuste = { id: string; caminhaoId: string; data: string; pontos: number; motivo: string; criadoEm: string };
export type Lancamento = {
  id: string; caminhaoId: string; motoristaId: string | null; data: string; destino: string; obs: string;
  valores: Valores; detalhe: { fator: string; entrada: string; valor: number }[];
  pontos: number; criadoEm: string;
  /** O dono escreveu os pontos desta viagem; recalcular não mexe nela. */
  manual: boolean;
  /** Veio do celular do motorista e o dono ainda não olhou. */
  conferir: boolean;
};
/** para: true = parado, false = vai mesmo estando de férias, ausente = segue o cadastro. */
export type ItemEscala = { caminhaoId: string; hora?: string; para?: boolean; recado?: string };
export type Placar = {
  caminhao: Caminhao; pontos: number; ajuste: number; viagens: number; ultima: string | null;
};

export const NOME_PERIODO: Record<Periodo, string> = {
  semana: 'esta semana', mes: 'este mês', '30dias': 'últimos 30 dias', tudo: 'desde o começo',
};

/** Primeiro dia que conta no placar. Semana começa na segunda. */
export function inicioPeriodo(p: Periodo, hojeISO: string): string {
  const [a, m, d] = hojeISO.split('-').map(Number);
  if (p === 'tudo') return '0000-00-00';
  if (p === 'mes') return hojeISO.slice(0, 8) + '01';
  const dt = new Date(Date.UTC(a, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - (p === '30dias' ? 29 : (dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}

export function montarPlacar(
  caminhoes: Caminhao[], lancamentos: Lancamento[], ajustes: Ajuste[], inicio: string, fim: string,
): Placar[] {
  return caminhoes.filter((c) => c.ativo).map((caminhao) => {
    let pontos = 0, viagens = 0;
    let ultima: string | null = null;
    for (const l of lancamentos) {
      if (l.caminhaoId !== caminhao.id || l.data > fim) continue;
      const quando = `${l.data} ${l.criadoEm}`;
      if (!ultima || quando > ultima) ultima = quando;
      if (l.data < inicio) continue;
      pontos += l.pontos;
      viagens++;
    }
    const ajuste = ajustes.filter((a) => a.caminhaoId === caminhao.id && a.data >= inicio && a.data <= fim).reduce((t, a) => t + a.pontos, 0);
    const cent = (n: number) => Math.round(n * 100) / 100;
    return { caminhao, pontos: cent(pontos + ajuste), ajuste: cent(ajuste), viagens, ultima };
  });
}

/** Quem deve carregar primeiro fica no topo. */
export function ordenar(placar: Placar[], criterio: Criterio): Placar[] {
  const tempo = (a: Placar, b: Placar) => (a.ultima ?? '').localeCompare(b.ultima ?? '');
  const nome = (a: Placar, b: Placar) => a.caminhao.nome.localeCompare(b.caminhao.nome);
  return [...placar].sort((a, b) => {
    if (criterio === 'pontos' && a.pontos !== b.pontos) return a.pontos - b.pontos;
    if (criterio === 'viagens' && a.viagens !== b.viagens) return a.viagens - b.viagens;
    return tempo(a, b) || nome(a, b);
  });
}

export function estaParado(c: Caminhao, data: string): boolean {
  return !!c.parada && data >= c.parada.de && (c.parada.ate === null || data <= c.parada.ate);
}

/**
 * Mantém a ordem salva, tira quem foi desativado, põe caminhão novo no fim da fila
 * e separa quem está parado no dia.
 */
export function conciliar(salva: ItemEscala[], ordem: Placar[], data: string): { vao: ItemEscala[]; parados: ItemEscala[] } {
  const ativos = new Map(ordem.map((p) => [p.caminhao.id, p.caminhao]));
  const mantidos = salva.filter((i) => ativos.has(i.caminhaoId));
  const ja = new Set(mantidos.map((i) => i.caminhaoId));
  const todos: ItemEscala[] = [...mantidos, ...ordem.filter((p) => !ja.has(p.caminhao.id)).map((p) => ({ caminhaoId: p.caminhao.id }))];
  const para = (i: ItemEscala) => i.para ?? estaParado(ativos.get(i.caminhaoId)!, data);
  return { vao: todos.filter((i) => !para(i)), parados: todos.filter(para) };
}

export function horaDaPosicao(r: Regras, pos: number): string {
  const [h, m] = r.primeiraHora.split(':').map(Number);
  const t = (h * 60 + m + pos * r.intervaloMin) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export type Sugestao = { chave: string; rotulo: string; destino: string; valores: Valores };

/** Cargas que mais se repetem, com as do próprio caminhão valendo mais. */
export function sugestoes(regras: Regras, lancamentos: Lancamento[], caminhaoId: string, max = 6): Sugestao[] {
  const mapa = new Map<string, Sugestao & { nota: number; quando: string }>();
  const recentes = [...lancamentos].sort((a, b) =>
    `${b.data}${b.criadoEm}`.localeCompare(`${a.data}${a.criadoEm}`));
  for (const l of recentes) {
    const valores: Valores = {};
    const partes: string[] = [];
    const chave: string[] = [l.destino.trim().toLowerCase()];
    let completo = true;
    for (const f of regras.fatores) {
      if (!f.ativo && !fixo(f)) continue;
      const v = l.valores[f.id];
      if (f.tipo === 'lista') {
        const op = f.opcoes.find((o) => o.id === v && !o.arquivada);
        if (op) {
          partes.push(op.nome);
          chave.push(op.id);
          valores[f.id] = op.id;
        } else if (f.ativo || v !== undefined) { completo = false; break; }
      } else if (typeof v === 'number') valores[f.id] = v;
      else if (f.ativo) { completo = false; break; }
    }
    if (l.destino.trim()) partes.push(l.destino.trim());
    if (!completo || partes.length === 0) continue;
    const k = chave.join('|');
    const nota = l.caminhaoId === caminhaoId ? 3 : 1;
    const ja = mapa.get(k);
    if (ja) ja.nota += nota;
    else mapa.set(k, { chave: k, rotulo: partes.join(' · '), destino: l.destino.trim(), valores, nota, quando: l.data });
  }
  return [...mapa.values()]
    .sort((a, b) => b.nota - a.nota || b.quando.localeCompare(a.quando))
    .slice(0, max)
    .map(({ chave, rotulo, destino, valores }) => ({ chave, rotulo, destino, valores }));
}

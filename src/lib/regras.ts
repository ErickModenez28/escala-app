// Motor de pontuação. Nenhuma fórmula é fixa: tudo vem das regras do usuário.

export type Faixa = { id: string; ate: number | null; valor: number };
export type Opcao = { id: string; nome: string; valor: number; arquivada?: boolean };

/** Km, carga e peso existem sempre no lançamento; as regras só decidem se contam ponto. */
export const FIXOS = ['km', 'carga', 'peso'];
export const ehFixo = (f: { id: string }) => FIXOS.includes(f.id);

export type FatorNumero = {
  id: string;
  nome: string;
  ativo: boolean;
  tipo: 'numero';
  unidade: string;
  /** proporcional: digitado × peso. faixas: valor fixo conforme o intervalo. */
  modo: 'proporcional' | 'faixas';
  peso: number;
  faixas: Faixa[];
  /** Repete o número da última vez que o mesmo destino foi lançado (ex.: km). */
  seguirDestino: boolean;
};

export type FatorLista = {
  id: string;
  nome: string;
  ativo: boolean;
  tipo: 'lista';
  opcoes: Opcao[];
};

export type Fator = FatorNumero | FatorLista;
/** dia = nunca zera tudo: todo dia o menor vai a zero e os outros descontam o mesmo tanto. */
export type Periodo = 'dia' | 'semana' | 'mes' | '30dias' | 'tudo';
export type Criterio = 'pontos' | 'tempo' | 'viagens';

export type Regras = {
  versao: 1;
  combinar: 'multiplicar' | 'somar';
  casas: 0 | 1 | 2;
  periodo: Periodo;
  criterio: Criterio;
  /** primeiraHora e intervaloMin: só o app até a 1.2 usa. Hoje o dono digita o horário de cada turma. */
  primeiraHora: string;
  intervaloMin: number;
  fatores: Fator[];
};

/**
 * Número digitado (fator numero) ou id da opção (fator lista), por id do fator.
 * O peso é sempre guardado em KG, seja qual for a unidade usada na tela.
 */
export type Valores = Record<string, number | string>;
export type LinhaDetalhe = { fator: string; entrada: string; valor: number };
export type Calculo = { pontos: number; detalhe: LinhaDetalhe[]; faltando: string[] };

/** Converte o que está guardado para a unidade em que a regra trabalha. */
export function naUnidade(f: FatorNumero, guardado: number): number {
  return f.id === 'peso' && f.unidade === 't' ? guardado / 1000 : guardado;
}

export function daUnidade(unidade: string, digitado: number): number {
  return unidade === 't' ? Math.round(digitado * 1000 * 1000) / 1000 : digitado;
}

/** As cargas moram no cadastro delas; aqui entram como opções do fator "carga". */
export function comCargas(regras: Regras, cargas: Opcao[]): Regras {
  return {
    ...regras,
    fatores: regras.fatores.map((f) =>
      f.id === 'carga' && f.tipo === 'lista' ? { ...f, opcoes: cargas } : f),
  };
}

export function valorDoNumero(f: FatorNumero, n: number): number {
  if (f.modo === 'proporcional') return n * f.peso;
  const faixa = f.faixas.find((x) => x.ate === null || n <= x.ate);
  return faixa ? faixa.valor : NaN;
}

export function calcular(regras: Regras, valores: Valores): Calculo {
  const detalhe: LinhaDetalhe[] = [];
  const faltando: string[] = [];
  for (const f of regras.fatores) {
    if (!f.ativo) continue;
    const v = valores[f.id];
    if (f.tipo === 'numero') {
      const n = typeof v === 'number' && v > 0 ? naUnidade(f, v) : NaN;
      const valor = Number.isFinite(n) ? valorDoNumero(f, n) : NaN;
      if (!Number.isFinite(valor)) {
        faltando.push(f.nome || 'Novo item');
        continue;
      }
      const entrada = `${String(n).replace('.', ',')}${f.unidade ? ' ' + f.unidade : ''}`;
      detalhe.push({ fator: f.nome, entrada, valor });
    } else {
      const op = f.opcoes.find((o) => o.id === v);
      if (!op) {
        faltando.push(f.nome || 'Novo item');
        continue;
      }
      detalhe.push({ fator: f.nome, entrada: op.nome, valor: op.valor });
    }
  }
  const bruto =
    detalhe.length === 0
      ? 0
      : regras.combinar === 'multiplicar'
        ? detalhe.reduce((t, l) => t * l.valor, 1)
        : detalhe.reduce((t, l) => t + l.valor, 0);
  const m = 10 ** regras.casas;
  return { pontos: Math.round((bruto + Number.EPSILON) * m) / m, detalhe, faltando };
}

/** Linha de faixa que ficou em branco não conta: dá para deixar sobrando no formulário. */
export const semFaixasVazias = (r: Regras): Regras => ({
  ...r, fatores: r.fatores.map((f) => (f.tipo === 'numero'
    ? { ...f, faixas: f.faixas.filter((x) => x.ate === null || Number.isFinite(x.ate) || Number.isFinite(x.valor)) } : f)),
});
export const faixasEmBranco = (): Faixa[] => [1, 2, 3, 4, 5].map((n) => ({ id: `faixa${n}`, ate: n === 5 ? null : NaN, valor: NaN }));

/** Devolve a primeira coisa errada, em português, ou null se estiver tudo certo. */
export function validar(r: Regras): string | null {
  const ativos = r.fatores.filter((f) => f.ativo);
  if (r.criterio === 'pontos' && ativos.length === 0)
    return 'Para ordenar por pontos, ligue pelo menos um item que conta ponto.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.primeiraHora))
    return 'O horário da primeira carga precisa ser como 06:00.';
  if (!Number.isInteger(r.intervaloMin) || r.intervaloMin < 0)
    return 'O intervalo entre caminhões precisa ser um número de minutos.';
  const minimoOk = (v: number) =>
    Number.isFinite(v) && (r.combinar === 'multiplicar' ? v > 0 : v >= 0);
  const erroValor =
    r.combinar === 'multiplicar' ? 'precisa de um valor maior que zero' : 'está sem valor';
  const nomes = new Set<string>();
  for (const f of ativos) {
    const nome = f.nome.trim();
    if (!nome) return 'Tem um item sem nome.';
    if (nomes.has(nome.toLowerCase())) return `Tem dois itens chamados "${nome}".`;
    nomes.add(nome.toLowerCase());
    if (f.tipo === 'lista') {
      if (f.opcoes.length === 0 && !ehFixo(f)) return `"${nome}" precisa de pelo menos uma opção.`;
      for (const o of f.opcoes) {
        if (o.arquivada) continue;
        if (!o.nome.trim()) return `"${nome}" tem uma opção sem nome.`;
        if (!minimoOk(o.valor)) return `"${o.nome}", em "${nome}", ${erroValor}.`;
      }
    } else if (f.modo === 'proporcional') {
      if (!minimoOk(f.peso)) return `"${nome}" ${erroValor}.`;
    } else {
      if (f.faixas.length === 0 || f.faixas[f.faixas.length - 1].ate !== null)
        return `"${nome}" precisa da última faixa "acima disso".`;
      let anterior = 0;
      for (const x of f.faixas) {
        if (!minimoOk(x.valor)) return `Em "${nome}", a faixa ${x.ate === null ? 'de cima' : Number.isFinite(x.ate) ? `até ${String(x.ate).replace('.', ',')}` : 'nova'} ${erroValor}.`;
        if (x.ate === null) continue;
        if (!Number.isFinite(x.ate) || x.ate <= anterior)
          return `As faixas de "${nome}" precisam ir do menor para o maior.`;
        anterior = x.ate;
      }
    }
  }
  return null;
}

const fatoresPadrao = (ativo: boolean): Fator[] => [
  {
    id: 'km', nome: 'Distância', ativo, tipo: 'numero', unidade: 'km',
    modo: 'proporcional', peso: 1, faixas: [], seguirDestino: true,
  },
  {
    id: 'carga', nome: 'Tipo de carga', ativo, tipo: 'lista',
    opcoes: [],
  },
  {
    id: 'peso', nome: 'Peso', ativo, tipo: 'numero', unidade: 't',
    modo: 'proporcional', peso: 1, faixas: [], seguirDestino: false,
  },
];

const base = {
  versao: 1 as const, combinar: 'multiplicar' as const, casas: 0 as const,
  periodo: 'mes' as const, primeiraHora: '06:00', intervaloMin: 30,
};

export const MODELOS: { nome: string; explica: string; criar: () => Regras }[] = [
  {
    nome: 'Pontos por viagem',
    explica: 'Distância × carga × peso. Quem tem menos pontos carrega primeiro.',
    criar: () => ({ ...base, criterio: 'pontos', fatores: fatoresPadrao(true) }),
  },
  {
    nome: 'Pontos por faixa, com virada todo dia',
    explica: 'Até tantos km vale tanto, e o peso igual. Todo dia o menor volta a zero e os outros descontam o mesmo tanto. Quem tem menos pontos carrega primeiro.',
    criar: () => ({ ...base, periodo: 'dia', criterio: 'pontos', fatores: fatoresPadrao(true).map((f) => (f.tipo === 'numero' ? { ...f, modo: 'faixas', faixas: faixasEmBranco() } : f)) }),
  },
  {
    nome: 'Fila simples',
    explica: 'Sem pontos. Quem carregou há mais tempo é o próximo.',
    criar: () => ({ ...base, criterio: 'tempo', fatores: fatoresPadrao(false) }),
  },
  {
    nome: 'Mesmo número de viagens',
    explica: 'Sem pontos. Quem fez menos viagens carrega primeiro.',
    criar: () => ({ ...base, criterio: 'viagens', fatores: fatoresPadrao(false) }),
  },
];

export const regrasPadrao = (): Regras => MODELOS[0].criar();

import type { Criterio, Fator, Periodo, Regras, Valores } from './regras';

const fixo = (f: Fator) => f.id === 'km' || f.id === 'carga' || f.id === 'peso';

export type Motorista = { id: string; nome: string; telefone: string; ativo: boolean };

export type Caminhao = {
  id: string; nome: string; motoristaId: string | null; proprio: boolean; ativo: boolean;
  /** Férias, manutenção... "ate" null = sem data para voltar. */
  parada: Parada | null;
  /** null = roda desde sempre, sem parada antiga. Só a virada diária precisa disto. */
  presenca?: Presenca | null;
};
/** Desde quando está na frota e os dias em que já ficou fora. "ate" null = ainda está fora. */
export type Presenca = { desde: string | null; fora: { de: string; ate: string | null }[] };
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
export type ItemEscala = { caminhaoId: string; hora?: string; para?: boolean; recado?: string; /** Onde carrega. */ local?: string; /** Está na fila, no lugar que o dono escolheu à mão. */ fixo?: boolean;
  /** Voltou para carregar de novo: a que horas chegou e que viagem do dia vai ser (2, 3...). */ chegou?: string; vez?: number };
export type Placar = {
  caminhao: Caminhao; pontos: number; ajuste: number; viagens: number; ultima: string | null;
  /** Na virada diária: como fechou ontem e com quanto começou hoje. */
  virada?: { antes: number; depois: number };
};

export const NOME_PERIODO: Record<Periodo, string> = {
  semana: 'esta semana', mes: 'este mês', '30dias': 'últimos 30 dias', tudo: 'desde o começo', dia: 'hoje',
};
/** Na virada diária os pontos são de hoje, mas viagem se conta no mês. */
export const nomePeriodo = (p: Periodo, porPontos: boolean) => NOME_PERIODO[p === 'dia' && !porPontos ? 'mes' : p];

/** Primeiro dia que conta no placar. Semana começa na segunda. */
export function inicioPeriodo(p: Periodo, hojeISO: string): string {
  const [a, m, d] = hojeISO.split('-').map(Number);
  if (p === 'tudo' || p === 'dia') return '0000-00-00';
  if (p === 'mes') return hojeISO.slice(0, 8) + '01';
  const dt = new Date(Date.UTC(a, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - (p === '30dias' ? 29 : (dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}

const cent = (n: number) => Math.round(n * 100) / 100;
const vizinho = (iso: string, dias: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/**
 * Virada diária: ao fim de cada dia o menor vai a zero e todos descontam o mesmo tanto (90 e 30 viram 60 e 0).
 * Quem está parado não puxa o desconto, senão as férias de um segurariam os pontos de todos; e ele também
 * desconta, sem passar de zero, para voltar junto do menor em vez de voltar devendo semanas.
 */
function virarDias(caminhoes: Caminhao[], movimentos: { caminhaoId: string; data: string; pontos: number }[], fim: string) {
  // Tirado da frota antes de o app anotar presença: não há como saber até quando rodou.
  const frota = caminhoes.filter((c) => c.ativo || c.presenca?.fora.some((f) => f.ate === null));
  const estado = new Map(frota.map((c) => [c.id, { pontos: 0, antes: 0, depois: 0, primeiro: '9' }]));
  const porDia = new Map<string, { caminhaoId: string; pontos: number }[]>();
  for (const m of movimentos) {
    const e = estado.get(m.caminhaoId);
    if (!e || m.data > fim) continue;
    if (m.data < e.primeiro) e.primeiro = m.data;
    porDia.set(m.data, [...(porDia.get(m.data) ?? []), m]);
  }
  // Entre um dia com novidade e o próximo o menor já é zero, então só estes dias precisam de conta.
  const ontem = vizinho(fim, -1);
  const dias = new Set([...porDia.keys(), ontem]);
  for (const c of frota) {
    if (c.presenca?.desde) dias.add(c.presenca.desde);
    for (const f of [...(c.presenca?.fora ?? []), ...(c.parada ? [c.parada] : [])]) {
      dias.add(f.de);
      if (f.ate) dias.add(vizinho(f.ate, 1));
    }
  }
  const roda = (c: Caminhao, d: string) => (!c.presenca?.desde || d >= c.presenca.desde || d >= estado.get(c.id)!.primeiro)
    && !estaParado(c, d) && !c.presenca?.fora.some((f) => d >= f.de && (f.ate === null || d <= f.ate));
  const somar = (d: string) => { for (const m of porDia.get(d) ?? []) { const e = estado.get(m.caminhaoId)!; e.pontos = cent(e.pontos + m.pontos); } };
  for (const d of [...dias].filter((x) => x < fim).sort()) {
    somar(d);
    const rodando = new Set(frota.filter((c) => roda(c, d)).map((c) => c.id));
    const menor = rodando.size ? Math.min(...[...rodando].map((id) => estado.get(id)!.pontos)) : 0;
    for (const [id, e] of estado) {
      e.antes = e.pontos;
      e.pontos = rodando.has(id) ? cent(e.pontos - menor) : Math.max(0, cent(e.pontos - menor));
      e.depois = e.pontos;
    }
  }
  somar(fim);
  return estado;
}

/** O que muda na presença quando o cadastro do caminhão é salvo. */
export function novaPresenca(antes: Caminhao | null, depois: Pick<Caminhao, 'ativo' | 'parada'>, hoje: string): Presenca | null {
  if (!antes) return { desde: hoje, fora: [] };
  const ontem = vizinho(hoje, -1);
  let fora = [...(antes.presenca?.fora ?? [])];
  const p = antes.parada;
  // Parada trocada por outra que se encosta nela é correção; a que acabou ou foi encerrada fica na memória.
  if (p && (!depois.parada || (p.ate !== null && depois.parada.de > p.ate))) {
    const ate = p.ate !== null && p.ate < ontem ? p.ate : ontem;
    if (p.de <= ate) fora.push({ de: p.de, ate });
  }
  if (antes.ativo && !depois.ativo) fora.push({ de: hoje, ate: null });
  if (!antes.ativo && depois.ativo) fora = fora.map((f) => (f.ate === null ? { ...f, ate: ontem } : f)).filter((f) => f.de <= f.ate!);
  if (!fora.length && !antes.presenca) return null;
  return { desde: antes.presenca?.desde ?? null, fora: fora.slice(-60) };
}

export function montarPlacar(
  caminhoes: Caminhao[], lancamentos: Lancamento[], ajustes: Ajuste[], inicio: string, fim: string, porDia = false,
): Placar[] {
  const viradas = porDia ? virarDias(caminhoes, [...lancamentos, ...ajustes], fim) : null;
  const inicioViagens = porDia ? inicioPeriodo('mes', fim) : inicio;
  return caminhoes.filter((c) => c.ativo).map((caminhao) => {
    let pontos = 0, viagens = 0;
    let ultima: string | null = null;
    for (const l of lancamentos) {
      if (l.caminhaoId !== caminhao.id || l.data > fim) continue;
      const quando = `${l.data} ${l.criadoEm}`;
      if (!ultima || quando > ultima) ultima = quando;
      if (l.data >= inicioViagens) viagens++;
      if (l.data >= inicio) pontos += l.pontos;
    }
    const ajuste = ajustes.filter((a) => a.caminhaoId === caminhao.id && a.data >= (porDia ? fim : inicio) && a.data <= fim).reduce((t, a) => t + a.pontos, 0);
    const v = viradas?.get(caminhao.id);
    if (v) return { caminhao, pontos: v.pontos, ajuste: cent(ajuste), viagens, ultima, virada: { antes: v.antes, depois: v.depois } };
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

export type NaLista = { i: ItemEscala; /** Lugar dele em "vao". */ n: number };
export type DiaSeparado = {
  turmas: { hora: string; itens: NaLista[] }[];
  /** Quem ainda espera ser chamado, do primeiro ao último. */
  fila: NaLista[];
  /** Da segunda viagem do dia em diante: quem chega primeiro carrega primeiro, sem olhar pontos. */
  chegada: NaLista[];
  carregaram: NaLista[];
  /** Todo mundo que tem horário, já tendo carregado ou não. É o que vai no relatório. */
  comHora: NaLista[];
};

/** Quem é chamado sai da fila e entra na turma do horário. Viagem lançada no dia tira o caminhão dos dois. */
export function separarDia(vao: ItemEscala[], ordem: Placar[], viagensDoDia: { caminhaoId: string }[]): DiaSeparado {
  const todos = vao.map((i, n) => ({ i, n }));
  const comHora = todos.filter((x) => x.i.hora).sort((a, b) => a.i.hora!.localeCompare(b.i.hora!));
  const chegada = todos.filter((x) => !x.i.hora && x.i.chegou).sort((a, b) => a.i.chegou!.localeCompare(b.i.chegou!));
  let espera = todos.filter((x) => !x.i.hora && !x.i.chegou);
  if (!espera.some((x) => x.i.fixo)) {
    // Sem ordem feita à mão, a fila acompanha os pontos de agora. Segunda carga do mesmo caminhão fica para o fim.
    const lugar = new Map(ordem.map((p, k) => [p.caminhao.id, k]));
    const repetida = (x: NaLista) => Number(todos.some((y) => y !== x && y.i.caminhaoId === x.i.caminhaoId && (y.i.hora || y.n < x.n)));
    espera = [...espera].sort((a, b) => repetida(a) - repetida(b) || lugar.get(a.i.caminhaoId)! - lugar.get(b.i.caminhaoId)!);
  }
  const feitas = new Map<string, number>();
  for (const v of viagensDoDia) feitas.set(v.caminhaoId, (feitas.get(v.caminhaoId) ?? 0) + 1);
  const total = new Map(feitas);
  const carregaram = [...comHora, ...espera, ...chegada].filter(({ i }) => {
    if (i.vez) return (total.get(i.caminhaoId) ?? 0) >= i.vez;
    const resta = feitas.get(i.caminhaoId) ?? 0;
    if (resta) feitas.set(i.caminhaoId, resta - 1);
    return resta > 0;
  });
  const turmas: DiaSeparado['turmas'] = [];
  for (const x of comHora.filter((y) => !carregaram.includes(y))) {
    if (turmas.at(-1)?.hora === x.i.hora) turmas.at(-1)!.itens.push(x);
    else turmas.push({ hora: x.i.hora!, itens: [x] });
  }
  const falta = (x: NaLista) => !carregaram.includes(x);
  return { turmas, fila: espera.filter(falta), chegada: chegada.filter(falta), carregaram, comHora };
}

/** O caminhão voltou: entra na ordem de chegada para a próxima viagem do dia. */
export function marcarChegada(vao: ItemEscala[], d: DiaSeparado, caminhaoId: string, viagensDoDia: { caminhaoId: string }[], hora: string): ItemEscala[] {
  const esperando = vao.filter((i, n) => i.caminhaoId === caminhaoId && !d.carregaram.some((x) => x.n === n)).length;
  const vez = viagensDoDia.filter((v) => v.caminhaoId === caminhaoId).length + esperando + 1;
  return [...vao, { caminhaoId, chegou: hora, vez }];
}

/** Dá o horário a estes caminhões. Sem horário, voltam para a fila. */
export const darHorario = (vao: ItemEscala[], quem: NaLista[], hora?: string): ItemEscala[] =>
  vao.map((i, n) => (quem.some((x) => x.n === n) ? { ...i, hora, fixo: undefined } : i));

/** Muda a ordem da fila à mão. Daí em diante ela não segue mais os pontos, até o dono pedir. */
export function moverNaFila(vao: ItemEscala[], fila: NaLista[], de: number, para: number): ItemEscala[] {
  const l = [...fila];
  l.splice(para, 0, ...l.splice(de, 1));
  return [...vao.filter((_, n) => !fila.some((x) => x.n === n)), ...l.map(({ i }) => ({ ...i, fixo: true }))];
}

/** Quem está na fila sem nada de especial não se grava: amanhã cedo a ordem dele pode ser outra. */
export const soOQueFoiMexido = (itens: ItemEscala[]): ItemEscala[] => itens.filter((i, n) =>
  i.hora || i.fixo || i.chegou || i.local || i.recado || i.para !== undefined || itens.some((o, k) => k !== n && o.caminhaoId === i.caminhaoId));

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

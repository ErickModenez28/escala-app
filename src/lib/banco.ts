import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { hoje } from './datas';
import {
  conciliar, inicioPeriodo, montarPlacar, novaPresenca, ordenar, soOQueFoiMexido,
  type Ajuste, type Caminhao, type ItemEscala, type Lancamento, type Motorista, type Presenca,
} from './escala';
import { calcular, comCargas, regrasPadrao, type Calculo, type Opcao, type Regras } from './regras';

const VERSAO = 3;

/**
 * Tabelas que vão para a nuvem. Todas têm também: id, atualizado_em (ms), excluido e sujo.
 * "sujo" marca o que mudou neste celular e ainda não subiu. Nada é apagado de verdade:
 * excluir liga "excluido", para os outros celulares ficarem sabendo.
 */
export const TABELAS = {
  motoristas: ['nome', 'telefone', 'ativo'],
  caminhoes: ['nome', 'motorista_id', 'proprio', 'ativo', 'parado_de', 'parado_ate', 'parado_motivo', 'presenca'],
  cargas: ['nome', 'valor', 'ativo'],
  lancamentos: ['caminhao_id', 'motorista_id', 'data', 'destino', 'obs', 'valores', 'detalhe', 'pontos', 'manual', 'criado_em', 'conferir'],
  ajustes: ['caminhao_id', 'data', 'pontos', 'motivo', 'criado_em'],
  escalas: ['itens'],
  config: ['valor'],
} as const;
export type Tabela = keyof typeof TABELAS;
export const NOMES_TABELAS = Object.keys(TABELAS) as Tabela[];
export type Celula = string | number | null;

const CONTROLE = 'id TEXT PRIMARY KEY NOT NULL, atualizado_em INTEGER NOT NULL, excluido INTEGER NOT NULL DEFAULT 0, sujo INTEGER NOT NULL DEFAULT 1';

export async function prepararBanco(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const v = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  if (v > VERSAO) throw new Error('Os dados são de uma versão mais nova do app.');
  if (v === VERSAO) return;
  await db.withTransactionAsync(async () => {
    if (v < 1) await db.execAsync(`
      CREATE TABLE motoristas (${CONTROLE}, nome TEXT NOT NULL, telefone TEXT NOT NULL, ativo INTEGER NOT NULL);
      CREATE TABLE caminhoes (${CONTROLE}, nome TEXT NOT NULL, motorista_id TEXT, proprio INTEGER NOT NULL, ativo INTEGER NOT NULL,
        parado_de TEXT, parado_ate TEXT, parado_motivo TEXT NOT NULL);
      CREATE TABLE cargas (${CONTROLE}, nome TEXT NOT NULL, valor REAL NOT NULL, ativo INTEGER NOT NULL);
      CREATE TABLE lancamentos (${CONTROLE}, caminhao_id TEXT NOT NULL, motorista_id TEXT, data TEXT NOT NULL,
        destino TEXT NOT NULL, obs TEXT NOT NULL, valores TEXT NOT NULL, detalhe TEXT NOT NULL,
        pontos REAL NOT NULL, manual INTEGER NOT NULL, criado_em TEXT NOT NULL);
      CREATE TABLE ajustes (${CONTROLE}, caminhao_id TEXT NOT NULL, data TEXT NOT NULL, pontos REAL NOT NULL,
        motivo TEXT NOT NULL, criado_em TEXT NOT NULL);
      CREATE INDEX ix_lanc_data ON lancamentos(data);
      CREATE INDEX ix_lanc_caminhao ON lancamentos(caminhao_id, data);
      CREATE TABLE escalas (${CONTROLE}, itens TEXT NOT NULL);
      CREATE TABLE config (${CONTROLE}, valor TEXT NOT NULL);
      CREATE TABLE preferencias (chave TEXT PRIMARY KEY NOT NULL, valor TEXT NOT NULL);
    `);
    if (v < 2) await db.execAsync('ALTER TABLE lancamentos ADD COLUMN conferir INTEGER NOT NULL DEFAULT 0');
    if (v < 3) await db.execAsync('ALTER TABLE caminhoes ADD COLUMN presenca TEXT');
    await db.execAsync(`PRAGMA user_version = ${VERSAO}`);
  });
}

// ---------- avisos de mudança ----------
type Ouvinte = (origem: 'aqui' | 'nuvem') => void;
const ouvintes = new Set<Ouvinte>();
export function aoMudar(f: Ouvinte) {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}
export function avisar(origem: 'aqui' | 'nuvem') {
  for (const f of ouvintes) f(origem);
}

// ---------- escrita ----------
/** Grava a linha e marca para subir. O horário nunca anda para trás, mesmo se o relógio andar. */
async function gravar(db: SQLiteDatabase, tabela: Tabela, id: string, linha: Record<string, Celula>, excluido = 0) {
  const cols = TABELAS[tabela];
  await db.runAsync(
    `INSERT INTO ${tabela} (id, atualizado_em, excluido, sujo, ${cols.join(', ')})
     VALUES (?, ?, ?, 1, ${cols.map(() => '?').join(', ')})
     ON CONFLICT(id) DO UPDATE SET sujo = 1, excluido = excluded.excluido,
       atualizado_em = MAX(excluded.atualizado_em, ${tabela}.atualizado_em + 1),
       ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    // Backup antigo não tem "conferir".
    [id, Date.now(), excluido, ...cols.map((c) => linha[c] ?? (c === 'conferir' ? 0 : null))]);
}
async function excluir(db: SQLiteDatabase, tabela: Tabela, id: string) {
  await db.runAsync(`UPDATE ${tabela} SET excluido = 1, sujo = 1, atualizado_em = MAX(?, atualizado_em + 1) WHERE id = ?`, Date.now(), id);
  avisar('aqui');
}

/** Troca o conteúdo pelo de um backup. O que não está nele vira excluído, e isso também sobe para a nuvem. */
export async function substituirTudo(db: SQLiteDatabase, dados: Record<Tabela, Record<string, Celula>[]>) {
  await db.withTransactionAsync(async () => {
    for (const t of NOMES_TABELAS) {
      await db.runAsync(`UPDATE ${t} SET excluido = 1, sujo = 1, atualizado_em = MAX(?, atualizado_em + 1) WHERE excluido = 0`, Date.now());
      for (const l of dados[t]) await gravar(db, t, String(l.id), l);
    }
  });
  avisar('aqui');
}

// ---------- preferências só deste celular ----------
export async function lerPreferencia(db: SQLiteDatabase, chave: string): Promise<string | null> {
  return (await db.getFirstAsync<{ valor: string }>('SELECT valor FROM preferencias WHERE chave = ?', chave))?.valor ?? null;
}
export async function gravarPreferencia(db: SQLiteDatabase, chave: string, valor: string | null) {
  if (valor === null) await db.runAsync('DELETE FROM preferencias WHERE chave = ?', chave);
  else await db.runAsync('INSERT INTO preferencias (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor', chave, valor);
}

// ---------- regras ----------
/** Regras do usuário já com as cargas do cadastro dentro. */
export async function lerRegras(db: SQLiteDatabase): Promise<Regras> {
  const l = await db.getFirstAsync<{ valor: string }>("SELECT valor FROM config WHERE id = 'regras' AND excluido = 0");
  return comCargas(l ? (JSON.parse(l.valor) as Regras) : regrasPadrao(), await listarCargas(db));
}
export async function gravarRegras(db: SQLiteDatabase, regras: Regras) {
  await gravar(db, 'config', 'regras', { valor: JSON.stringify(comCargas(regras, [])) });
  avisar('aqui');
}

// ---------- cadastros ----------
export async function listarCargas(db: SQLiteDatabase): Promise<Opcao[]> {
  const l = await db.getAllAsync<{ id: string; nome: string; valor: number; ativo: number }>(
    'SELECT id, nome, valor, ativo FROM cargas WHERE excluido = 0 ORDER BY nome COLLATE NOCASE');
  return l.map((c) => ({ id: c.id, nome: c.nome, valor: c.valor, arquivada: !c.ativo }));
}
export async function salvarCarga(db: SQLiteDatabase, c: { id?: string; nome: string; valor: number; ativo: boolean }): Promise<string> {
  const id = c.id ?? randomUUID();
  await gravar(db, 'cargas', id, { nome: c.nome, valor: c.valor, ativo: Number(c.ativo) });
  avisar('aqui');
  return id;
}

export async function listarMotoristas(db: SQLiteDatabase): Promise<Motorista[]> {
  const l = await db.getAllAsync<{ id: string; nome: string; telefone: string; ativo: number }>(
    'SELECT id, nome, telefone, ativo FROM motoristas WHERE excluido = 0 ORDER BY nome COLLATE NOCASE');
  return l.map((m) => ({ ...m, ativo: !!m.ativo }));
}
export async function salvarMotorista(db: SQLiteDatabase, m: Omit<Motorista, 'id'> & { id?: string }): Promise<string> {
  const id = m.id ?? randomUUID();
  await gravar(db, 'motoristas', id, { nome: m.nome, telefone: m.telefone, ativo: Number(m.ativo) });
  avisar('aqui');
  return id;
}

export async function listarCaminhoes(db: SQLiteDatabase): Promise<Caminhao[]> {
  const l = await db.getAllAsync<{ id: string; nome: string; motorista_id: string | null; proprio: number; ativo: number; parado_de: string | null; parado_ate: string | null; parado_motivo: string; presenca: string | null }>(
    'SELECT * FROM caminhoes WHERE excluido = 0 ORDER BY nome COLLATE NOCASE');
  return l.map((c) => ({ id: c.id, nome: c.nome, motoristaId: c.motorista_id, proprio: !!c.proprio, ativo: !!c.ativo,
    parada: c.parado_de ? { de: c.parado_de, ate: c.parado_ate, motivo: c.parado_motivo } : null,
    presenca: c.presenca ? (JSON.parse(c.presenca) as Presenca) : null }));
}
export async function salvarCaminhao(db: SQLiteDatabase, c: Omit<Caminhao, 'id'> & { id?: string }) {
  const presenca = novaPresenca((await listarCaminhoes(db)).find((x) => x.id === c.id) ?? null, c, hoje());
  await gravar(db, 'caminhoes', c.id ?? randomUUID(), { nome: c.nome, motorista_id: c.motoristaId, proprio: Number(c.proprio), ativo: Number(c.ativo),
    parado_de: c.parada?.de ?? null, parado_ate: c.parada?.ate ?? null, parado_motivo: c.parada?.motivo ?? '',
    presenca: presenca && JSON.stringify(presenca) });
  avisar('aqui');
}

// ---------- lançamentos ----------
type LinhaLanc = {
  id: string; caminhao_id: string; motorista_id: string | null; data: string; destino: string;
  obs: string; valores: string; detalhe: string; pontos: number; manual: number; criado_em: string; conferir: number;
};
const paraLanc = (l: LinhaLanc): Lancamento => ({
  id: l.id, caminhaoId: l.caminhao_id, motoristaId: l.motorista_id, data: l.data, destino: l.destino,
  obs: l.obs, valores: JSON.parse(l.valores), detalhe: JSON.parse(l.detalhe), pontos: l.pontos, manual: !!l.manual, criadoEm: l.criado_em, conferir: !!l.conferir,
});

export async function listarLancamentos(db: SQLiteDatabase, caminhaoId?: string): Promise<Lancamento[]> {
  const ordem = 'ORDER BY data DESC, criado_em DESC';
  const l = caminhaoId === undefined
    ? await db.getAllAsync<LinhaLanc>(`SELECT * FROM lancamentos WHERE excluido = 0 ${ordem}`)
    : await db.getAllAsync<LinhaLanc>(`SELECT * FROM lancamentos WHERE excluido = 0 AND caminhao_id = ? ${ordem}`, caminhaoId);
  return l.map(paraLanc);
}

export async function salvarLancamento(
  db: SQLiteDatabase,
  l: Omit<Lancamento, 'id' | 'detalhe' | 'pontos' | 'manual' | 'criadoEm' | 'conferir'> & { id?: string; criadoEm?: string; pontosManual?: number; conferir?: boolean },
  calculo: Calculo,
) {
  await gravar(db, 'lancamentos', l.id ?? randomUUID(), {
    caminhao_id: l.caminhaoId, motorista_id: l.motoristaId, data: l.data, destino: l.destino.trim(), obs: l.obs.trim(),
    valores: JSON.stringify(l.valores), detalhe: JSON.stringify(calculo.detalhe), pontos: l.pontosManual ?? calculo.pontos,
    manual: Number(l.pontosManual !== undefined), criado_em: l.criadoEm ?? new Date().toISOString(), conferir: Number(l.conferir ?? false),
  });
  avisar('aqui');
}
/** O dono olhou o que os motoristas informaram e está certo. Daí em diante só ele mexe. */
export async function conferirLancamentos(db: SQLiteDatabase, ids: string[]) {
  await db.withTransactionAsync(async () => {
    for (const id of ids)
      await db.runAsync('UPDATE lancamentos SET conferir = 0, sujo = 1, atualizado_em = MAX(?, atualizado_em + 1) WHERE id = ?', Date.now(), id);
  });
  avisar('aqui');
}
export const apagarLancamento = (db: SQLiteDatabase, id: string) => excluir(db, 'lancamentos', id);

export async function listarAjustes(db: SQLiteDatabase, caminhaoId?: string): Promise<Ajuste[]> {
  const l = await db.getAllAsync<{ id: string; caminhao_id: string; data: string; pontos: number; motivo: string; criado_em: string }>(
    'SELECT * FROM ajustes WHERE excluido = 0 ORDER BY data DESC, criado_em DESC');
  return l.filter((a) => caminhaoId === undefined || a.caminhao_id === caminhaoId)
    .map((a) => ({ id: a.id, caminhaoId: a.caminhao_id, data: a.data, pontos: a.pontos, motivo: a.motivo, criadoEm: a.criado_em }));
}
export async function criarAjuste(db: SQLiteDatabase, a: Omit<Ajuste, 'id' | 'criadoEm'>) {
  await gravar(db, 'ajustes', randomUUID(), { caminhao_id: a.caminhaoId, data: a.data, pontos: a.pontos, motivo: a.motivo.trim(), criado_em: new Date().toISOString() });
  avisar('aqui');
}
export const apagarAjuste = (db: SQLiteDatabase, id: string) => excluir(db, 'ajustes', id);

/** Refaz os pontos das viagens que ainda contam com as regras de agora. Pontos escritos à mão e viagem com dado faltando ficam como estavam. */
export async function recalcularPeriodo(db: SQLiteDatabase): Promise<{ feitos: number; pulados: number }> {
  const regras = await lerRegras(db);
  const inicio = inicioPeriodo(regras.periodo, hoje());
  const linhas = await db.getAllAsync<LinhaLanc>('SELECT * FROM lancamentos WHERE excluido = 0 AND manual = 0 AND data >= ?', inicio);
  let feitos = 0, pulados = 0;
  await db.withTransactionAsync(async () => {
    for (const l of linhas) {
      const c = calcular(regras, JSON.parse(l.valores));
      if (c.faltando.length) { pulados++; continue; }
      await gravar(db, 'lancamentos', l.id, { ...l, pontos: c.pontos, detalhe: JSON.stringify(c.detalhe) });
      feitos++;
    }
  });
  avisar('aqui');
  return { feitos, pulados };
}

// ---------- escala ----------
export async function carregarPlacar(db: SQLiteDatabase) {
  const regras = await lerRegras(db);
  const caminhoes = await listarCaminhoes(db);
  const motoristas = await listarMotoristas(db);
  const lancamentos = await listarLancamentos(db);
  const ajustes = await listarAjustes(db);
  const placar = montarPlacar(caminhoes, lancamentos, ajustes, inicioPeriodo(regras.periodo, hoje()), hoje(), regras.periodo === 'dia');
  return { regras, caminhoes, motoristas, lancamentos, ajustes, ordem: ordenar(placar, regras.criterio) };
}
export async function lerEscala(db: SQLiteDatabase, data: string) {
  const dados = await carregarPlacar(db);
  const linha = await db.getFirstAsync<{ itens: string }>('SELECT itens FROM escalas WHERE id = ? AND excluido = 0', data);
  const dia = conciliar(linha ? (JSON.parse(linha.itens) as ItemEscala[]) : [], dados.ordem, data);
  // Lugares de carga já usados, do mais frequente para o menos, para virar botão.
  const usos = new Map<string, number>();
  for (const e of await db.getAllAsync<{ itens: string }>('SELECT itens FROM escalas WHERE excluido = 0 ORDER BY id DESC LIMIT 60'))
    for (const i of JSON.parse(e.itens) as ItemEscala[]) if (i.local) usos.set(i.local, (usos.get(i.local) ?? 0) + 1);
  const locais = [...usos].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([l]) => l);
  return { ...dados, ...dia, locais, viagensDoDia: dados.lancamentos.filter((l) => l.data === data) };
}
export async function gravarEscala(db: SQLiteDatabase, data: string, itens: ItemEscala[]) {
  await gravar(db, 'escalas', data, { itens: JSON.stringify(soOQueFoiMexido(itens)) });
  avisar('aqui');
}
export const apagarEscala = (db: SQLiteDatabase, data: string) => excluir(db, 'escalas', data);

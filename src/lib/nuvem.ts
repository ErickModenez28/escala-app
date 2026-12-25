import * as SecureStore from 'expo-secure-store';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { dataCurta } from './datas';
import { avisar, gravarPreferencia, lerPreferencia, NOMES_TABELAS, TABELAS, type Celula, type Tabela } from './banco';

/** Vazio = app só neste celular, sem conta. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

const LOTE = 400;
type Linha = Record<string, Celula>;
export type Conta = {
  usuario: { id: string; nome: string; email: string; papel: 'dono' | 'membro' | 'motorista'; motoristaId?: string };
  empresa: { id: string; nome: string; bloqueada: boolean };
  link: string | null;
};
export type Pessoa = { id: string; nome: string; email: string; papel: 'dono' | 'membro' | 'motorista'; motorista_id: string | null };

export class ErroNuvem extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

// ---------- sessão ----------
// No Android a chave da sessão fica no cofre do sistema; no navegador (testes), junto das preferências.
const lerToken = (db: SQLiteDatabase) => (Platform.OS === 'web' ? lerPreferencia(db, 'token') : SecureStore.getItemAsync('token'));
async function gravarToken(db: SQLiteDatabase, token: string | null) {
  if (Platform.OS === 'web') await gravarPreferencia(db, 'token', token);
  else if (token === null) await SecureStore.deleteItemAsync('token');
  else await SecureStore.setItemAsync('token', token);
}
const contaGuardada = async (db: SQLiteDatabase): Promise<Conta | null> => JSON.parse((await lerPreferencia(db, 'conta')) ?? 'null');
export async function lerConta(db: SQLiteDatabase): Promise<Conta | null> {
  if (!API_URL || !(await lerToken(db))) return null;
  return contaGuardada(db);
}

/** Quem usa este celular. O do motorista continua sendo dele mesmo quando a sessão acaba: nunca vira tela de dono. */
export type Modo = 'novo' | 'gestao' | 'motorista';
export async function lerModo(db: SQLiteDatabase): Promise<Modo> {
  if (!API_URL) return 'gestao';
  const conta = await contaGuardada(db);
  if (conta) return conta.usuario.papel === 'motorista' ? 'motorista' : 'gestao';
  if ((await lerPreferencia(db, 'inicio')) === 'gestao') return 'gestao';
  return (await db.getFirstAsync('SELECT 1 AS x FROM caminhoes LIMIT 1')) ? 'gestao' : 'novo';
}
export async function escolherInicio(db: SQLiteDatabase, v: 'gestao' | null) {
  await gravarPreferencia(db, 'inicio', v);
  avisar('nuvem');
}
const gravarConta = (db: SQLiteDatabase, c: Conta) =>
  gravarPreferencia(db, 'conta', JSON.stringify({ usuario: c.usuario, empresa: c.empresa, link: c.link } satisfies Conta));

async function chamar<T>(metodo: 'GET' | 'POST' | 'DELETE', caminho: string, corpo?: object, token?: string | null): Promise<T> {
  const parar = new AbortController();
  const relogio = setTimeout(() => parar.abort(), 25_000);
  try {
    let r: Response;
    let texto: string;
    try {
      r = await fetch(API_URL + caminho, {
        method: metodo, signal: parar.signal,
        headers: { ...(corpo && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
        body: corpo && JSON.stringify(corpo),
      });
      texto = await r.text();
    } catch {
      throw new ErroNuvem(0, 'Sem conexão com o servidor.');
    }
    let j: (T & { erro?: string }) | null = null;
    try { j = JSON.parse(texto); } catch { /* resposta que não veio da API */ }
    if (!r.ok || !j) throw new ErroNuvem(r.status, j?.erro ?? 'O servidor não respondeu direito. Tente de novo.');
    return j;
  } finally {
    clearTimeout(relogio);
  }
}
async function autenticado<T>(db: SQLiteDatabase, metodo: 'GET' | 'POST' | 'DELETE', caminho: string, corpo?: object): Promise<T> {
  const token = await lerToken(db);
  if (!token) throw new ErroNuvem(401, 'Entre na sua conta.');
  try {
    return await chamar<T>(metodo, caminho, corpo, token);
  } catch (e) {
    // Só esquece a sessão que falhou, não uma que acabou de ser aberta.
    if (e instanceof ErroNuvem && e.status === 401 && (await lerToken(db)) === token) await gravarToken(db, null);
    throw e;
  }
}

// ---------- entrar ----------
export type Entrada = Conta & { token: string; nova: boolean };
export const cadastrar = async (d: { empresa: string; nome: string; email: string; senha: string }): Promise<Entrada> => ({ ...(await chamar<Conta & { token: string }>('POST', '/cadastro', d)), nova: true });
export const entrar = async (d: { email: string; senha: string }): Promise<Entrada> => ({ ...(await chamar<Conta & { token: string }>('POST', '/entrar', d)), nova: false });
export const usarConvite = async (d: { codigo: string; nome: string; email: string; senha: string }): Promise<Entrada> => ({ ...(await chamar<Conta & { token: string }>('POST', '/convites/usar', d)), nova: false });

export const entrarMotorista = async (codigo: string): Promise<Entrada> => ({ ...(await chamar<Conta & { token: string }>('POST', '/motorista/entrar', { codigo })), nova: false });

/** De quem são os dados: da empresa ou, no celular do motorista, só dele. */
const donoDosDados = (e: Conta) => (e.usuario.motoristaId ? `${e.empresa.id}:${e.usuario.motoristaId}` : e.empresa.id);

/** Este celular já tem dados que não são desta conta? Então o usuário precisa decidir o que fazer com eles. */
export async function precisaDecidir(db: SQLiteDatabase, e: Entrada): Promise<boolean> {
  const deQuem = await lerPreferencia(db, 'empresaDosDados');
  if (deQuem === donoDosDados(e) || (e.nova && !deQuem)) return false;
  return !!(await db.getFirstAsync('SELECT 1 AS x FROM caminhoes WHERE excluido = 0 LIMIT 1'));
}
export async function adotarConta(db: SQLiteDatabase, e: Entrada, dadosDaqui: 'juntar' | 'descartar') {
  if ((await lerPreferencia(db, 'empresaDosDados')) !== donoDosDados(e)) {
    for (const t of NOMES_TABELAS) {
      if (dadosDaqui === 'descartar') await db.runAsync(`DELETE FROM ${t}`);
      // Ao entrar numa conta que já existe, as regras e as escalas de lá é que valem.
      else if (!e.nova && (t === 'config' || t === 'escalas')) await db.runAsync(`DELETE FROM ${t}`);
      else await db.runAsync(`UPDATE ${t} SET sujo = 1`);
    }
    await gravarPreferencia(db, 'cursor', '0');
    await gravarPreferencia(db, 'empresaDosDados', donoDosDados(e));
  }
  await gravarConta(db, e);
  await gravarToken(db, e.token);
  avisar('nuvem');
}
export async function sair(db: SQLiteDatabase) {
  const motorista = (await lerModo(db)) === 'motorista';
  if (motorista && (await db.getFirstAsync('SELECT 1 AS x FROM lancamentos WHERE sujo = 1 LIMIT 1')))
    throw new ErroNuvem(0, 'Tem viagem que ainda não foi enviada. Conecte à internet antes de sair.');
  await autenticado(db, 'POST', '/sair').catch(() => {});
  await gravarToken(db, null);
  if (motorista) {
    // Os dados são da transportadora: não ficam no celular de quem saiu.
    for (const t of NOMES_TABELAS) await db.runAsync(`DELETE FROM ${t}`);
    for (const p of ['conta', 'empresaDosDados', 'cursor', 'ultimaSinc', 'recusadas', 'inicio']) await gravarPreferencia(db, p, null);
    avisar('nuvem');
  }
  mudarEstado({ erro: null });
}

// ---------- conta ----------
export async function atualizarConta(db: SQLiteDatabase) {
  await gravarConta(db, await autenticado<Conta>(db, 'GET', '/eu'));
}
export const criarConvite = (db: SQLiteDatabase, motoristaId?: string) => autenticado<{ codigo: string; horas: number }>(db, 'POST', '/convites', { motoristaId });
export const listarEquipe = async (db: SQLiteDatabase) => (await autenticado<{ equipe: Pessoa[] }>(db, 'GET', '/equipe')).equipe;
export const tirarPessoa = (db: SQLiteDatabase, id: string) => autenticado(db, 'DELETE', `/equipe/${id}`);
export const trocarSenha = (db: SQLiteDatabase, atual: string, nova: string) => autenticado(db, 'POST', '/senha', { atual, nova });
export async function ligarLink(db: SQLiteDatabase, ligado: boolean) {
  await autenticado(db, 'POST', '/link', { ligado });
  await atualizarConta(db);
}
export async function apagarConta(db: SQLiteDatabase, senha: string) {
  await autenticado(db, 'POST', '/conta/apagar', { senha });
  await gravarToken(db, null);
  await gravarPreferencia(db, 'empresaDosDados', null);
  await gravarPreferencia(db, 'ultimaSinc', null);
}

// ---------- sincronização ----------
type Estado = { rodando: boolean; erro: string | null };
let estado: Estado = { rodando: false, erro: null };
const ouvintes = new Set<() => void>();
function mudarEstado(p: Partial<Estado>) {
  estado = { ...estado, ...p };
  for (const f of ouvintes) f();
}
export function useEstadoNuvem() {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado, () => estado);
}

async function pegarSujos(db: SQLiteDatabase): Promise<{ mudancas: Partial<Record<Tabela, Linha[]>>; total: number }> {
  const mudancas: Partial<Record<Tabela, Linha[]>> = {};
  let total = 0;
  // Na ordem das tabelas: caminhão e motorista sobem antes da viagem que cita os dois.
  for (const t of NOMES_TABELAS) {
    if (total >= LOTE) break;
    const linhas = await db.getAllAsync<Linha>(
      `SELECT id, atualizado_em, excluido, ${TABELAS[t].join(', ')} FROM ${t} WHERE sujo = 1 ORDER BY atualizado_em LIMIT ?`, LOTE - total);
    if (linhas.length) mudancas[t] = linhas;
    total += linhas.length;
  }
  return { mudancas, total };
}
async function receber(db: SQLiteDatabase, t: Tabela, l: Linha): Promise<boolean> {
  const cols = TABELAS[t];
  // Edição daqui que ainda não subiu e é mais nova continua valendo.
  const r = await db.runAsync(
    `INSERT INTO ${t} (id, atualizado_em, excluido, sujo, ${cols.join(', ')}) VALUES (?, ?, ?, 0, ${cols.map(() => '?').join(', ')})
     ON CONFLICT(id) DO UPDATE SET atualizado_em = excluded.atualizado_em, excluido = excluded.excluido, sujo = 0,
       ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}
     WHERE (${t}.sujo = 0 AND excluded.atualizado_em <> ${t}.atualizado_em) OR excluded.atualizado_em > ${t}.atualizado_em`,
    [l.id, l.atualizado_em, l.excluido, ...cols.map((c) => l[c] ?? null)]);
  return r.changes > 0;
}

const MOTIVOS: Record<string, string> = {
  conferida: 'já tinha sido conferida e ficou como estava',
  apagada: 'tinha sido apagada por quem cuida da escala',
  caminhao: 'não foi aceita, porque o caminhão não está mais no seu nome',
};
/** Guarda o que o servidor não aceitou, para o motorista ficar sabendo em vez de a viagem sumir. */
async function anotarRecusas(db: SQLiteDatabase, recusadas: { id: string; motivo: string }[]) {
  const avisos: string[] = await lerRecusas(db);
  for (const r of recusadas) {
    const l = await db.getFirstAsync<{ data: string; destino: string }>('SELECT data, destino FROM lancamentos WHERE id = ?', r.id);
    if (l) avisos.push(`A viagem de ${dataCurta(l.data)}${l.destino ? ` para ${l.destino}` : ''} ${MOTIVOS[r.motivo] ?? 'não foi aceita'}.`);
  }
  if (avisos.length) await gravarPreferencia(db, 'recusadas', JSON.stringify(avisos));
}
export const lerRecusas = async (db: SQLiteDatabase): Promise<string[]> => JSON.parse((await lerPreferencia(db, 'recusadas')) ?? '[]');
export const limparRecusas = (db: SQLiteDatabase) => gravarPreferencia(db, 'recusadas', null);

type Resposta = {
  ate: number; mais: boolean; mudancas: Partial<Record<Tabela, Linha[]>>;
  /** Só para motorista: a resposta é tudo que ele pode ver, e substitui o que estava aqui. */
  tudo?: boolean; recusadas?: { id: string; motivo: string }[];
};
async function rodar(db: SQLiteDatabase) {
  let chegou = false;
  try {
    for (let volta = 0; volta < 200; volta++) {
      const { mudancas, total } = await pegarSujos(db);
      const desde = Number((await lerPreferencia(db, 'cursor')) ?? 0);
      const empresa = await lerPreferencia(db, 'empresaDosDados');
      const r = await autenticado<Resposta>(db, 'POST', '/sincronizar', { desde, mudancas });
      // Trocou de conta enquanto esperava a resposta: ela não serve mais.
      if ((await lerPreferencia(db, 'empresaDosDados')) !== empresa) return;
      for (const t of NOMES_TABELAS)
        for (const l of mudancas[t] ?? []) await db.runAsync(`UPDATE ${t} SET sujo = 0 WHERE id = ? AND atualizado_em = ?`, l.id, l.atualizado_em);
      if (r.recusadas?.length) await anotarRecusas(db, r.recusadas);
      if (r.tudo) {
        await db.withTransactionAsync(async () => {
          for (const t of NOMES_TABELAS) {
            await db.runAsync(`DELETE FROM ${t} WHERE sujo = 0`);
            for (const l of r.mudancas[t] ?? []) await receber(db, t, l);
          }
        });
        chegou = true;
      } else for (const t of NOMES_TABELAS) for (const l of r.mudancas[t] ?? []) if (await receber(db, t, l)) chegou = true;
      // Só anda o marcador depois de gravar tudo: se cair no meio, recebe de novo sem estragar nada.
      await gravarPreferencia(db, 'cursor', String(r.ate));
      if (!r.mais && total < LOTE) break;
    }
    await gravarPreferencia(db, 'ultimaSinc', new Date().toISOString());
  } finally {
    if (chegou) avisar('nuvem');
  }
}

let emCurso: Promise<void> | null = null;
let repetir = false;
/** Pode ser chamada à vontade: nunca roda duas ao mesmo tempo, e quem chega no meio garante mais uma volta. */
export function sincronizar(db: SQLiteDatabase): Promise<void> {
  if (emCurso) {
    repetir = true;
    return emCurso;
  }
  emCurso = (async () => {
    if (!(await lerConta(db))) return;
    mudarEstado({ rodando: true });
    try {
      do {
        repetir = false;
        await rodar(db);
      } while (repetir);
      mudarEstado({ erro: null });
    } catch (e) {
      mudarEstado({ erro: e instanceof Error ? e.message : String(e) });
    }
  })().finally(() => {
    emCurso = null;
    mudarEstado({ rodando: false });
  });
  return emCurso;
}

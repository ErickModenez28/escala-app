// Cópia de segurança do banco inteiro num arquivo compactado, fora do serviço onde o banco mora.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { Banco } from './banco.ts';
import { NOMES } from './tabelas.ts';

// Sessões e convites ficam de fora: valem como chave de acesso e se refazem entrando de novo.
const TODAS = ['empresas', 'usuarios', ...NOMES];
const ARQUIVO = /^escala-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json\.gz$/;
type Copia = { app: 'escala-api'; versao: number; criadaEm: string; tabelas: Record<string, string[]> };

export async function gravarCopia(banco: Banco, pasta: string, guardar = 90, agora = new Date()) {
  const copia: Copia = await banco.transacao(async (q) => {
    // Uma foto só: nada que mude no meio deixa a cópia incoerente.
    await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const [{ versao }] = await q<{ versao: number }>('SELECT max(numero)::int AS versao FROM migracoes');
    const tabelas: Copia['tabelas'] = {};
    for (const t of TODAS) tabelas[t] = (await q<{ l: string }>(`SELECT row_to_json(t)::text AS l FROM ${t} t`)).map((x) => x.l);
    return { app: 'escala-api', versao, criadaEm: agora.toISOString(), tabelas };
  });
  await mkdir(pasta, { recursive: true });
  const nome = `escala-${agora.toISOString().slice(0, 19).replaceAll(':', '-')}.json.gz`;
  const caminho = join(pasta, nome);
  await writeFile(`${caminho}.parcial`, gzipSync(JSON.stringify(copia)), { mode: 0o600 });
  await lerCopia(`${caminho}.parcial`);
  await rename(`${caminho}.parcial`, caminho);
  // Só depois de a nova estar conferida é que as mais velhas saem.
  const velhas = (await readdir(pasta)).filter((n) => ARQUIVO.test(n)).sort().slice(0, -guardar);
  for (const n of velhas) await rm(join(pasta, n));
  return { caminho, linhas: contar(copia) };
}

export const contar = (c: Copia) => Object.fromEntries(TODAS.map((t) => [t, c.tabelas[t].length]));

export async function lerCopia(caminho: string): Promise<Copia> {
  let c: Copia;
  try {
    c = JSON.parse(gunzipSync(await readFile(caminho)).toString('utf8'));
  } catch {
    throw new Error('O arquivo está estragado ou não é uma cópia do Escala.');
  }
  if (c?.app !== 'escala-api' || !TODAS.every((t) => Array.isArray(c.tabelas?.[t]))) throw new Error('O arquivo não é uma cópia do Escala.');
  return c;
}

/** Só aceita banco vazio, para nunca passar por cima de dados. */
export async function restaurarCopia(banco: Banco, c: Copia) {
  await banco.transacao(async (q) => {
    const [{ versao }] = await q<{ versao: number }>('SELECT max(numero)::int AS versao FROM migracoes');
    if (versao !== c.versao) throw new Error(`A cópia é da versão ${c.versao} do banco, e este está na ${versao}.`);
    if ((await q('SELECT 1 FROM empresas LIMIT 1')).length) throw new Error('Este banco já tem dados. Restaure num banco vazio.');
    for (const t of TODAS)
      for (let i = 0; i < c.tabelas[t].length; i += 500)
        await q(`INSERT INTO ${t} SELECT * FROM json_populate_recordset(NULL::${t}, $1::json)`, [`[${c.tabelas[t].slice(i, i + 500).join(',')}]`]);
  });
}

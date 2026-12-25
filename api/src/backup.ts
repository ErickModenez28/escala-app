//   npm run backup                       (guarda uma cópia na pasta PASTA_BACKUP)
//   npm run restaurar -- arquivo.json.gz (devolve uma cópia para um banco vazio)
// O endereço do banco vem de .env.backup, se existir, ou do .env.
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

import { abrirBanco } from './banco.ts';
import { contar, gravarCopia, lerCopia, restaurarCopia } from './copia.ts';

const [acao, arquivo] = process.argv.slice(2);
const daqui = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// Restaurar nunca usa o .env.backup, que aponta para o banco de produção.
const env = (acao === 'restaurar' ? ['../.env'] : ['../.env.backup', '../.env']).map(daqui).find((p) => existsSync(p));
if (env) loadEnvFile(env);

const banco = await abrirBanco(process.env.DATABASE_URL, daqui('../dados'), { criarTabelas: acao === 'restaurar' });
try {
  if (acao === 'restaurar') {
    if (!arquivo) throw new Error('Diga qual arquivo restaurar.');
    const c = await lerCopia(arquivo);
    await restaurarCopia(banco, c);
    console.log('Restaurado:', contar(c), '\nTodos precisam entrar de novo no app.');
  } else {
    const r = await gravarCopia(banco, process.env.PASTA_BACKUP || daqui('../../../escala-backups'));
    console.log('Cópia guardada em', r.caminho, r.linhas);
  }
} catch (e) {
  console.error('FALHOU:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await banco.fechar();
}

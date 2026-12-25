// Controle de quem tem acesso, enquanto a cobrança é manual.
//   npm run admin -- listar
//   npm run admin -- liberar fulano@email.com 30     (mais 30 dias, a partir do vencimento ou de hoje)
//   npm run admin -- liberar fulano@email.com sempre
//   npm run admin -- bloquear fulano@email.com
//   npm run admin -- senha fulano@email.com          (cria uma senha provisória)
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

import { abrirBanco } from './banco.ts';
import { guardarSenha, novoCodigo } from './seguranca.ts';

const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) loadEnvFile(env);
const [acao, email = '', dias] = process.argv.slice(2);
const banco = await abrirBanco(process.env.DATABASE_URL, fileURLToPath(new URL('../dados', import.meta.url)));
const daEmpresa = '(SELECT empresa_id FROM usuarios WHERE email = $1)';
const chave = email.trim().toLowerCase();
const conferir = (l: unknown[]) => console.log(l.length ? 'Feito.' : 'Ninguém com esse e-mail.');

if (acao === 'listar') {
  console.table(await banco.consulta(`
    SELECT e.nome AS transportadora, u.email AS dono, COALESCE(to_char(e.acesso_ate, 'DD/MM/YYYY'), 'sempre') AS acesso_ate,
           (SELECT count(*)::int FROM caminhoes c WHERE c.empresa_id = e.id AND c.excluido = 0 AND c.ativo = 1) AS caminhoes,
           (SELECT count(*)::int FROM lancamentos l WHERE l.empresa_id = e.id AND l.excluido = 0) AS viagens
      FROM empresas e JOIN usuarios u ON u.empresa_id = e.id AND u.papel = 'dono' ORDER BY e.criado_em`));
} else if (acao === 'liberar' && dias === 'sempre') {
  conferir(await banco.consulta(`UPDATE empresas SET acesso_ate = NULL WHERE id = ${daEmpresa} RETURNING id`, [chave]));
} else if (acao === 'liberar' && Number.isInteger(Number(dias)) && Number(dias) > 0) {
  conferir(await banco.consulta(`UPDATE empresas SET acesso_ate = GREATEST(COALESCE(acesso_ate, now()), now()) + make_interval(days => $2) WHERE id = ${daEmpresa} RETURNING id`, [chave, Number(dias)]));
} else if (acao === 'bloquear') {
  conferir(await banco.consulta(`UPDATE empresas SET acesso_ate = now() WHERE id = ${daEmpresa} RETURNING id`, [chave]));
} else if (acao === 'senha') {
  const nova = novoCodigo() + novoCodigo().slice(0, 4);
  const r = await banco.consulta<{ id: string }>('UPDATE usuarios SET senha = $2 WHERE email = $1 RETURNING id', [chave, await guardarSenha(nova)]);
  if (r.length) {
    await banco.consulta('DELETE FROM sessoes WHERE usuario_id = $1', [r[0].id]);
    console.log(`Senha provisória: ${nova}`);
  } else conferir(r);
} else {
  console.log('Use: listar | liberar EMAIL DIAS | liberar EMAIL sempre | bloquear EMAIL | senha EMAIL');
}
await banco.fechar();

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

import { abrirBanco } from './banco.ts';
import { criarServidor } from './servidor.ts';

const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) loadEnvFile(env);

const { DATABASE_URL, PORT = '3333', HOST = '127.0.0.1', NODE_ENV } = process.env;
if (!DATABASE_URL && NODE_ENV === 'production') throw new Error('Falta DATABASE_URL: em produção a API não usa o banco embutido.');

const banco = await abrirBanco(DATABASE_URL, fileURLToPath(new URL('../dados', import.meta.url)));
const app = await criarServidor(banco, {
  urlPublica: (process.env.URL_PUBLICA || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/+$/, ''),
  origens: process.env.CORS_ORIGENS?.split(',').map((x) => x.trim()).filter(Boolean),
  proxy: process.env.PROXY === '1',
  fuso: process.env.FUSO || undefined,
  log: true,
});
await app.listen({ port: Number(PORT), host: HOST });

for (const sinal of ['SIGINT', 'SIGTERM'] as const)
  process.once(sinal, async () => {
    await app.close();
    await banco.fechar();
    process.exit(0);
  });

import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

const CUSTO = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const derivar = (senha: string, sal: Buffer) =>
  new Promise<Buffer>((ok, erro) => scrypt(senha.normalize('NFKC'), sal, 32, CUSTO, (e, k) => (e ? erro(e) : ok(k))));

export async function guardarSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${(await derivar(senha, sal)).toString('hex')}`;
}

// Para e-mail que não existe, faz a mesma conta: assim o tempo de resposta não entrega quem tem cadastro.
const FALSA = `${'00'.repeat(16)}:${'00'.repeat(32)}`;
export async function conferirSenha(senha: string, guardada: string | undefined): Promise<boolean> {
  const [sal, chave] = (guardada ?? FALSA).split(':').map((x) => Buffer.from(x, 'hex'));
  return timingSafeEqual(await derivar(senha, sal), chave) && guardada !== undefined;
}

export const novoToken = () => randomBytes(32).toString('base64url');
export const resumo = (t: string) => createHash('sha256').update(t).digest('hex');

// Sem letras e números que se confundem (0/O, 1/I/L).
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const novoCodigo = () => Array.from({ length: 8 }, () => LETRAS[randomInt(LETRAS.length)]).join('');
export const limparCodigo = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

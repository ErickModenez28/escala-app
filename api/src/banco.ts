import pg from 'pg';

export type Consulta = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
export type Banco = {
  consulta: Consulta;
  /** Tudo dentro vale junto ou não vale nada. */
  transacao: <T>(f: (q: Consulta) => Promise<T>) => Promise<T>;
  fechar: () => Promise<void>;
};

export async function abrirBanco(url: string | undefined, pasta?: string, { criarTabelas = true } = {}): Promise<Banco> {
  const banco = url ? abrirPostgres(url) : await abrirEmbutido(pasta);
  if (criarTabelas) await migrar(banco);
  return banco;
}

/** Banco fora desta máquina: só com criptografia e certificado conferido, diga o endereço o que disser. */
export function enderecoSeguro(url: string): string {
  const u = new URL(url);
  // "?host=" troca o destino por baixo do pano, depois desta conferência.
  if (u.searchParams.has('host')) throw new Error('DATABASE_URL não pode ter "host" depois do "?".');
  if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return url;
  for (const p of ['ssl', 'uselibpqcompat', 'sslnegotiation']) u.searchParams.delete(p);
  u.searchParams.set('sslmode', 'verify-full');
  return u.toString();
}

function abrirPostgres(url: string): Banco {
  const pool = new pg.Pool({ connectionString: enderecoSeguro(url), max: 10, connectionTimeoutMillis: 10_000 });
  // Sem isto, a queda de uma conexão parada derruba o processo inteiro.
  pool.on('error', (e) => console.error('Conexão com o banco caiu:', e.message));
  return {
    consulta: async <T>(sql: string, p: unknown[] = []) => (await pool.query(sql, p)).rows as T[],
    transacao: async (f) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const r = await f(async <T>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[]);
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    fechar: () => pool.end(),
  };
}

/** Postgres de verdade rodando dentro do Node. Sem pasta, fica só na memória (testes). */
async function abrirEmbutido(pasta?: string): Promise<Banco> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create(pasta);
  return {
    consulta: async <T>(sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as T[],
    transacao: async <T>(f: (q: Consulta) => Promise<T>) =>
      (await db.transaction((t) => f(async <L>(sql: string, p: unknown[] = []) => (await t.query(sql, p)).rows as L[]))) as T,
    fechar: () => db.close(),
  };
}

const CONTROLE = `
  empresa_id UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  seq BIGINT NOT NULL,
  atualizado_em BIGINT NOT NULL,
  excluido SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (empresa_id, id)`;

const MIGRACOES: string[][] = [
  [
    `CREATE TABLE empresas (
      id UUID PRIMARY KEY, nome TEXT NOT NULL, criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      acesso_ate TIMESTAMPTZ, seq BIGINT NOT NULL DEFAULT 0, link_token TEXT UNIQUE)`,
    `CREATE TABLE usuarios (
      id UUID PRIMARY KEY, empresa_id UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL,
      papel TEXT NOT NULL CHECK (papel IN ('dono', 'membro')), criado_em TIMESTAMPTZ NOT NULL DEFAULT now())`,
    `CREATE INDEX ix_usuarios_empresa ON usuarios(empresa_id)`,
    `CREATE TABLE sessoes (
      token_hash TEXT PRIMARY KEY, usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      usada_em TIMESTAMPTZ NOT NULL DEFAULT now(), expira_em TIMESTAMPTZ NOT NULL)`,
    `CREATE INDEX ix_sessoes_usuario ON sessoes(usuario_id)`,
    `CREATE TABLE convites (
      codigo_hash TEXT PRIMARY KEY, empresa_id UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
      expira_em TIMESTAMPTZ NOT NULL)`,
    `CREATE TABLE motoristas (${CONTROLE}, nome TEXT NOT NULL, telefone TEXT NOT NULL, ativo SMALLINT NOT NULL)`,
    `CREATE TABLE caminhoes (${CONTROLE}, nome TEXT NOT NULL, motorista_id TEXT, proprio SMALLINT NOT NULL, ativo SMALLINT NOT NULL,
      parado_de TEXT, parado_ate TEXT, parado_motivo TEXT NOT NULL,
      FOREIGN KEY (empresa_id, motorista_id) REFERENCES motoristas(empresa_id, id))`,
    `CREATE TABLE cargas (${CONTROLE}, nome TEXT NOT NULL, valor DOUBLE PRECISION NOT NULL, ativo SMALLINT NOT NULL)`,
    `CREATE TABLE lancamentos (${CONTROLE}, caminhao_id TEXT NOT NULL, motorista_id TEXT, data TEXT NOT NULL,
      destino TEXT NOT NULL, obs TEXT NOT NULL, valores TEXT NOT NULL, detalhe TEXT NOT NULL,
      pontos DOUBLE PRECISION NOT NULL, manual SMALLINT NOT NULL, criado_em TEXT NOT NULL,
      FOREIGN KEY (empresa_id, caminhao_id) REFERENCES caminhoes(empresa_id, id),
      FOREIGN KEY (empresa_id, motorista_id) REFERENCES motoristas(empresa_id, id))`,
    `CREATE INDEX ix_lancamentos_data ON lancamentos(empresa_id, data)`,
    `CREATE TABLE ajustes (${CONTROLE}, caminhao_id TEXT NOT NULL, data TEXT NOT NULL, pontos DOUBLE PRECISION NOT NULL,
      motivo TEXT NOT NULL, criado_em TEXT NOT NULL,
      FOREIGN KEY (empresa_id, caminhao_id) REFERENCES caminhoes(empresa_id, id))`,
    `CREATE TABLE escalas (${CONTROLE}, itens TEXT NOT NULL)`,
    `CREATE TABLE config (${CONTROLE}, valor TEXT NOT NULL)`,
    ...['motoristas', 'caminhoes', 'cargas', 'lancamentos', 'ajustes', 'escalas', 'config'].map(
      (t) => `CREATE INDEX ix_${t}_seq ON ${t}(empresa_id, seq)`),
  ],
  // 2: acesso do motorista, que só informa as próprias viagens.
  [
    `ALTER TABLE usuarios DROP CONSTRAINT usuarios_papel_check`,
    `ALTER TABLE usuarios ADD COLUMN motorista_id TEXT`,
    `ALTER TABLE usuarios ADD CONSTRAINT usuarios_papel_check CHECK (papel IN ('dono', 'membro', 'motorista') AND (papel = 'motorista') = (motorista_id IS NOT NULL))`,
    `ALTER TABLE convites ADD COLUMN motorista_id TEXT`,
    `ALTER TABLE lancamentos ADD COLUMN conferir SMALLINT NOT NULL DEFAULT 0`,
    `CREATE INDEX ix_lancamentos_motorista ON lancamentos(empresa_id, motorista_id, data)`,
  ],
  // 3: desde quando o caminhão roda e quando ficou parado, para a virada diária dos pontos.
  [`ALTER TABLE caminhoes ADD COLUMN presenca TEXT`],
];

async function migrar(b: Banco) {
  await b.consulta('CREATE TABLE IF NOT EXISTS migracoes (numero INTEGER PRIMARY KEY, feita_em TIMESTAMPTZ NOT NULL DEFAULT now())');
  await b.transacao(async (q) => {
    // Duas cópias da API subindo juntas não podem migrar ao mesmo tempo.
    await q('LOCK TABLE migracoes IN ACCESS EXCLUSIVE MODE');
    const feitas = new Set((await q<{ numero: number }>('SELECT numero FROM migracoes')).map((m) => m.numero));
    for (const [i, passos] of MIGRACOES.entries()) {
      if (feitas.has(i + 1)) continue;
      for (const sql of passos) await q(sql);
      await q('INSERT INTO migracoes (numero) VALUES ($1)', [i + 1]);
    }
  });
}

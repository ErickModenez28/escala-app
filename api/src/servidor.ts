import cors from '@fastify/cors';
import limite from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';

import type { Banco, Consulta } from './banco.ts';
import { montarPagina, paginaNaoEncontrada } from './pagina.ts';
import { conferirSenha, guardarSenha, limparCodigo, novoCodigo, novoToken, resumo } from './seguranca.ts';
import { sincronizarMotorista } from './motorista.ts';
import { conferirLinha, ehId, gravarLinhas, NOMES, TABELAS, type Linha } from './tabelas.ts';

const DIAS_SESSAO = 180;
const LOTE = 500;
const FOLGA_RELOGIO = 5 * 60_000;

class Erro extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}
type Usuario = {
  id: string; nome: string; email: string; papel: 'dono' | 'membro' | 'motorista'; motorista_id: string | null;
  empresa_id: string; empresa: string; bloqueada: boolean; link_token: string | null; token_hash: string;
};
export type Opcoes = { urlPublica: string; origens?: string[]; proxy?: boolean; fuso?: string; log?: boolean | { write: (linha: string) => void } };

const texto = (min: number, max: number) => ({ type: 'string', minLength: min, maxLength: max });
const corpo = (props: Record<string, unknown>) => ({
  schema: { body: { type: 'object', required: Object.keys(props), properties: props, additionalProperties: false } },
});
const EMAIL = { type: 'string', maxLength: 200, pattern: '^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$' };
const limparEmail = (e: string) => e.trim().toLowerCase();

/** O endereço dos motoristas é a própria chave de acesso: não pode ficar nos registros do servidor. */
export const semCodigo = (url: string) => url.replace(/(\/p\/)[^/?#]+/gi, '$1***');
const registros = {
  serializers: { req: (r: FastifyRequest) => ({ method: r.method, url: semCodigo(r.url), remoteAddress: r.ip }) },
};

export async function criarServidor(banco: Banco, o: Opcoes) {
  const app = Fastify({ logger: o.log ? { ...registros, ...(typeof o.log === 'object' && { stream: o.log }) } : false, bodyLimit: 3 * 1024 * 1024, trustProxy: o.proxy ?? false });
  await app.register(cors, { origin: o.origens?.length ? o.origens : false, methods: ['GET', 'POST', 'DELETE'] });
  await app.register(limite, {
    max: 300, timeWindow: '1 minute',
    errorResponseBuilder: (_r, c) => new Erro(429, `Muitas tentativas. Espere ${c.after} e tente de novo.`),
  });
  // Senha e código de convite: poucas tentativas por IP.
  // E poucas senhas erradas por e-mail, venham de quantos endereços vierem.
  const erradas = new Map<string, { vezes: number; ate: number }>();
  const conferirTentativas = (email: string) => {
    const e = erradas.get(email);
    if (e && e.ate > Date.now() && e.vezes >= 20) throw new Erro(429, 'Muitas senhas erradas para este e-mail. Espere 15 minutos.');
  };
  const contarErrada = (email: string) => {
    const agora = Date.now();
    if (erradas.size > 10_000) for (const [k, v] of erradas) if (v.ate <= agora) erradas.delete(k);
    const e = erradas.get(email);
    if (e && e.ate > agora) e.vezes++;
    else erradas.set(email, { vezes: 1, ate: agora + 15 * 60_000 });
  };
  const apertado = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };

  app.setErrorHandler((e: Error & { statusCode?: number; validation?: unknown }, req, res) => {
    if (e instanceof Erro) return res.status(e.status).send({ erro: e.message });
    if (e.validation) return res.status(400).send({ erro: 'Confira os dados preenchidos.' });
    if ((e as { code?: string }).code === '23503') return res.status(400).send({ erro: 'Um registro cita um caminhão ou motorista que não existe.' });
    if (e.statusCode && e.statusCode < 500) return res.status(e.statusCode).send({ erro: 'Pedido inválido.' });
    req.log.error(e);
    return res.status(500).send({ erro: 'Erro no servidor. Tente de novo daqui a pouco.' });
  });
  app.setNotFoundHandler((_r, res) => res.status(404).send({ erro: 'Não encontrado.' }));

  async function abrirSessao(q: Consulta, usuarioId: string) {
    const token = novoToken();
    await q(`INSERT INTO sessoes (token_hash, usuario_id, expira_em) VALUES ($1, $2, now() + make_interval(days => $3))`, [resumo(token), usuarioId, DIAS_SESSAO]);
    return token;
  }
  async function quem(req: FastifyRequest): Promise<Usuario> {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new Erro(401, 'Entre na sua conta.');
    const [u] = await banco.consulta<Usuario & { renovar: boolean; retirado: boolean }>(
      `SELECT u.id, u.nome, u.email, u.papel, u.motorista_id, u.empresa_id, e.nome AS empresa, e.link_token, s.token_hash,
              COALESCE(e.acesso_ate < now(), false) AS bloqueada, s.usada_em < now() - interval '1 day' AS renovar,
              u.papel = 'motorista' AND COALESCE(m.excluido = 1 OR m.ativo = 0, true) AS retirado
         FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN empresas e ON e.id = u.empresa_id
         LEFT JOIN motoristas m ON m.empresa_id = u.empresa_id AND m.id = u.motorista_id
        WHERE s.token_hash = $1 AND s.expira_em > now()`, [resumo(token)]);
    if (!u) throw new Erro(401, 'Sua sessão acabou. Entre de novo.');
    if (u.retirado) throw new Erro(403, 'Seu acesso está desligado. Fale com quem cuida da escala.');
    // Quem usa sempre nunca precisa digitar a senha de novo.
    if (u.renovar) await banco.consulta(`UPDATE sessoes SET usada_em = now(), expira_em = now() + make_interval(days => $2) WHERE token_hash = $1`, [u.token_hash, DIAS_SESSAO]);
    return u;
  }
  const soDono = (u: Usuario) => {
    if (u.papel !== 'dono') throw new Erro(403, 'Só o dono da conta pode fazer isso.');
  };
  const naoMotorista = (u: Usuario) => {
    if (u.papel === 'motorista') throw new Erro(403, 'O acesso de motorista não permite isso.');
  };
  const perfil = (u: Usuario) => ({
    usuario: { id: u.id, nome: u.nome, email: u.email, papel: u.papel, ...(u.motorista_id && { motoristaId: u.motorista_id }) },
    empresa: { id: u.empresa_id, nome: u.empresa, bloqueada: u.bloqueada },
    link: u.link_token && u.papel !== 'motorista' ? `${o.urlPublica}/p/${u.link_token}` : null,
  });
  const repetido = (e: unknown) => (e as { code?: string })?.code === '23505';
  async function entrarCom(token: string) {
    return { token, ...perfil(await quem({ headers: { authorization: `Bearer ${token}` } } as FastifyRequest)) };
  }

  app.get('/saude', async () => {
    await banco.consulta('SELECT 1');
    return { ok: true };
  });

  // ---------- conta ----------
  app.post('/cadastro', { ...apertado, ...corpo({ empresa: texto(1, 120), nome: texto(1, 120), email: EMAIL, senha: texto(8, 200) }) }, async (req, res) => {
    const b = req.body as { empresa: string; nome: string; email: string; senha: string };
    if (!b.empresa.trim() || !b.nome.trim()) throw new Erro(400, 'Preencha o nome e a transportadora.');
    const senha = await guardarSenha(b.senha);
    try {
      const token = await banco.transacao(async (q) => {
        const empresa = randomUUID(), usuario = randomUUID();
        await q('INSERT INTO empresas (id, nome) VALUES ($1, $2)', [empresa, b.empresa.trim()]);
        await q(`INSERT INTO usuarios (id, empresa_id, nome, email, senha, papel) VALUES ($1, $2, $3, $4, $5, 'dono')`, [usuario, empresa, b.nome.trim(), limparEmail(b.email), senha]);
        return abrirSessao(q, usuario);
      });
      return res.status(201).send(await entrarCom(token));
    } catch (e) {
      if (repetido(e)) throw new Erro(409, 'Já existe uma conta com esse e-mail.');
      throw e;
    }
  });

  app.post('/entrar', { ...apertado, ...corpo({ email: EMAIL, senha: texto(1, 200) }) }, async (req) => {
    const b = req.body as { email: string; senha: string };
    const email = limparEmail(b.email);
    conferirTentativas(email);
    // Conta antes de conferir: muitos pedidos ao mesmo tempo não passam juntos pelo limite.
    contarErrada(email);
    const [u] = await banco.consulta<{ id: string; senha: string }>('SELECT id, senha FROM usuarios WHERE email = $1', [email]);
    if (!(await conferirSenha(b.senha, u?.senha))) throw new Erro(401, 'E-mail ou senha errados.');
    erradas.delete(email);
    await banco.consulta('DELETE FROM sessoes WHERE expira_em < now()');
    return entrarCom(await abrirSessao(banco.consulta, u.id));
  });

  app.post('/sair', async (req) => {
    const u = await quem(req);
    await banco.consulta('DELETE FROM sessoes WHERE token_hash = $1', [u.token_hash]);
    return { ok: true };
  });

  app.get('/eu', async (req) => perfil(await quem(req)));

  app.post('/senha', { ...apertado, ...corpo({ atual: texto(1, 200), nova: texto(8, 200) }) }, async (req) => {
    const u = await quem(req);
    const b = req.body as { atual: string; nova: string };
    const [x] = await banco.consulta<{ senha: string }>('SELECT senha FROM usuarios WHERE id = $1', [u.id]);
    if (!(await conferirSenha(b.atual, x?.senha))) throw new Erro(403, 'A senha atual está errada.');
    const nova = await guardarSenha(b.nova);
    await banco.transacao(async (q) => {
      await q('UPDATE usuarios SET senha = $2 WHERE id = $1', [u.id, nova]);
      await q('DELETE FROM sessoes WHERE usuario_id = $1 AND token_hash <> $2', [u.id, u.token_hash]);
    });
    return { ok: true };
  });

  /** Dono apaga a transportadora inteira; membro apaga só o próprio acesso. */
  app.post('/conta/apagar', { ...apertado, ...corpo({ senha: texto(1, 200) }) }, async (req) => {
    const u = await quem(req);
    const [x] = await banco.consulta<{ senha: string }>('SELECT senha FROM usuarios WHERE id = $1', [u.id]);
    if (!(await conferirSenha((req.body as { senha: string }).senha, x?.senha))) throw new Erro(403, 'A senha está errada.');
    if (u.papel === 'dono') {
      await banco.transacao(async (q) => {
        for (const t of [...NOMES].reverse()) await q(`DELETE FROM ${t} WHERE empresa_id = $1`, [u.empresa_id]);
        await q('DELETE FROM empresas WHERE id = $1', [u.empresa_id]);
      });
    } else await banco.consulta('DELETE FROM usuarios WHERE id = $1', [u.id]);
    return { ok: true };
  });

  // ---------- equipe ----------
  app.post('/convites', async (req) => {
    const u = await quem(req);
    soDono(u);
    // Com motorista, o código dá o acesso dele; sem, o de alguém da equipe.
    const motorista = (req.body as { motoristaId?: unknown } | undefined)?.motoristaId ?? null;
    if (motorista !== null) {
      const existe = ehId(motorista) && (await banco.consulta('SELECT 1 FROM motoristas WHERE empresa_id = $1 AND id = $2 AND excluido = 0 AND ativo = 1', [u.empresa_id, motorista])).length;
      if (!existe) throw new Erro(404, 'Este motorista ainda não chegou ao servidor. Sincronize e tente de novo.');
    }
    const codigo = novoCodigo();
    await banco.transacao(async (q) => {
      await q('DELETE FROM convites WHERE expira_em < now() OR (empresa_id = $1 AND motorista_id IS NOT DISTINCT FROM $2)', [u.empresa_id, motorista]);
      await q(`INSERT INTO convites (codigo_hash, empresa_id, motorista_id, expira_em) VALUES ($1, $2, $3, now() + interval '48 hours')`, [resumo(codigo), u.empresa_id, motorista]);
    });
    return { codigo: `${codigo.slice(0, 4)}-${codigo.slice(4)}`, horas: 48 };
  });

  app.post('/convites/usar', { ...apertado, ...corpo({ codigo: texto(1, 40), nome: texto(1, 120), email: EMAIL, senha: texto(8, 200) }) }, async (req, res) => {
    const b = req.body as { codigo: string; nome: string; email: string; senha: string };
    if (!b.nome.trim()) throw new Erro(400, 'Preencha o seu nome.');
    const senha = await guardarSenha(b.senha);
    try {
      const token = await banco.transacao(async (q) => {
        const [c] = await q<{ empresa_id: string }>('DELETE FROM convites WHERE codigo_hash = $1 AND motorista_id IS NULL AND expira_em > now() RETURNING empresa_id', [resumo(limparCodigo(b.codigo))]);
        if (!c) throw new Erro(404, 'Código errado ou vencido. Peça um novo.');
        const id = randomUUID();
        await q(`INSERT INTO usuarios (id, empresa_id, nome, email, senha, papel) VALUES ($1, $2, $3, $4, $5, 'membro')`, [id, c.empresa_id, b.nome.trim(), limparEmail(b.email), senha]);
        return abrirSessao(q, id);
      });
      return res.status(201).send(await entrarCom(token));
    } catch (e) {
      if (repetido(e)) throw new Erro(409, 'Já existe uma conta com esse e-mail.');
      throw e;
    }
  });

  /** Motorista entra só com o código: sem e-mail nem senha. Celular novo ou código novo desliga o acesso anterior dele. */
  app.post('/motorista/entrar', { ...apertado, ...corpo({ codigo: texto(1, 40) }) }, async (req, res) => {
    // Senha que ninguém conhece e e-mail que não existe: por aqui só se entra com código.
    const senha = await guardarSenha(novoToken());
    const token = await banco.transacao(async (q) => {
      const [c] = await q<{ empresa_id: string; motorista_id: string }>(
        'DELETE FROM convites WHERE codigo_hash = $1 AND motorista_id IS NOT NULL AND expira_em > now() RETURNING empresa_id, motorista_id', [resumo(limparCodigo((req.body as { codigo: string }).codigo))]);
      if (!c) throw new Erro(404, 'Código errado ou vencido. Peça um novo.');
      const [m] = await q<{ nome: string }>('SELECT nome FROM motoristas WHERE empresa_id = $1 AND id = $2 AND excluido = 0 AND ativo = 1', [c.empresa_id, c.motorista_id]);
      if (!m) throw new Erro(403, 'Seu acesso está desligado. Fale com quem cuida da escala.');
      await q('DELETE FROM usuarios WHERE empresa_id = $1 AND motorista_id = $2', [c.empresa_id, c.motorista_id]);
      const id = randomUUID();
      await q(`INSERT INTO usuarios (id, empresa_id, nome, email, senha, papel, motorista_id) VALUES ($1, $2, $3, $4, $5, 'motorista', $6)`,
        [id, c.empresa_id, m.nome, `${id}@motorista.invalid`, senha, c.motorista_id]);
      return abrirSessao(q, id);
    });
    return res.status(201).send(await entrarCom(token));
  });

  app.get('/equipe', async (req) => {
    const u = await quem(req);
    naoMotorista(u);
    return { equipe: await banco.consulta('SELECT id, nome, email, papel, motorista_id FROM usuarios WHERE empresa_id = $1 ORDER BY papel, nome', [u.empresa_id]) };
  });

  app.delete('/equipe/:id', { schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } } } }, async (req) => {
    const u = await quem(req);
    soDono(u);
    const { id } = req.params as { id: string };
    const r = await banco.consulta(`DELETE FROM usuarios WHERE id = $1 AND empresa_id = $2 AND papel <> 'dono' RETURNING id`, [id, u.empresa_id]);
    if (!r.length) throw new Erro(404, 'Pessoa não encontrada.');
    return { ok: true };
  });

  // ---------- sincronização ----------
  app.post('/sincronizar', {
    schema: { body: { type: 'object', required: ['desde', 'mudancas'], properties: { desde: { type: 'integer', minimum: 0 }, mudancas: { type: 'object' } } } },
  }, async (req) => {
    const u = await quem(req);
    if (u.bloqueada) throw new Erro(402, 'O acesso desta transportadora está vencido. Seus dados continuam neste celular.');
    const b = req.body as { desde: number; mudancas: Record<string, unknown> };

    let total = 0;
    for (const [t, linhas] of Object.entries(b.mudancas)) {
      if (!TABELAS[t] || !Array.isArray(linhas)) throw new Erro(400, 'Tabela desconhecida.');
      total += linhas.length;
      for (const l of linhas) {
        const motivo = conferirLinha(t, l);
        if (motivo) throw new Erro(400, `Registro recusado em ${t}: ${motivo}.`);
      }
    }
    if (total > LOTE) throw new Erro(413, `Mande no máximo ${LOTE} registros por vez.`);

    if (u.papel === 'motorista')
      return banco.transacao((q) => sincronizarMotorista(q, { empresa: u.empresa_id, motorista: u.motorista_id! }, b.desde, (b.mudancas.lancamentos ?? []) as Linha[], Date.now() + FOLGA_RELOGIO));

    return banco.transacao(async (q) => {
      // Esta linha trava a empresa: as gravações dela entram em fila e "seq" nunca é pulado por quem está lendo.
      const [e] = await q<{ seq: string | number }>('UPDATE empresas SET seq = seq + $2 WHERE id = $1 RETURNING seq', [u.empresa_id, total]);
      const ultimo = Number(e.seq);
      let seq = ultimo - total;
      const teto = Date.now() + FOLGA_RELOGIO;
      for (const t of NOMES) seq = await gravarLinhas(q, t, u.empresa_id, (b.mudancas[t] as Linha[] | undefined) ?? [], seq, teto);
      // Se o celular diz estar à frente do servidor, o banco foi refeito: manda tudo de novo.
      const desde = b.desde > ultimo ? 0 : b.desde;
      const achados = await q<{ tabela: string; seq: string | number; linha: Record<string, unknown> }>(
        `SELECT * FROM (${NOMES.map((t) => `(SELECT '${t}' AS tabela, seq, json_build_object(${
          ['id', 'atualizado_em', 'excluido', ...Object.keys(TABELAS[t].colunas)].map((c) => `'${c}', ${c}`).join(', ')}) AS linha
          FROM ${t} WHERE empresa_id = $1 AND seq > $2 ORDER BY seq LIMIT ${LOTE + 1})`).join(' UNION ALL ')}) tudo
         ORDER BY seq LIMIT ${LOTE + 1}`, [u.empresa_id, desde]);
      const mais = achados.length > LOTE;
      const pagina = achados.slice(0, LOTE);
      const mudancas: Record<string, unknown[]> = {};
      for (const a of pagina) (mudancas[a.tabela] ??= []).push(a.linha);
      return { ate: mais ? Number(pagina[pagina.length - 1].seq) : ultimo, mais, mudancas };
    });
  });

  // ---------- link dos motoristas ----------
  app.post('/link', { ...corpo({ ligado: { type: 'boolean' } }) }, async (req) => {
    const u = await quem(req);
    soDono(u);
    const token = (req.body as { ligado: boolean }).ligado ? novoToken().slice(0, 24) : null;
    await banco.consulta('UPDATE empresas SET link_token = $2 WHERE id = $1', [u.empresa_id, token]);
    return { link: token ? `${o.urlPublica}/p/${token}` : null };
  });

  app.get('/p/:token', async (req, res) => {
    const { token } = req.params as { token: string };
    const [e] = await banco.consulta<{ id: string; nome: string }>(
      'SELECT id, nome FROM empresas WHERE link_token = $1 AND (acesso_ate IS NULL OR acesso_ate > now())', [token]);
    res.headers({
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    if (!e) return res.status(404).send(paginaNaoEncontrada());
    return res.send(await montarPagina(banco.consulta, e, o.fuso ?? 'America/Sao_Paulo'));
  });

  return app;
}

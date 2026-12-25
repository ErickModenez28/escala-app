import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import pgLer from 'pg-connection-string';

import { abrirBanco, enderecoSeguro, type Banco } from '../src/banco.ts';
import { gravarCopia, lerCopia, restaurarCopia } from '../src/copia.ts';
import { criarServidor } from '../src/servidor.ts';

let banco: Banco;
let app: Awaited<ReturnType<typeof criarServidor>>;
let ip = 0;
before(async () => {
  banco = await abrirBanco(undefined);
  app = await criarServidor(banco, { urlPublica: 'https://x', proxy: true });
});
after(async () => {
  await app.close();
  await banco.fechar();
});

type Resp = { status: number; corpo: any; texto: string };
async function chamar(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object, token?: string, ipFixo?: string): Promise<Resp> {
  const r = await app.inject({
    method, url, payload,
    headers: { 'x-forwarded-for': ipFixo ?? `10.0.${ip >> 8}.${ip++ & 255}`, ...(token && { authorization: `Bearer ${token}` }) },
  });
  let corpo: unknown = null;
  try { corpo = r.json(); } catch { /* página html */ }
  return { status: r.statusCode, corpo, texto: r.body };
}
let n = 0;
async function novaConta(empresa = 'Transportes Teste') {
  const email = `dono${++n}@teste.com`;
  const r = await chamar('POST', '/cadastro', { empresa, nome: 'Dono', email, senha: 'senha-de-teste' });
  assert.equal(r.status, 201, r.texto);
  return { token: r.corpo.token as string, email, corpo: r.corpo };
}
const caminhao = (id: string, nome: string, quando: number, extra = {}) =>
  ({ id, nome, motorista_id: null, proprio: 0, ativo: 1, parado_de: null, parado_ate: null, parado_motivo: '', atualizado_em: quando, excluido: 0, ...extra });
const viagem = (id: string, caminhao_id: string, pontos: number, data: string, quando: number) =>
  ({ id, caminhao_id, motorista_id: null, data, destino: 'Uberaba', obs: '', valores: '{}', detalhe: '[]', pontos, manual: 0, conferir: 0, criado_em: `${data}T10:00:00Z`, atualizado_em: quando, excluido: 0 });
const sinc = (token: string, desde: number, mudancas: object = {}) => chamar('POST', '/sincronizar', { desde, mudancas }, token);

test('cadastro, entrada, saída', async () => {
  const c = await novaConta();
  assert.equal(c.corpo.usuario.papel, 'dono');
  assert.equal((await chamar('POST', '/cadastro', { empresa: 'X', nome: 'Y', email: c.email.toUpperCase(), senha: 'senha-de-teste' })).status, 409);
  assert.equal((await chamar('POST', '/cadastro', { empresa: 'X', nome: 'Y', email: 'ruim', senha: 'senha-de-teste' })).status, 400);
  assert.equal((await chamar('POST', '/cadastro', { empresa: 'X', nome: 'Y', email: 'a@b.co', senha: 'curta' })).status, 400);
  assert.equal((await chamar('POST', '/entrar', { email: c.email, senha: 'errada' })).status, 401);
  assert.equal((await chamar('POST', '/entrar', { email: 'ninguem@b.co', senha: 'errada' })).status, 401);
  const e = await chamar('POST', '/entrar', { email: ` ${c.email.toUpperCase()} `, senha: 'senha-de-teste' });
  assert.equal(e.status, 200);
  assert.equal((await chamar('GET', '/eu', undefined, e.corpo.token)).status, 200);
  await chamar('POST', '/sair', undefined, e.corpo.token);
  assert.equal((await chamar('GET', '/eu', undefined, e.corpo.token)).status, 401);
  assert.equal((await chamar('GET', '/eu')).status, 401);
  assert.equal((await chamar('GET', '/eu', undefined, c.token)).status, 200);
});

test('nem senha nem token ficam legíveis no banco', async () => {
  const c = await novaConta();
  const tudo = JSON.stringify([await banco.consulta('SELECT * FROM usuarios'), await banco.consulta('SELECT * FROM sessoes')]);
  assert.ok(!tudo.includes('senha-de-teste') && !tudo.includes(c.token));
});

test('trocar a senha derruba os outros aparelhos', async () => {
  const c = await novaConta();
  const outro = (await chamar('POST', '/entrar', { email: c.email, senha: 'senha-de-teste' })).corpo.token;
  assert.equal((await chamar('POST', '/senha', { atual: 'errada', nova: 'outra-senha-1' }, c.token)).status, 403);
  assert.equal((await chamar('POST', '/senha', { atual: 'senha-de-teste', nova: 'outra-senha-1' }, c.token)).status, 200);
  assert.equal((await chamar('GET', '/eu', undefined, outro)).status, 401);
  assert.equal((await chamar('GET', '/eu', undefined, c.token)).status, 200);
  assert.equal((await chamar('POST', '/entrar', { email: c.email, senha: 'outra-senha-1' })).status, 200);
});

test('muitas senhas erradas travam', async () => {
  let ultimo = 0;
  for (let i = 0; i < 11; i++) ultimo = (await chamar('POST', '/entrar', { email: 'x@y.zz', senha: 'n' }, undefined, '9.9.9.9')).status;
  assert.equal(ultimo, 429);
});

test('trocar de endereço não dribla o limite de senhas erradas', async () => {
  const c = await novaConta();
  const r = await Promise.all(Array.from({ length: 24 }, () => chamar('POST', '/entrar', { email: c.email, senha: 'errada' })));
  assert.equal(r.filter((x) => x.status === 401).length, 20);
  assert.equal((await chamar('POST', '/entrar', { email: c.email, senha: 'senha-de-teste' })).status, 429);
  assert.equal((await chamar('GET', '/eu', undefined, c.token)).status, 200);
});

test('convite vale uma vez, só o dono cria e remove', async () => {
  const d = await novaConta();
  const { codigo } = (await chamar('POST', '/convites', undefined, d.token)).corpo;
  const m = await chamar('POST', '/convites/usar', { codigo: codigo.toLowerCase(), nome: 'Irmão', email: 'irmao@teste.com', senha: 'senha-de-teste' });
  assert.equal(m.status, 201, m.texto);
  assert.equal(m.corpo.empresa.id, d.corpo.empresa.id);
  assert.equal((await chamar('POST', '/convites/usar', { codigo, nome: 'Outro', email: 'outro@teste.com', senha: 'senha-de-teste' })).status, 404);
  assert.equal((await chamar('POST', '/convites', undefined, m.corpo.token)).status, 403);
  assert.equal((await chamar('POST', '/link', { ligado: true }, m.corpo.token)).status, 403);
  assert.equal((await chamar('GET', '/equipe', undefined, m.corpo.token)).corpo.equipe.length, 2);
  // E-mail repetido não pode queimar o convite.
  const c2 = (await chamar('POST', '/convites', undefined, d.token)).corpo.codigo;
  assert.equal((await chamar('POST', '/convites/usar', { codigo: c2, nome: 'Z', email: 'irmao@teste.com', senha: 'senha-de-teste' })).status, 409);
  assert.equal((await chamar('POST', '/convites/usar', { codigo: c2, nome: 'Z', email: 'z@teste.com', senha: 'senha-de-teste' })).status, 201);
  assert.equal((await chamar('DELETE', `/equipe/${d.corpo.usuario.id}`, undefined, d.token)).status, 404);
  assert.equal((await chamar('DELETE', `/equipe/${m.corpo.usuario.id}`, undefined, d.token)).status, 200);
  assert.equal((await chamar('GET', '/eu', undefined, m.corpo.token)).status, 401);
});

test('vale a edição mais nova, venha na ordem que vier', async () => {
  const c = await novaConta();
  const a = await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'Volvo', 1000)] });
  assert.equal(a.status, 200, a.texto);
  await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'Volvo novo', 3000)] });
  const velho = await sinc(c.token, a.corpo.ate, { caminhoes: [caminhao('c1', 'Volvo atrasado', 2000)] });
  assert.equal(velho.corpo.mudancas.caminhoes[0].nome, 'Volvo novo');
  assert.deepEqual((await sinc(c.token, velho.corpo.ate)).corpo.mudancas, {});
  const some = await sinc(c.token, velho.corpo.ate, { caminhoes: [caminhao('c1', 'Volvo novo', 4000, { excluido: 1 })] });
  assert.equal(some.corpo.mudancas.caminhoes[0].excluido, 1);
});

test('relógio adiantado é contido', async () => {
  const c = await novaConta();
  const r = await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'Futuro', Date.now() + 9e9)] });
  assert.ok(r.corpo.mudancas.caminhoes[0].atualizado_em <= Date.now() + 6 * 60_000);
});

test('uma empresa nunca vê nem altera a outra', async () => {
  const a = await novaConta(), b = await novaConta();
  await sinc(a.token, 0, { caminhoes: [caminhao('igual', 'Da A', 1000)] });
  const r = await sinc(b.token, 0, { caminhoes: [caminhao('igual', 'Da B', 9000)] });
  assert.deepEqual(r.corpo.mudancas.caminhoes.map((x: any) => x.nome), ['Da B']);
  assert.deepEqual((await sinc(a.token, 0)).corpo.mudancas.caminhoes.map((x: any) => x.nome), ['Da A']);
  // Viagem apontando para caminhão que só existe na outra empresa.
  await sinc(a.token, 0, { caminhoes: [caminhao('soDaA', 'Só da A', 1000)] });
  assert.equal((await sinc(b.token, 0, { lancamentos: [viagem('v1', 'soDaA', 1, '2026-12-01', 1)] })).status, 400);
});

test('dados estranhos são recusados inteiros', async () => {
  const c = await novaConta();
  const ruins: object[] = [
    { usuarios: [] }, { caminhoes: 'x' }, { caminhoes: [caminhao('c1', '', 1)] }, { caminhoes: [caminhao("'; DROP", 'A', 1)] },
    { caminhoes: [caminhao('ok', 'A', 1), caminhao('c1', 'A', 1, { ativo: 7 })] }, { caminhoes: [caminhao('c1', 'A', 1.5)] },
    { config: [{ id: 'outra', valor: '{}', atualizado_em: 1, excluido: 0 }] }, { config: [{ id: 'regras', valor: 'x', atualizado_em: 1, excluido: 0 }] },
    { escalas: [{ id: 'hoje', itens: '[]', atualizado_em: 1, excluido: 0 }] },
  ];
  for (const m of ruins) assert.equal((await sinc(c.token, 0, m)).status, 400, JSON.stringify(m));
  assert.deepEqual((await sinc(c.token, 0)).corpo.mudancas, {});
  assert.equal((await sinc(c.token, 0, { caminhoes: Array.from({ length: 501 }, (_, i) => caminhao(`c${i}`, 'A', 1)) })).status, 413);
});

test('sincronizar vai poucas vezes ao banco, tenha quantos registros tiver', async () => {
  let idas = 0;
  const contado: Banco = {
    consulta: (sql, p) => (idas++, banco.consulta(sql, p)),
    transacao: (f) => (idas += 2, banco.transacao((q) => f((sql, p) => (idas++, q(sql, p))))),
    fechar: async () => {},
  };
  const outro = await criarServidor(contado, { urlPublica: 'https://x' });
  const c = await novaConta();
  const mandar = async (mudancas: object) => {
    idas = 0;
    const r = await outro.inject({ method: 'POST', url: '/sincronizar', payload: { desde: 0, mudancas }, headers: { authorization: `Bearer ${c.token}` } });
    assert.equal(r.statusCode, 200, r.body);
    return idas;
  };
  assert.ok((await mandar({})) <= 5, `${idas} idas sem nada novo`);
  const cheio = { caminhoes: [caminhao('c1', 'A', 1)], lancamentos: Array.from({ length: 499 }, (_, i) => viagem(`v${i}`, 'c1', 1, '2026-12-01', 1)) };
  assert.ok((await mandar(cheio)) <= 7, `${idas} idas com 500 registros`);
  await outro.close();
});

test('os valores voltam idênticos, e repetido no mesmo envio fica o mais novo', async () => {
  const c = await novaConta();
  const texto = `Zé "da" \\ carga\n\t{},'; DROP -- 🚚 ç`;
  const v = { ...viagem('v1', 'c1', 1234.5678901234567, '2026-12-01', 7), destino: texto, valores: '{"km":0.1,"n":"\\u0000"}', manual: 1 };
  const envio = { caminhoes: [caminhao('c1', 'Novo', 9), caminhao('c1', 'Velho', 5)], lancamentos: [v] };
  assert.equal((await sinc(c.token, 0, envio)).status, 200);
  const r = (await sinc(c.token, 0)).corpo.mudancas;
  assert.deepEqual(r.lancamentos, [v]);
  assert.deepEqual(r.caminhoes, [caminhao('c1', 'Novo', 9, { presenca: null })]);
  // Emoji cortado ao meio pelo limite de letras do celular.
  assert.equal((await sinc(c.token, 0, { caminhoes: [caminhao('c2', 'Volvo \ud83d', 1)] })).status, 200);
});

const pessoa = (id: string, nome: string, extra = {}) => ({ id, nome, telefone: '34999990000', ativo: 1, atualizado_em: 1, excluido: 0, ...extra });
const REGRAS = { versao: 1, combinar: 'multiplicar', casas: 0, periodo: 'tudo', criterio: 'pontos', primeiraHora: '06:00', intervaloMin: 30, fatores: [
  { id: 'km', nome: 'Distância', ativo: true, tipo: 'numero', unidade: 'km', modo: 'proporcional', peso: 7, faixas: [], seguirDestino: true },
  { id: 'carga', nome: 'Carga', ativo: true, tipo: 'lista', opcoes: [] }] };
const HOJE = new Date().toISOString().slice(0, 10);
/** Empresa com dois motoristas, cada um com o seu caminhão, e os dois já com acesso. */
async function comMotoristas() {
  const dono = await novaConta('Pai Transportes');
  const r = await sinc(dono.token, 0, {
    motoristas: [pessoa('m1', 'José'), pessoa('m2', 'Pedro')],
    caminhoes: [caminhao('c1', 'Volvo', 1, { motorista_id: 'm1' }), caminhao('c2', 'Scania', 1, { motorista_id: 'm2' })],
    cargas: [{ id: 'k1', nome: 'Milho', valor: 3, ativo: 1, atualizado_em: 1, excluido: 0 }],
    config: [{ id: 'regras', valor: JSON.stringify(REGRAS), atualizado_em: 1, excluido: 0 }],
    escalas: [{ id: HOJE, itens: '[{"caminhaoId":"c1"},{"caminhaoId":"c2"}]', atualizado_em: 1, excluido: 0 }],
    lancamentos: [{ ...viagem('doPedro', 'c2', 50, HOJE, 1), motorista_id: 'm2', destino: 'Segredo do Pedro' }],
    ajustes: [{ id: 'a1', caminhao_id: 'c1', data: HOJE, pontos: 5, motivo: 'Motivo reservado', criado_em: '', atualizado_em: 1, excluido: 0 }],
  });
  assert.equal(r.status, 200, r.texto);
  const acesso = async (motoristaId: string) => {
    const c = await chamar('POST', '/convites', { motoristaId }, dono.token);
    assert.equal(c.status, 200, c.texto);
    const e = await chamar('POST', '/motorista/entrar', { codigo: c.corpo.codigo });
    assert.equal(e.status, 201, e.texto);
    return { ...e.corpo, codigo: c.corpo.codigo } as { token: string; codigo: string; usuario: any; link: null };
  };
  return { dono, acesso, jose: await acesso('m1'), pedro: await acesso('m2') };
}
const minha = (id: string, extra = {}) => ({ ...viagem(id, 'c1', 0, HOJE, 10), motorista_id: 'm1', valores: '{"km":10,"carga":"k1"}', conferir: 1, ...extra });

test('motorista só enxerga o que é dele', async () => {
  const { jose, dono } = await comMotoristas();
  assert.equal(jose.usuario.papel, 'motorista');
  const r = await sinc(jose.token, 0);
  assert.equal(r.corpo.tudo, true);
  assert.deepEqual(Object.keys(r.corpo.mudancas).sort(), ['caminhoes', 'cargas', 'config', 'lancamentos', 'motoristas']);
  assert.deepEqual(r.corpo.mudancas.caminhoes.map((c: any) => c.nome), ['Volvo']);
  assert.deepEqual(r.corpo.mudancas.motoristas.map((c: any) => c.nome), ['José']);
  for (const t of ['Pedro', 'Scania', 'Segredo', 'reservado']) assert.ok(!r.texto.includes(t), t);
  // Nem quanto vale cada coisa.
  assert.equal(r.corpo.mudancas.cargas[0].valor, 0);
  assert.equal(JSON.parse(r.corpo.mudancas.config[0].valor).fatores[0].peso, 0);
  // Link, convite, equipe e afins são do dono.
  await chamar('POST', '/link', { ligado: true }, dono.token);
  assert.equal((await chamar('GET', '/eu', undefined, jose.token)).corpo.link, null);
  for (const [m, url, corpo] of [['GET', '/equipe'], ['POST', '/convites', {}], ['POST', '/link', { ligado: false }], ['DELETE', `/equipe/${jose.usuario.id}`]] as const)
    assert.equal((await chamar(m, url, corpo, jose.token)).status, 403, url);
  // Sem novidade, resposta vazia.
  assert.equal((await sinc(jose.token, r.corpo.ate)).corpo.tudo, false);
});

test('motorista informa, a API faz a conta, e o dono vê e muda', async () => {
  const { jose, dono } = await comMotoristas();
  const r = await sinc(jose.token, 0, { lancamentos: [minha('v1', { pontos: 9999, manual: 1, conferir: 0 })] });
  assert.equal(r.status, 200, r.texto);
  assert.deepEqual(r.corpo.recusadas, []);
  assert.equal(r.corpo.mudancas.lancamentos[0].pontos, 0);
  const doDono = async () => (await sinc(dono.token, 0)).corpo.mudancas.lancamentos.find((l: any) => l.id === 'v1');
  const v = await doDono();
  // 10 km x 7 x 3, e não o que o celular mandou.
  assert.deepEqual([v.pontos, v.manual, v.conferir, v.motorista_id], [210, 0, 1, 'm1']);
  // Enquanto não foi conferida, ele corrige.
  await sinc(jose.token, 0, { lancamentos: [minha('v1', { atualizado_em: 20, valores: '{"km":20,"carga":"k1"}' })] });
  assert.equal((await doDono()).pontos, 420);
  // O dono muda e confere: agora vale o dele, e o motorista não mexe mais.
  await sinc(dono.token, 0, { lancamentos: [{ ...(await doDono()), pontos: 100, manual: 1, conferir: 0, atualizado_em: 30 }] });
  const tarde = await sinc(jose.token, 0, { lancamentos: [minha('v1', { atualizado_em: 40, excluido: 1 })] });
  assert.deepEqual(tarde.corpo.recusadas, [{ id: 'v1', motivo: 'conferida' }]);
  assert.equal(tarde.corpo.mudancas.lancamentos.length, 1);
  assert.deepEqual([(await doDono()).pontos, (await doDono()).excluido], [100, 0]);
  // Apagada pelo dono não volta.
  await sinc(jose.token, 0, { lancamentos: [minha('v2')] });
  await sinc(dono.token, 0, { lancamentos: [minha('v2', { atualizado_em: 50, excluido: 1 })] });
  assert.equal((await sinc(jose.token, 0, { lancamentos: [minha('v2', { atualizado_em: 60 })] })).corpo.recusadas[0].motivo, 'apagada');
});

test('motorista não grava em nome dos outros', async () => {
  const { jose, dono } = await comMotoristas();
  const r = await sinc(jose.token, 0, {
    lancamentos: [minha('x1', { caminhao_id: 'c2' }), minha('doPedro', { destino: 'invadido' })],
    caminhoes: [caminhao('c2', 'Tomado', 99, { motorista_id: 'm1' })], motoristas: [pessoa('m2', 'Outro', { atualizado_em: 99 })],
    cargas: [{ id: 'k1', nome: 'Milho', valor: 900, ativo: 1, atualizado_em: 99, excluido: 0 }],
    config: [{ id: 'regras', valor: JSON.stringify({ ...REGRAS, casas: 2 }), atualizado_em: 99, excluido: 0 }],
    escalas: [{ id: HOJE, itens: '[]', atualizado_em: 99, excluido: 0 }],
    ajustes: [{ id: 'a9', caminhao_id: 'c1', data: HOJE, pontos: -500, motivo: '', criado_em: '', atualizado_em: 99, excluido: 0 }],
  });
  assert.deepEqual(r.corpo.recusadas, [{ id: 'x1', motivo: 'caminhao' }, { id: 'doPedro', motivo: 'conferida' }]);
  const d = (await sinc(dono.token, 0)).corpo.mudancas;
  assert.deepEqual(d.caminhoes.map((c: any) => c.nome).sort(), ['Scania', 'Volvo']);
  assert.deepEqual([d.cargas[0].valor, d.ajustes.length, d.lancamentos.length, d.lancamentos[0].destino], [3, 1, 1, 'Segredo do Pedro']);
  assert.ok(d.escalas[0].itens.includes('c2') && JSON.parse(d.config[0].valor).casas === 0);
  // Passou para o nome dele, mas em nome de outro motorista: entra como dele mesmo.
  await sinc(jose.token, 0, { lancamentos: [minha('v9', { motorista_id: 'm2' })] });
  assert.equal((await sinc(dono.token, 0)).corpo.mudancas.lancamentos.find((l: any) => l.id === 'v9').motorista_id, 'm1');
});

test('código do motorista: um uso, não vira acesso de equipe, e código novo derruba o celular velho', async () => {
  const { jose, dono, acesso } = await comMotoristas();
  assert.equal((await chamar('POST', '/motorista/entrar', { codigo: jose.codigo })).status, 404);
  const c = (await chamar('POST', '/convites', { motoristaId: 'm1' }, dono.token)).corpo.codigo;
  assert.equal((await chamar('POST', '/convites/usar', { codigo: c, nome: 'Esperto', email: 'esperto@x.com', senha: 'senha-de-teste' })).status, 404);
  const equipe = (await chamar('POST', '/convites', {}, dono.token)).corpo.codigo;
  assert.equal((await chamar('POST', '/motorista/entrar', { codigo: equipe })).status, 404);
  const novo = await acesso('m1');
  assert.equal((await sinc(jose.token, 0)).status, 401);
  assert.equal((await sinc(novo.token, 0)).status, 200);
  assert.equal((await chamar('POST', '/entrar', { email: `${novo.usuario.id}@motorista.invalid`, senha: 'sem-senha' })).status, 401);
  assert.equal((await chamar('POST', '/convites', { motoristaId: 'nao-existe' }, dono.token)).status, 404);
  // Motorista desativado no cadastro para na hora; tirado da equipe, também.
  await sinc(dono.token, 0, { motoristas: [pessoa('m1', 'José', { ativo: 0, atualizado_em: 9 })] });
  assert.equal((await sinc(novo.token, 0)).status, 403);
  const { equipe: gente } = (await chamar('GET', '/equipe', undefined, dono.token)).corpo;
  const pedro = gente.find((p: any) => p.motorista_id === 'm2');
  assert.equal((await chamar('DELETE', `/equipe/${pedro.id}`, undefined, dono.token)).status, 200);
  assert.equal((await chamar('POST', '/conta/apagar', { senha: 'senha-de-teste' }, dono.token)).status, 200);
});

test('presença do caminhão: vai e volta, celular antigo sem ela continua entrando, lixo não', async () => {
  const c = await novaConta();
  const presenca = '{"desde":"2026-12-01","fora":[{"de":"2026-12-05","ate":null}]}';
  const r = await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'Volvo', 1, { presenca }), caminhao('c2', 'Scania', 1)] });
  assert.equal(r.status, 200, r.texto);
  const volta = (await sinc(c.token, 0)).corpo.mudancas.caminhoes;
  assert.deepEqual(volta.map((x: any) => x.presenca), [presenca, null]);
  for (const ruim of ['{"desde":"ontem","fora":[]}', '{"desde":null,"fora":[{"de":1}]}', '[]', 'x'])
    assert.equal((await sinc(c.token, 0, { caminhoes: [caminhao('c3', 'X', 1, { presenca: ruim })] })).status, 400, ruim);
});

test('histórico grande chega completo em páginas', async () => {
  const c = await novaConta();
  await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'A', 1)] });
  for (let l = 0; l < 3; l++)
    assert.equal((await sinc(c.token, 0, { lancamentos: Array.from({ length: 400 }, (_, i) => viagem(`v${l}-${i}`, 'c1', 1, '2026-12-01', 1)) })).status, 200);
  const vistos = new Set<string>();
  let desde = 0, voltas = 0, mais = true;
  while (mais && voltas++ < 10) {
    const r = await sinc(c.token, desde);
    for (const x of r.corpo.mudancas.lancamentos ?? []) vistos.add(x.id);
    ({ ate: desde, mais } = r.corpo);
  }
  assert.equal(vistos.size, 1200);
  assert.equal(voltas, 3);
});

test('acesso vencido bloqueia a sincronização, e o celular à frente recomeça', async () => {
  const c = await novaConta();
  await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'A', 1)] });
  assert.equal((await sinc(c.token, 99999)).corpo.mudancas.caminhoes.length, 1);
  await banco.consulta(`UPDATE empresas SET acesso_ate = now() - interval '1 day' WHERE id = $1`, [c.corpo.empresa.id]);
  assert.equal((await sinc(c.token, 0)).status, 402);
  assert.equal((await chamar('GET', '/eu', undefined, c.token)).corpo.empresa.bloqueada, true);
});

test('página dos motoristas mostra placar e escala, sem executar nome malicioso', async () => {
  const c = await novaConta('Silva & Filhos');
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  await sinc(c.token, 0, {
    motoristas: [{ id: 'm1', nome: 'Fulano Secreto', telefone: '34999990000', ativo: 1, atualizado_em: 1, excluido: 0 }],
    caminhoes: [caminhao('c1', '<script>alert(1)</script>', 1), caminhao('c2', 'Scania', 1, { motorista_id: 'm1' }), caminhao('c3', 'De férias', 1, { parado_de: '2020-01-01' })],
    lancamentos: [viagem('v1', 'c2', 1500, hoje, 1)],
    ajustes: [{ id: 'a1', caminhao_id: 'c2', data: hoje, pontos: -500, motivo: 'segredo', criado_em: 'x', atualizado_em: 1, excluido: 0 }],
    escalas: [{ id: hoje, itens: JSON.stringify([{ caminhaoId: 'c2', hora: '05:45', recado: 'Levar lona' }, { caminhaoId: 'c1' }]), atualizado_em: 1, excluido: 0 }],
  });
  const { link } = (await chamar('POST', '/link', { ligado: true }, c.token)).corpo;
  const caminho = link.replace('https://x', '');
  const p = await chamar('GET', caminho);
  assert.equal(p.status, 200, p.texto);
  assert.ok(!p.texto.includes('<script>'));
  for (const t of ['Silva &#38; Filhos', '05:45', 'Levar lona', 'Ainda sem horário: &#60;script&#62;', '1.000', 'Parados: De férias']) assert.ok(p.texto.includes(t), t);
  for (const t of ['Fulano Secreto', '34999990000', 'segredo']) assert.ok(!p.texto.includes(t), t);
  await chamar('POST', '/link', { ligado: false }, c.token);
  assert.equal((await chamar('GET', caminho)).status, 404);
});

test('apagar a conta leva tudo junto', async () => {
  const c = await novaConta();
  await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'A', 1)], lancamentos: [viagem('v1', 'c1', 1, '2026-12-01', 1)] });
  assert.equal((await chamar('POST', '/conta/apagar', { senha: 'errada' }, c.token)).status, 403);
  assert.equal((await chamar('POST', '/conta/apagar', { senha: 'senha-de-teste' }, c.token)).status, 200);
  assert.equal((await chamar('GET', '/eu', undefined, c.token)).status, 401);
  const [r] = await banco.consulta<{ n: number }>('SELECT count(*)::int AS n FROM lancamentos WHERE empresa_id = $1', [c.corpo.empresa.id]);
  assert.equal(r.n, 0);
});

test('banco de fora só com certificado conferido', async () => {
  for (const fim of ['', '?sslmode=disable', '?sslmode=no-verify', '?sslmode=require&uselibpqcompat=true', '?ssl=false', '?ssl=0&sslmode=prefer']) {
    const { ssl } = pgLer.parse(enderecoSeguro(`postgres://u:s%40x@banco.exemplo.com/b${fim}`));
    assert.deepEqual(ssl, {}, fim);
  }
  assert.throws(() => enderecoSeguro('postgres://u:s@localhost/b?host=banco.exemplo.com'));
  assert.equal(enderecoSeguro('postgres://u:s@localhost/b'), 'postgres://u:s@localhost/b');
  // Um servidor que responde "não uso criptografia" não recebe nem o usuário.
  let recebido = 0;
  const falso = createServer((s) => { s.on('error', () => {}); s.on('data', (d) => { recebido += d.length; s.write('N'); }); }).listen(0);
  await once(falso, 'listening');
  const { port } = falso.address() as { port: number };
  await assert.rejects(abrirBanco(`postgres://u:s@${hostname()}:${port}/b?sslmode=disable`), /SSL/);
  assert.equal(recebido, 8);
  falso.close();
});

test('o código do link nunca aparece nos registros', async () => {
  let registro = '';
  const outro = await criarServidor(banco, { urlPublica: 'https://x', log: { write: (l) => { registro += l; } } });
  await outro.inject({ url: '/p/codigo-secreto-123?x=1' });
  await outro.inject({ url: '/P/codigo-secreto-123' });
  await outro.inject({ url: '/saude', headers: { authorization: 'Bearer chave-da-sessao' } });
  await outro.close();
  assert.ok(registro.includes('/p/***') && registro.includes('/saude'));
  assert.ok(!registro.includes('codigo-secreto') && !registro.includes('chave-da-sessao'));
});

test('a cópia de segurança volta igual num banco novo', async () => {
  const c = await novaConta('Cópia "ção" & Cia');
  await sinc(c.token, 0, { caminhoes: [caminhao('c1', 'Volvo', 1)], lancamentos: [viagem('v1', 'c1', 1234.5678, '2026-12-01', 1)] });
  const pasta = await mkdtemp(join(tmpdir(), 'escala-copia-'));
  const novo = await abrirBanco(undefined);
  try {
    await writeFile(join(pasta, 'foto-da-familia.jpg'), 'x');
    await gravarCopia(banco, pasta, 2, new Date('2026-01-01T10:00:00Z'));
    await gravarCopia(banco, pasta, 2, new Date('2026-01-02T10:00:00Z'));
    const { caminho } = await gravarCopia(banco, pasta, 2, new Date('2026-01-03T10:00:00Z'));
    assert.deepEqual((await readdir(pasta)).sort(), ['escala-2026-01-02T10-00-00.json.gz', 'escala-2026-01-03T10-00-00.json.gz', 'foto-da-familia.jpg']);
    const copia = await lerCopia(caminho);
    await restaurarCopia(novo, copia);
    for (const t of ['empresas', 'usuarios', 'caminhoes', 'lancamentos', 'ajustes', 'escalas']) {
      const sql = `SELECT row_to_json(t)::text AS l FROM ${t} t ORDER BY 1`;
      assert.deepEqual(await novo.consulta(sql), await banco.consulta(sql), t);
    }
    await assert.rejects(restaurarCopia(novo, copia), /já tem dados/);
    const app2 = await criarServidor(novo, { urlPublica: 'https://x' });
    const r = await app2.inject({ method: 'POST', url: '/entrar', payload: { email: c.email, senha: 'senha-de-teste' } });
    assert.equal(r.statusCode, 200);
    await app2.close();
    await writeFile(caminho, 'estragado');
    await assert.rejects(lerCopia(caminho), /estragado/);
  } finally {
    await novo.fechar();
    await rm(pasta, { recursive: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcular, comCargas, daUnidade, MODELOS, regrasPadrao as semCargas, validar, type FatorNumero, type FatorLista } from '../src/lib/regras.ts';
import { conciliar, horaDaPosicao, inicioPeriodo, montarPlacar, ordenar, sugestoes, estaParado, type Lancamento, type Parada } from '../src/lib/escala.ts';
import { lerNumero, mostrar } from '../src/lib/numeros.ts';
import { dataCompleta, lerHora } from '../src/lib/datas.ts';
import { montarRelatorio, relatorioHtml, relatorioTexto } from '../src/lib/relatorio.ts';

const regrasPadrao = () => comCargas(semCargas(), [
  { id: 'c1', nome: 'Adubo', valor: 1 }, { id: 'c2', nome: 'Soja', valor: 1 },
  { id: 'velha', nome: 'Velha', valor: 1, arquivada: true }]);
const cam = (id: number, nome: string, ativo = true) => ({ id: String(id), nome, motoristaId: null, proprio: false, ativo, parada: null as Parada | null });
const lanc = (id: number, caminhaoId: number, data: string, pontos: number, extra: Partial<Lancamento> = {}): Lancamento => ({
  id: String(id), caminhaoId: String(caminhaoId), data, pontos, motoristaId: null, destino: '', obs: '', valores: {}, detalhe: [], manual: false, conferir: false, criadoEm: `${data}T10:00:00`, ...extra });

test('multiplica km x carga x peso', () => {
  const r = regrasPadrao();
  (r.fatores[1] as FatorLista).opcoes[0].valor = 1.5;
  assert.equal(calcular(r, { km: 300, carga: 'c1', peso: 28000 }).pontos, 12600);
});
test('peso em kg ou tonelada dá o mesmo lançamento', () => {
  assert.equal(daUnidade('t', 28.5), 28500);
  assert.equal(daUnidade('kg', 28500), 28500);
  const r = regrasPadrao();
  const peso = r.fatores[2] as FatorNumero;
  assert.equal(calcular(r, { km: 1, carga: 'c1', peso: 28500 }).detalhe[2].entrada, '28,5 t');
  peso.unidade = 'kg'; peso.peso = 0.001;
  assert.equal(calcular({ ...r, casas: 1 }, { km: 1, carga: 'c1', peso: 28500 }).pontos, 28.5);
});
test('soma e respeita casas decimais', () => {
  const r = { ...regrasPadrao(), combinar: 'somar' as const, casas: 1 as const };
  assert.equal(calcular(r, { km: 10.25, carga: 'c1', peso: 2000 }).pontos, 13.3);
});
test('faixas incluem o limite', () => {
  const r = regrasPadrao();
  const km = r.fatores[0] as FatorNumero;
  km.modo = 'faixas';
  km.faixas = [{ id: 'a', ate: 100, valor: 1 }, { id: 'b', ate: 300, valor: 2 }, { id: 'c', ate: null, valor: 3 }];
  const p = (n: number) => calcular(r, { km: n, carga: 'c1', peso: 1000 }).pontos;
  assert.deepEqual([p(100), p(101), p(300), p(301)], [1, 2, 2, 3]);
});
test('avisa o que falta e ignora fator desligado', () => {
  const r = regrasPadrao();
  assert.deepEqual(calcular(r, { km: 10 }).faltando, ['Tipo de carga', 'Peso']);
  r.fatores[1].ativo = false; r.fatores[2].ativo = false;
  assert.deepEqual(calcular(r, { km: 10 }), { pontos: 10, faltando: [], detalhe: [{ fator: 'Distância', entrada: '10 km', valor: 10 }] });
});
test('validação', () => {
  for (const m of MODELOS) assert.equal(validar(m.criar()), null);
  const r = regrasPadrao(); (r.fatores[0] as FatorNumero).peso = 0;
  assert.match(validar(r)!, /maior que zero/);
  assert.equal(validar({ ...r, combinar: 'somar' }), null);
  const s = regrasPadrao(); const km = s.fatores[0] as FatorNumero; km.modo = 'faixas';
  km.faixas = [{ id: 'a', ate: 300, valor: 1 }, { id: 'b', ate: 100, valor: 2 }, { id: 'c', ate: null, valor: 3 }];
  assert.match(validar(s)!, /menor para o maior/);
  const v = regrasPadrao(); v.fatores.forEach((f) => (f.ativo = false));
  assert.match(validar(v)!, /pelo menos um/);
});
test('períodos', () => {
  assert.equal(inicioPeriodo('mes', '2026-12-24'), '2026-12-01');
  assert.equal(inicioPeriodo('semana', '2026-12-24'), '2026-12-21');
  assert.equal(inicioPeriodo('semana', '2026-12-27'), '2026-12-21');
  assert.equal(inicioPeriodo('30dias', '2026-12-24'), '2026-11-25');
});
test('placar e as três ordens', () => {
  const cs = [cam(1, 'A'), cam(2, 'B'), cam(3, 'C'), cam(4, 'D', false)];
  const ls = [lanc(1, 1, '2026-12-20', 50), lanc(2, 2, '2026-12-21', 10), lanc(3, 2, '2026-12-22', 10), lanc(4, 3, '2026-11-01', 999)];
  const p = montarPlacar(cs, ls, [], '2026-12-01', '2026-12-24');
  const n = (c: 'pontos' | 'tempo' | 'viagens') => ordenar(p, c).map((x) => x.caminhao.nome).join('');
  assert.equal(n('pontos'), 'CBA');
  assert.equal(n('viagens'), 'CAB');
  assert.equal(n('tempo'), 'CAB');
});
test('ajuste feito à mão entra no placar só no período', () => {
  const aj = (data: string, pontos: number) => ({ id: data, caminhaoId: '1', data, pontos, motivo: '', criadoEm: '' });
  const p = montarPlacar([cam(1, 'A')], [lanc(1, 1, '2026-12-20', 50)], [aj('2026-12-21', -20), aj('2026-11-21', 999)], '2026-12-01', '2026-12-24');
  assert.deepEqual([p[0].pontos, p[0].ajuste, p[0].viagens], [30, -20, 1]);
});
test('escala se ajusta a caminhão novo, desativado e repetido', () => {
  const p = montarPlacar([cam(1, 'A'), cam(3, 'C')], [], [], '', '9');
  assert.deepEqual(conciliar([{ caminhaoId: '2' }, { caminhaoId: '1', para: true }], p, '2026-12-25'), { vao: [{ caminhaoId: '3' }], parados: [{ caminhaoId: '1', para: true }] });
  assert.equal(conciliar([{ caminhaoId: '1' }, { caminhaoId: '3' }, { caminhaoId: '1' }], p, '2026-12-25').vao.length, 3);
  assert.equal(horaDaPosicao(semCargas(), 3), '07:30');
});
test('férias tiram da escala no período, e o dono pode passar por cima', () => {
  const c = { ...cam(1, 'A'), parada: { de: '2026-12-25', ate: '2026-12-31', motivo: 'Férias' } as Parada };
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'].map((d) => estaParado(c, d)), [false, true, true, false]);
  assert.equal(estaParado({ ...c, parada: { ...c.parada, ate: null } }, '2030-01-01'), true);
  const p = montarPlacar([c], [], [], '', '9');
  assert.equal(conciliar([], p, '2026-12-26').parados.length, 1);
  assert.equal(conciliar([], p, '2027-01-01').vao.length, 1);
  assert.equal(conciliar([{ caminhaoId: '1', para: false }], p, '2026-12-26').vao.length, 1);
});
test('sugestão prioriza o próprio caminhão e usa os últimos números', () => {
  const r = regrasPadrao();
  const v = (carga: string, peso: number) => ({ km: 100, carga, peso });
  const ls = [
    lanc(1, 1, '2026-12-01', 0, { destino: 'Uberaba', valores: v('c1', 20) }),
    lanc(2, 1, '2026-12-02', 0, { destino: 'uberaba', valores: v('c1', 30) }),
    lanc(3, 2, '2026-12-03', 0, { destino: 'Franca', valores: v('c2', 25) }),
    lanc(4, 2, '2026-12-04', 0, { destino: 'Velha', valores: v('velha', 25) }),
  ];
  const s = sugestoes(r, ls, '1');
  assert.deepEqual(s.map((x) => x.rotulo), ['Adubo · uberaba', 'Soja · Franca']);
  assert.equal(s[0].valores.peso, 30);
});
test('na fila simples, km e peso são opcionais mas ficam na sugestão', () => {
  const r = comCargas(MODELOS[1].criar(), [{ id: 'c1', nome: 'Adubo', valor: 1 }]);
  assert.deepEqual(calcular(r, {}), { pontos: 0, detalhe: [], faltando: [] });
  const s = sugestoes(r, [lanc(1, 1, '2026-12-01', 0, { destino: 'Franca', valores: { km: 90 } })], '1');
  assert.deepEqual([s[0].rotulo, s[0].valores], ['Franca', { km: 90 }]);
});
test('números brasileiros', () => {
  assert.equal(lerNumero('28,5'), 28.5); assert.equal(lerNumero('1.200'), 1200);
  assert.equal(lerNumero('1.200,50'), 1200.5); assert.equal(lerNumero('28.5'), 28.5);
  assert.ok(Number.isNaN(lerNumero('abc'))); assert.ok(Number.isNaN(lerNumero('')));
  assert.equal(mostrar(12345.5), '12.345,5'); assert.equal(mostrar(8400), '8.400'); assert.equal(mostrar(100, 0), '100');
});
test('horários digitados', () => {
  assert.deepEqual(['630', '0630', '6:30', '6', '06h30', '2460', 'x', '25'].map(lerHora),
    ['06:30', '06:30', '06:30', '06:00', '06:30', null, null, null]);
});
test('relatório da escala: mesma ordem em texto e PDF, sem pontos a não ser que peça', () => {
  assert.equal(dataCompleta('2026-12-25'), 'Sexta, 25 de dezembro de 2026');
  const zero = { viagens: 0, ultima: null };
  const ordem = [cam(1, 'Volvo <b>'), cam(2, 'Scania'), cam(3, 'Baú')].map((c, n) => ({ ...zero, caminhao: { ...c, motoristaId: n ? null : 'm' }, pontos: 1234 + n })) as unknown as Parameters<typeof montarRelatorio>[0]['ordem'];
  const base = { data: '2026-12-25', ordem, regras: { ...regrasPadrao(), primeiraHora: '06:00', intervaloMin: 30 }, motoristas: [{ id: 'm', nome: 'José & Cia' }],
    vao: [{ caminhaoId: '2', recado: 'Uberaba' }, { caminhaoId: '1', hora: '09:15' }], parados: [{ caminhaoId: '3', para: true }] };
  const r = montarRelatorio({ ...base, comPontos: false });
  assert.equal(relatorioTexto(r), '*Escala de carregamento*\nSexta, 25 de dezembro de 2026\n\n1. 06:00 - Scania: Uberaba\n2. 09:15 - Volvo <b> (José & Cia)\n\nParados: Baú');
  const html = relatorioHtml(r);
  assert.ok(html.includes('Volvo &#60;b&#62;') && html.includes('José &#38; Cia') && !html.includes('pts') && !html.includes('Pontos'));
  assert.ok(html.indexOf('Scania') < html.indexOf('Volvo'));
  assert.match(relatorioHtml(montarRelatorio({ ...base, empresa: 'Pai Transportes', comPontos: true })), /Pai Transportes[\s\S]*1\.235 pts/);
});

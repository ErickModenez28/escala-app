import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcular, comCargas, daUnidade, MODELOS, semFaixasVazias, regrasPadrao as semCargas, validar, type FatorNumero, type FatorLista } from '../src/lib/regras.ts';
import { conciliar, darHorario, inicioPeriodo, marcarChegada, montarPlacar, moverNaFila, separarDia, soOQueFoiMexido, novaPresenca, ordenar, sugestoes, estaParado, type Lancamento, type Parada } from '../src/lib/escala.ts';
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
  for (const m of MODELOS) if (m.criar().periodo !== 'dia') assert.equal(validar(m.criar()), null);
  // O modelo por faixa vem em branco: não salva sem preencher, e linha sobrando não atrapalha.
  const pf = MODELOS.find((m) => m.criar().periodo === 'dia')!.criar();
  assert.match(validar(semFaixasVazias(pf))!, /"Distância".*valor/);
  for (const f of pf.fatores) if (f.tipo === 'numero') { Object.assign(f.faixas[0], { ate: 100, valor: 2 }); f.faixas[4].valor = 5; }
  assert.equal(validar(semFaixasVazias(pf)), null);
  assert.equal((semFaixasVazias(pf).fatores[0] as FatorNumero).faixas.length, 2);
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
  const r = comCargas(MODELOS.find((m) => m.nome === 'Fila simples')!.criar(), [{ id: 'c1', nome: 'Adubo', valor: 1 }]);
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
  const ordem = [cam(1, 'Volvo <b>'), cam(2, 'Scania'), cam(3, 'Baú'), cam(4, 'Truck')].map((c, n) => ({ ...zero, caminhao: { ...c, motoristaId: n ? null : 'm' }, pontos: 1234 + n })) as unknown as Parameters<typeof montarRelatorio>[0]['ordem'];
  const base = { data: '2026-12-25', ordem, viagensDoDia: [], motoristas: [{ id: 'm', nome: 'José & Cia' }],
    vao: [{ caminhaoId: '4' }, { caminhaoId: '1', hora: '09:15' }, { caminhaoId: '2', hora: '06:00', recado: 'Uberaba' }], parados: [{ caminhaoId: '3', para: true }] };
  const r = montarRelatorio({ ...base, comPontos: false });
  assert.equal(relatorioTexto(r), '*Escala de carregamento*\nSexta, 25 de dezembro de 2026\n\n*06:00* - 1 caminhão\n1. Scania: Uberaba\n\n*09:15* - 1 caminhão\n2. Volvo <b> (José & Cia)\n\nAinda sem horário: Truck\n\nParados: Baú');
  // Mensagem de uma turma só: sem falar de quem ficou de fora.
  assert.equal(relatorioTexto(montarRelatorio({ ...base, comPontos: false, soHora: '09:15' })), '*Escala de carregamento*\nSexta, 25 de dezembro de 2026\n\n*09:15* - 1 caminhão\n1. Volvo <b> (José & Cia)');
  const html = relatorioHtml(r);
  assert.ok(html.includes('Volvo &#60;b&#62;') && html.includes('José &#38; Cia') && !html.includes('pts') && !html.includes('Pontos'));
  assert.ok(html.indexOf('Scania') < html.indexOf('Volvo'));
  assert.match(relatorioHtml(montarRelatorio({ ...base, empresa: 'Pai Transportes', comPontos: true })), /Pai Transportes[\s\S]*1\.235 pts/);
});

// ---------- virada diária
const dia = (cs: ReturnType<typeof cam>[], ls: Lancamento[], hoje: string, aj: Parameters<typeof montarPlacar>[2] = []) =>
  Object.fromEntries(montarPlacar(cs, ls, aj, '0000-00-00', hoje, true).map((p) => [p.caminhao.nome, p.pontos]));
test('virada: 90 e 30 amanhecem 60 e 0', () => {
  const cs = [cam(1, 'A'), cam(2, 'B'), cam(3, 'C')];
  const ls = [lanc(1, 1, '2026-12-20', 90), lanc(2, 2, '2026-12-20', 30), lanc(3, 3, '2026-12-20', 50)];
  assert.deepEqual(dia(cs, ls, '2026-12-20'), { A: 90, B: 30, C: 50 });
  assert.deepEqual(dia(cs, ls, '2026-12-21'), { A: 60, B: 0, C: 20 });
  // Sem viagem nova, nada muda; com viagem, conta de novo na outra virada.
  assert.deepEqual(dia(cs, ls, '2026-12-25'), { A: 60, B: 0, C: 20 });
  const mais = [...ls, lanc(4, 2, '2026-12-21', 70), lanc(5, 3, '2026-12-21', 10)];
  assert.deepEqual(dia(cs, mais, '2026-12-21'), { A: 60, B: 70, C: 30 });
  assert.deepEqual(dia(cs, mais, '2026-12-22'), { A: 30, B: 40, C: 0 });
  assert.deepEqual(montarPlacar(cs, mais, [], '0000-00-00', '2026-12-22', true)[0].virada, { antes: 60, depois: 30 });
});
test('virada: quem ainda não carregou é o menor, e viagem esquecida entra no dia certo', () => {
  const cs = [cam(1, 'A'), cam(2, 'B')];
  assert.deepEqual(dia(cs, [lanc(1, 1, '2026-12-20', 90)], '2026-12-22'), { A: 90, B: 0 });
  assert.deepEqual(dia(cs, [lanc(1, 1, '2026-12-20', 90), lanc(2, 2, '2026-12-19', 40)], '2026-12-22'), { A: 50, B: 0 });
});
test('virada: férias não seguram a conta, e a memória delas fica depois da volta', () => {
  const ls = [lanc(1, 1, '2026-12-10', 20), lanc(2, 2, '2026-12-10', 20), lanc(3, 1, '2026-12-12', 100), lanc(4, 3, '2026-12-12', 130)];
  const ferias = { ...cam(2, 'B'), parada: { de: '2026-12-11', ate: null, motivo: 'Férias' } as Parada };
  const cs = [cam(1, 'A'), ferias, { ...cam(3, 'C') }];
  assert.deepEqual(dia(cs, ls, '2026-12-15'), { A: 0, B: 0, C: 10 });
  // Voltou no dia 15: o dono desliga a parada e ninguém muda de pontos.
  const volta = { ...ferias, parada: null, presenca: novaPresenca(ferias, { ativo: true, parada: null }, '2026-12-15') };
  assert.deepEqual(volta.presenca, { desde: null, fora: [{ de: '2026-12-11', ate: '2026-12-14' }] });
  assert.deepEqual(dia([cs[0], volta, cs[2]], ls, '2026-12-15'), { A: 0, B: 0, C: 10 });
  assert.deepEqual(dia([cs[0], volta, cs[2]], [...ls, lanc(9, 1, '2026-12-15', 5)], '2026-12-16'), { A: 5, B: 0, C: 10 });
});
test('virada: caminhão novo entra junto do menor, e o que saiu não mexe nos outros', () => {
  const ls = [lanc(1, 1, '2026-12-01', 300), lanc(2, 2, '2026-12-01', 200)];
  const novo = { ...cam(3, 'N'), presenca: novaPresenca(null, { ativo: true, parada: null }, '2026-12-10') };
  assert.deepEqual(dia([cam(1, 'A'), cam(2, 'B'), novo], ls, '2026-12-10'), { A: 100, B: 0, N: 0 });
  assert.deepEqual(dia([cam(1, 'A'), cam(2, 'B'), novo], [...ls, lanc(3, 2, '2026-12-10', 50)], '2026-12-11'), { A: 100, B: 50, N: 0 });
  const b = cam(2, 'B');
  const saiu = { ...b, ativo: false, presenca: novaPresenca(b, { ativo: false, parada: null }, '2026-12-10') };
  assert.deepEqual(dia([cam(1, 'A'), saiu], ls, '2026-12-10'), { A: 100 });
  // Saiu e voltou no mesmo dia: como se nada fosse.
  assert.deepEqual(novaPresenca(saiu, { ativo: true, parada: null }, '2026-12-10')!.fora, []);
});
test('virada: o dono muda os pontos e vale na hora', () => {
  const cs = [cam(1, 'A'), cam(2, 'B')];
  const ls = [lanc(1, 1, '2026-12-20', 90), lanc(2, 2, '2026-12-20', 30)];
  const aj = [{ id: 'x', caminhaoId: '2', data: '2026-12-21', pontos: 45, motivo: '', criadoEm: '' }];
  assert.deepEqual(dia(cs, ls, '2026-12-21', aj), { A: 60, B: 45 });
  assert.deepEqual(dia(cs, ls, '2026-12-22', aj), { A: 15, B: 0 });
});

// ---------- turmas
const vinte = Array.from({ length: 20 }, (_, n) => cam(n + 1, `C${n + 1}`));
const nomes = (l: { i: { caminhaoId: string } }[]) => l.map((x) => Number(x.i.caminhaoId));
test('turmas: os 10 primeiros, os próximos 5 e os últimos 5, saindo da fila', () => {
  // Pontos de trás para a frente: C20 tem menos.
  const ordem = ordenar(montarPlacar(vinte, vinte.map((c, n) => lanc(n + 1, n + 1, '2026-12-23', 100 - n)), [], '', '2026-12-24'), 'pontos');
  let { vao } = conciliar([], ordem, '2026-12-25');
  const ver = () => separarDia(vao, ordem, []);
  for (const [quantos, hora] of [[10, '06:00'], [5, '09:30'], [5, '08:00']] as const) vao = darHorario(vao, ver().fila.slice(0, quantos), hora);
  const d = ver();
  assert.deepEqual(d.turmas.map((t) => [t.hora, nomes(t.itens)]), [['06:00', [20, 19, 18, 17, 16, 15, 14, 13, 12, 11]], ['08:00', [5, 4, 3, 2, 1]], ['09:30', [10, 9, 8, 7, 6]]]);
  assert.equal(d.fila.length, 0);
  // Desfez a turma: voltam no lugar que os pontos mandam.
  vao = darHorario(vao, d.turmas[1].itens);
  assert.deepEqual(nomes(ver().fila), [5, 4, 3, 2, 1]);
  // Mesmo horário entra na mesma turma.
  vao = darHorario(vao, ver().fila.slice(0, 1), '09:30');
  assert.equal(ver().turmas[1].itens.length, 6);
});
test('fila acompanha os pontos até alguém mudar a ordem à mão', () => {
  const cs = vinte.slice(0, 4);
  const ordem = (a: number, b: number) => ordenar(montarPlacar(cs, [lanc(1, 1, '2026-12-23', a), lanc(2, 2, '2026-12-23', b), lanc(3, 3, '2026-12-23', 50), lanc(4, 4, '2026-12-23', 60)], [], '', '2026-12-24'), 'pontos');
  const o1 = ordem(10, 20), o2 = ordem(30, 20);
  const { vao } = conciliar([], o1, '2026-12-25');
  const chamado = soOQueFoiMexido(darHorario(vao, separarDia(vao, o1, []).fila.slice(3), '06:00'));
  assert.equal(chamado.length, 1);
  assert.deepEqual(nomes(separarDia(conciliar(chamado, o2, '2026-12-25').vao, o2, []).fila), [2, 1, 3]);
  const movido = soOQueFoiMexido(moverNaFila(vao, separarDia(vao, o1, []).fila, 3, 0));
  assert.deepEqual(nomes(separarDia(conciliar(movido, o2, '2026-12-25').vao, o2, []).fila), [4, 1, 2, 3]);
});
test('quem carregou sai da lista, e a segunda carga do dia continua', () => {
  const cs = vinte.slice(0, 3);
  const ordem = ordenar(montarPlacar(cs, [], [], '', '9'), 'pontos');
  const vao = [{ caminhaoId: '1', hora: '06:00' }, { caminhaoId: '2', hora: '06:00' }, { caminhaoId: '3' }, { caminhaoId: '1' }];
  assert.deepEqual(nomes(separarDia(vao, ordem, []).fila), [3, 1]);
  const d = separarDia(vao, ordem, [{ caminhaoId: '1' }]);
  assert.deepEqual([nomes(d.turmas[0].itens), nomes(d.fila), nomes(d.carregaram), nomes(d.comHora)], [[2], [3, 1], [1], [1, 2]]);
  // Carregou sem ter sido chamado: também sai.
  assert.deepEqual(nomes(separarDia(vao, ordem, [{ caminhaoId: '3' }]).fila), [1]);
});
test('da segunda viagem em diante vale a ordem de chegada, não os pontos', () => {
  const cs = vinte.slice(0, 4);
  // Pontos: C1 menos, C3 mais. C3 volta antes e carrega antes.
  const ordem = ordenar(montarPlacar(cs, [lanc(1, 1, '2026-12-23', 10), lanc(2, 2, '2026-12-23', 20), lanc(3, 3, '2026-12-23', 30), lanc(4, 4, '2026-12-23', 40)], [], '', '2026-12-24'), 'pontos');
  const viagens = (...ids: number[]) => ids.map((id) => ({ caminhaoId: String(id) }));
  let { vao } = conciliar([], ordem, '2026-12-24');
  let feitas = viagens(1, 3);
  const ver = () => separarDia(vao, ordem, feitas);
  const chega = (id: string, h: string) => { vao = conciliar(soOQueFoiMexido(marcarChegada(vao, ver(), id, feitas, h)), ordem, '2026-12-24').vao; };
  chega('3', '10:20');
  chega('1', '10:45');
  assert.deepEqual([nomes(ver().chegada), nomes(ver().fila)], [[3, 1], [2, 4]]);
  // Corrigiu a hora da chegada, mudou a ordem.
  assert.deepEqual(nomes(separarDia(vao.map((i) => (i.caminhaoId === '1' && i.chegou ? { ...i, chegou: '09:00' } : i)), ordem, feitas).chegada), [1, 3]);
  // Lançou a segunda viagem: sai. Voltou de novo: é a terceira.
  feitas = viagens(1, 3, 3);
  assert.deepEqual(nomes(ver().chegada), [1]);
  chega('3', '15:00');
  assert.deepEqual([nomes(ver().chegada), ver().chegada[1].i.vez], [[1, 3], 3]);
  // Duas viagens lançadas sem ninguém marcar chegada: a próxima chegada entra na fila mesmo assim.
  feitas = [...feitas, ...viagens(2, 2)];
  chega('2', '16:00');
  assert.deepEqual(nomes(ver().chegada), [1, 3, 2]);
  // Chegou de novo antes de alguém lançar a primeira viagem.
  vao = darHorario(vao, ver().fila, '17:00');
  chega('4', '18:00');
  assert.deepEqual([nomes(ver().chegada), nomes(ver().turmas[0].itens)], [[1, 3, 2, 4], [4]]);
  feitas = [...feitas, ...viagens(4)];
  assert.deepEqual([nomes(ver().chegada), ver().turmas.length], [[1, 3, 2, 4], 0]);
  // Com horário, sai da ordem de chegada e entra na turma.
  vao = darHorario(vao, ver().chegada.slice(0, 1), '19:00');
  assert.deepEqual([nomes(ver().chegada), nomes(ver().turmas[0].itens)], [[3, 2, 4], [1]]);
});

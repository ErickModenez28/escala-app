import { hoje, somarDias } from '../../src/lib/datas.ts';
import { calcular, comCargas, regrasPadrao, type Opcao, type Regras, type Valores } from '../../src/lib/regras.ts';
import type { Consulta } from './banco.ts';
import { gravarLinhas, type Linha } from './tabelas.ts';

const DIAS_VISIVEIS = 120;

/** O motorista precisa saber o que preencher, não quanto cada coisa vale. */
const semValores = (r: Regras): Regras => ({
  ...regrasPadrao(),
  fatores: r.fatores.map((f) => f.tipo === 'numero'
    ? { ...f, modo: 'proporcional', peso: 0, faixas: [] }
    : { ...f, opcoes: f.opcoes.map((o) => ({ ...o, valor: 0 })) }),
});

/**
 * O celular do motorista não decide nada: só manda viagens dele, ainda não conferidas, de caminhão dele.
 * Quem faz a conta dos pontos é daqui. A resposta traz tudo que ele pode ver, e o celular troca o que tinha por isso.
 */
export async function sincronizarMotorista(q: Consulta, eu: { empresa: string; motorista: string }, desde: number, enviadas: Linha[], teto: number) {
  const [e] = await q<{ seq: string | number }>('UPDATE empresas SET seq = seq + $2 WHERE id = $1 RETURNING seq', [eu.empresa, enviadas.length]);
  const ate = Number(e.seq);
  if (!enviadas.length && desde === ate) return { ate, mais: false, tudo: false, recusadas: [], mudancas: {} };

  const cargas = await q<Opcao & { ativo: number; atualizado_em: string }>('SELECT id, nome, valor, ativo, atualizado_em FROM cargas WHERE empresa_id = $1 AND excluido = 0', [eu.empresa]);
  const [conf] = await q<{ valor: string }>(`SELECT valor FROM config WHERE empresa_id = $1 AND id = 'regras' AND excluido = 0`, [eu.empresa]);
  const regras: Regras = conf ? JSON.parse(conf.valor) : regrasPadrao();

  const recusadas: { id: string; motivo: string }[] = [];
  if (enviadas.length) {
    const meus = new Set((await q<{ id: string }>('SELECT id FROM caminhoes WHERE empresa_id = $1 AND motorista_id = $2 AND excluido = 0', [eu.empresa, eu.motorista])).map((c) => c.id));
    const antes = new Map((await q<{ id: string; motorista_id: string | null; caminhao_id: string; conferir: number; excluido: number; criado_em: string }>(
      'SELECT id, motorista_id, caminhao_id, conferir, excluido, criado_em FROM lancamentos WHERE empresa_id = $1 AND id = ANY($2)', [eu.empresa, enviadas.map((l) => l.id)])).map((l) => [l.id, l]));
    const completas = comCargas(regras, cargas);
    const aceitas: Linha[] = [];
    for (const l of enviadas) {
      const a = antes.get(l.id);
      // Criada e apagada antes de subir: não há o que guardar.
      if (l.excluido && (!a || a.excluido)) continue;
      if (a?.excluido) { recusadas.push({ id: l.id, motivo: 'apagada' }); continue; }
      if (a && (a.motorista_id !== eu.motorista || !a.conferir)) { recusadas.push({ id: l.id, motivo: 'conferida' }); continue; }
      if (!meus.has(l.caminhao_id as string) && a?.caminhao_id !== l.caminhao_id) { recusadas.push({ id: l.id, motivo: 'caminhao' }); continue; }
      const c = calcular(completas, JSON.parse(l.valores as string) as Valores);
      const pontos = c.faltando.length || !Number.isFinite(c.pontos) ? 0 : c.pontos;
      aceitas.push({ ...l, motorista_id: eu.motorista, conferir: 1, manual: 0, pontos, detalhe: JSON.stringify(c.detalhe), criado_em: a?.criado_em ?? l.criado_em });
    }
    await gravarLinhas(q, 'lancamentos', eu.empresa, aceitas, ate - enviadas.length, teto);
  }

  const lancamentos = await q<Record<string, unknown>>(
    `SELECT id, atualizado_em, 0 AS excluido, caminhao_id, motorista_id, data, destino, CASE WHEN conferir = 1 THEN obs ELSE '' END AS obs,
            valores, '[]' AS detalhe, 0 AS pontos, 0 AS manual, criado_em, conferir
       FROM lancamentos WHERE empresa_id = $1 AND motorista_id = $2 AND excluido = 0 AND data >= $3 ORDER BY data DESC, criado_em DESC LIMIT 500`,
    [eu.empresa, eu.motorista, somarDias(hoje(), -DIAS_VISIVEIS)]);
  // Os dele e os que ele já dirigiu, para o histórico ter nome. O "dono" de agora só aparece se for ele.
  const caminhoes = await q<Record<string, unknown>>(
    `SELECT id, atualizado_em, 0 AS excluido, nome, CASE WHEN motorista_id = $2 THEN motorista_id END AS motorista_id, proprio, ativo,
            NULL AS parado_de, NULL AS parado_ate, '' AS parado_motivo, NULL AS presenca
       FROM caminhoes WHERE empresa_id = $1 AND excluido = 0 AND (motorista_id = $2 OR id = ANY($3))`,
    [eu.empresa, eu.motorista, [...new Set(lancamentos.map((l) => l.caminhao_id))]]);
  const motoristas = await q<Record<string, unknown>>('SELECT id, atualizado_em, 0 AS excluido, nome, telefone, ativo FROM motoristas WHERE empresa_id = $1 AND id = $2', [eu.empresa, eu.motorista]);
  const numero = (l: Record<string, unknown>) => ({ ...l, atualizado_em: Number(l.atualizado_em) });
  return {
    ate, mais: false, tudo: true, recusadas,
    mudancas: {
      motoristas: motoristas.map(numero), caminhoes: caminhoes.map(numero), lancamentos: lancamentos.map(numero),
      cargas: cargas.map((c) => ({ id: c.id, atualizado_em: Number(c.atualizado_em), excluido: 0, nome: c.nome, valor: 0, ativo: c.ativo })),
      config: [{ id: 'regras', atualizado_em: 1, excluido: 0, valor: JSON.stringify(semValores(regras)) }],
    },
  };
}

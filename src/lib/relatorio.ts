import { dataCompleta } from './datas.ts';
import { separarDia, type ItemEscala, type Placar } from './escala.ts';
import { mostrar } from './numeros.ts';

export type Relatorio = {
  empresa: string; data: string; parados: string[]; semHora: string[]; chegada: string[];
  turmas: { hora: string; linhas: { pos: number; caminhao: string; motorista: string; recado: string; pontos: string }[] }[];
};

export const caminhoes = (n: number) => (n === 1 ? '1 caminhão' : `${n} caminhões`);

/** A escala do jeito que vai para fora: imagem, PDF e texto saem todos daqui. Com "soHora", vai só aquela turma. */
export function montarRelatorio(d: {
  empresa?: string; data: string; vao: ItemEscala[]; parados: ItemEscala[]; ordem: Placar[];
  motoristas: { id: string; nome: string }[]; viagensDoDia: { caminhaoId: string }[]; comPontos: boolean; soHora?: string;
}): Relatorio {
  const { comHora, fila, chegada } = separarDia(d.vao, d.ordem, d.viagensDoDia);
  const placar = (id: string) => d.ordem.find((p) => p.caminhao.id === id);
  const turmas: Relatorio['turmas'] = [];
  comHora.filter(({ i }) => !d.soHora || i.hora === d.soHora).forEach(({ i }, n) => {
    const p = placar(i.caminhaoId);
    if (turmas.at(-1)?.hora !== i.hora) turmas.push({ hora: i.hora!, linhas: [] });
    turmas.at(-1)!.linhas.push({
      pos: n + 1, caminhao: p?.caminhao.nome ?? '', motorista: d.motoristas.find((m) => m.id === p?.caminhao.motoristaId)?.nome ?? '',
      recado: [i.local, i.recado].filter(Boolean).join(' · '), pontos: d.comPontos && p ? `${mostrar(p.pontos)} pts` : '',
    });
  });
  return {
    empresa: d.empresa?.trim() || 'Escala de carregamento',
    data: dataCompleta(d.data),
    turmas,
    parados: d.soHora ? [] : d.parados.map((i) => placar(i.caminhaoId)?.caminhao.nome ?? ''),
    semHora: d.soHora ? [] : fila.map(({ i }) => placar(i.caminhaoId)?.caminhao.nome ?? ''),
    chegada: d.soHora ? [] : chegada.map(({ i }) => placar(i.caminhaoId)?.caminhao.nome ?? ''),
  };
}

export function relatorioTexto(r: Relatorio): string {
  const linhas = r.turmas.flatMap((t) => ['', `*${t.hora}* - ${caminhoes(t.linhas.length)}`,
    ...t.linhas.map((l) => `${l.pos}. ${l.caminhao}${l.motorista ? ` (${l.motorista})` : ''}${l.pontos ? ` - ${l.pontos}` : ''}${l.recado ? `: ${l.recado}` : ''}`)]);
  if (r.chegada.length) linhas.push('', '*Por ordem de chegada*', ...r.chegada.map((c, n) => `${n + 1}. ${c}`));
  if (r.semHora.length) linhas.push('', `Ainda sem horário: ${r.semHora.join(', ')}`);
  if (r.parados.length) linhas.push('', `Parados: ${r.parados.join(', ')}`);
  return [`*${r.empresa}*`, r.data, ...linhas].join('\n');
}

const seguro = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function relatorioHtml(r: Relatorio): string {
  const comPontos = r.turmas.some((t) => t.linhas.some((l) => l.pontos));
  const linhas = r.turmas.map((t) => `<tbody><tr class="turma"><td colspan="4"><b>${seguro(t.hora)}</b> ${caminhoes(t.linhas.length)}</td></tr>${t.linhas.map((l) => `<tr><td class="pos">${l.pos}</td><td><b>${seguro(l.caminhao)}</b>${l.recado ? ` <span class="recado">${seguro(l.recado)}</span>` : ''}</td>
    <td>${seguro(l.motorista)}</td>${comPontos ? `<td class="num">${seguro(l.pontos)}</td>` : ''}</tr>`).join('')}</tbody>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${seguro(`${r.empresa} - ${r.data}`)}</title><style>
    @page { size: A4; margin: 12mm }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact }
    body { margin: 0; font-family: Roboto, Arial, sans-serif; color: #16211B; font-size: 14px }
    header { background: #0F5C3A; color: #fff; padding: 16px 18px; border-radius: 8px }
    h1 { margin: 0; font-size: 24px } header p { margin: 4px 0 0; font-size: 16px }
    table { width: 100%; border-collapse: collapse; margin-top: 14px }
    thead { display: table-header-group } tr { break-inside: avoid }
    th { text-align: left; font-size: 12px; color: #56635B; padding: 6px 8px; border-bottom: 2px solid #0F5C3A }
    td { padding: 5px 8px; border-bottom: 1px solid #D5DBD6; vertical-align: middle; overflow-wrap: anywhere }
    .pos { width: 40px; font-weight: 800; color: #0F5C3A; font-size: 17px }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums }
    .turma td { padding-top: 10px; background: #E3F0E8; break-after: avoid } .turma b { font-size: 20px; margin-right: 6px }
    .recado { color: #0F5C3A; margin-left: 6px } .parados { margin-top: 16px }
  </style></head><body><header><h1>${seguro(r.empresa)}</h1><p>${seguro(r.data)}</p></header>
  <table><thead><tr><th></th><th>Caminhão</th><th>Motorista</th>${comPontos ? '<th class="num">Pontos</th>' : ''}</tr></thead>${linhas}</table>
  ${r.chegada.length ? `<p class="parados"><b>Por ordem de chegada:</b> ${r.chegada.map((c, n) => `${n + 1}. ${seguro(c)}`).join(', ')}</p>` : ''}
  ${r.semHora.length ? `<p class="parados"><b>Ainda sem horário:</b> ${r.semHora.map(seguro).join(', ')}</p>` : ''}
  ${r.parados.length ? `<p class="parados"><b>Parados neste dia:</b> ${r.parados.map(seguro).join(', ')}</p>` : ''}</body></html>`;
}

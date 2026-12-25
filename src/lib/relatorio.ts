import { dataCompleta } from './datas.ts';
import { horaDaPosicao, type ItemEscala, type Placar } from './escala.ts';
import { mostrar } from './numeros.ts';
import type { Regras } from './regras.ts';

export type Relatorio = {
  empresa: string; data: string; parados: string[];
  linhas: { pos: number; caminhao: string; motorista: string; hora: string; recado: string; pontos: string }[];
};

/** A escala do jeito que vai para fora: imagem, PDF e texto saem todos daqui. */
export function montarRelatorio(d: {
  empresa?: string; data: string; vao: ItemEscala[]; parados: ItemEscala[]; ordem: Placar[];
  motoristas: { id: string; nome: string }[]; regras: Regras; comPontos: boolean;
}): Relatorio {
  const placar = (id: string) => d.ordem.find((p) => p.caminhao.id === id);
  return {
    empresa: d.empresa?.trim() || 'Escala de carregamento',
    data: dataCompleta(d.data),
    parados: d.parados.map((i) => placar(i.caminhaoId)?.caminhao.nome ?? ''),
    linhas: d.vao.map((i, n) => {
      const p = placar(i.caminhaoId);
      return {
        pos: n + 1, caminhao: p?.caminhao.nome ?? '', motorista: d.motoristas.find((m) => m.id === p?.caminhao.motoristaId)?.nome ?? '',
        hora: i.hora ?? horaDaPosicao(d.regras, n), recado: i.recado ?? '', pontos: d.comPontos && p ? `${mostrar(p.pontos)} pts` : '',
      };
    }),
  };
}

export function relatorioTexto(r: Relatorio): string {
  const linhas = r.linhas.map((l) => `${l.pos}. ${l.hora} - ${l.caminhao}${l.motorista ? ` (${l.motorista})` : ''}${l.pontos ? ` - ${l.pontos}` : ''}${l.recado ? `: ${l.recado}` : ''}`);
  if (r.parados.length) linhas.push('', `Parados: ${r.parados.join(', ')}`);
  return [`*${r.empresa}*`, r.data, '', ...linhas].join('\n');
}

const seguro = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function relatorioHtml(r: Relatorio): string {
  const comPontos = r.linhas.some((l) => l.pontos);
  const linhas = r.linhas.map((l) => `<tr><td class="pos">${l.pos}</td><td><b>${seguro(l.caminhao)}</b>${l.recado ? `<div class="recado">${seguro(l.recado)}</div>` : ''}</td>
    <td>${seguro(l.motorista)}</td>${comPontos ? `<td class="num">${seguro(l.pontos)}</td>` : ''}<td class="num hora">${seguro(l.hora)}</td></tr>`).join('');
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
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums } .hora { font-weight: 700; font-size: 17px }
    .recado { color: #0F5C3A; margin-top: 2px } .parados { margin-top: 16px }
  </style></head><body><header><h1>${seguro(r.empresa)}</h1><p>${seguro(r.data)}</p></header>
  <table><thead><tr><th></th><th>Caminhão</th><th>Motorista</th>${comPontos ? '<th class="num">Pontos</th>' : ''}<th class="num">Horário</th></tr></thead><tbody>${linhas}</tbody></table>
  ${r.parados.length ? `<p class="parados"><b>Parados neste dia:</b> ${r.parados.map(seguro).join(', ')}</p>` : ''}</body></html>`;
}

import { dataFalada } from '../../src/lib/datas.ts';
import { conciliar, inicioPeriodo, montarPlacar, nomePeriodo, ordenar, separarDia, type Ajuste, type ItemEscala, type Lancamento } from '../../src/lib/escala.ts';
import { mostrar } from '../../src/lib/numeros.ts';
import { regrasPadrao, type Regras } from '../../src/lib/regras.ts';
import type { Consulta } from './banco.ts';

const h = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const viagens = (n: number) => (n === 1 ? '1 viagem' : `${n} viagens`);

export async function montarPagina(q: Consulta, empresa: { id: string; nome: string }, fuso: string): Promise<string> {
  const agora = new Date();
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
  const [conf] = await q<{ valor: string }>(`SELECT valor FROM config WHERE empresa_id = $1 AND id = 'regras' AND excluido = 0`, [empresa.id]);
  const regras: Regras = conf ? JSON.parse(conf.valor) : regrasPadrao();
  const inicio = inicioPeriodo(regras.periodo, hoje);
  const caminhoes = (await q<{ id: string; nome: string; ativo: number; presenca: string | null; parado_de: string | null; parado_ate: string | null; parado_motivo: string }>('SELECT id, nome, ativo, presenca, parado_de, parado_ate, parado_motivo FROM caminhoes WHERE empresa_id = $1 AND excluido = 0', [empresa.id]))
    .map((c) => ({ id: c.id, nome: c.nome, motoristaId: null, proprio: false, ativo: c.ativo === 1, presenca: c.presenca ? JSON.parse(c.presenca) : null, parada: c.parado_de ? { de: c.parado_de, ate: c.parado_ate, motivo: c.parado_motivo } : null }));
  const lancamentos = (await q<{ caminhao_id: string; data: string; pontos: number; criado_em: string }>(
    'SELECT caminhao_id, data, pontos, criado_em FROM lancamentos WHERE empresa_id = $1 AND excluido = 0 AND data >= $2 AND data <= $3', [empresa.id, inicio, hoje]))
    .map((l) => ({ caminhaoId: l.caminhao_id, data: l.data, pontos: Number(l.pontos), criadoEm: l.criado_em }) as Lancamento);
  const ajustes = (await q<{ caminhao_id: string; data: string; pontos: number }>(
    'SELECT caminhao_id, data, pontos FROM ajustes WHERE empresa_id = $1 AND excluido = 0 AND data >= $2 AND data <= $3', [empresa.id, inicio, hoje]))
    .map((a) => ({ caminhaoId: a.caminhao_id, data: a.data, pontos: Number(a.pontos) }) as Ajuste);
  const placar = montarPlacar(caminhoes, lancamentos, ajustes, inicio, hoje, regras.periodo === 'dia');
  const escalas = await q<{ id: string; itens: string }>('SELECT id, itens FROM escalas WHERE empresa_id = $1 AND excluido = 0 AND id >= $2 ORDER BY id LIMIT 3', [empresa.id, hoje]);

  const ordem = ordenar(placar, regras.criterio);
  const nome = new Map(caminhoes.map((c) => [c.id, c.nome]));
  const secoes = escalas.map((e) => {
    const dia = conciliar(JSON.parse(e.itens) as ItemEscala[], ordem, e.id);
    const { comHora, fila, chegada } = separarDia(dia.vao, ordem, lancamentos.filter((l) => l.data === e.id));
    const espera = fila.map(({ i }) => nome.get(i.caminhaoId)!);
    const parados = dia.parados.map((i) => nome.get(i.caminhaoId)!);
    return `<h2>Escala: ${h(dataFalada(e.id, hoje))}</h2><ol>${comHora.map(({ i }) =>
      `<li><b>${h(nome.get(i.caminhaoId)!)}</b><span>${h(i.hora!)}</span>${i.local || i.recado ? `<small>${h([i.local, i.recado].filter(Boolean).join(' · '))}</small>` : ''}</li>`).join('')}</ol>${chegada.length ? `<p>Por ordem de chegada: ${h(chegada.map(({ i }, n) => `${n + 1}. ${nome.get(i.caminhaoId)!}`).join(', '))}</p>` : ''}${espera.length ? `<p>Ainda sem horário: ${h(espera.join(', '))}</p>` : ''}${
      parados.length ? `<p>Parados: ${h(parados.join(', '))}</p>` : ''}`;
  });

  const porPontos = regras.fatores.some((f) => f.ativo);
  const nota = (p: (typeof placar)[number]) => (porPontos ? p.pontos : p.viagens);
  const lista = [...placar].sort((a, b) => nota(b) - nota(a) || a.caminhao.nome.localeCompare(b.caminhao.nome));
  const maior = Math.max(...lista.map(nota), 1);
  const media = lista.length ? lista.reduce((t, p) => t + nota(p), 0) / lista.length : 0;
  const linhas = lista.map((p) => `<li><b>${h(p.caminhao.nome)}</b><span>${mostrar(nota(p))}</span>
    <i style="--v:${(Math.max(0, nota(p) / maior) * 100).toFixed(1)}%;--m:${(Math.max(0, media / maior) * 100).toFixed(1)}%"></i>${porPontos ? `<small>${viagens(p.viagens)}</small>` : ''}</li>`);
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' }).format(agora);

  return pagina(empresa.nome, `<header><h1>${h(empresa.nome)}</h1><p>Consulta feita hoje às ${hora}</p></header><main>${secoes.join('') || '<p>Nenhuma escala definida para os próximos dias.</p>'}
    <h2>Placar ${nomePeriodo(regras.periodo, porPontos)}</h2><p>Média da frota: ${mostrar(media, porPontos ? 0 : 1)} ${porPontos ? 'pontos' : 'viagens'}. O risco na barra marca a média.</p>
    <ul>${linhas.join('')}</ul></main>`);
}

export const paginaNaoEncontrada = () =>
  pagina('Escala', '<main><h2>Este link não vale mais</h2><p>Peça um novo para quem cuida da escala.</p></main>');

const pagina = (titulo: string, miolo: string) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(titulo)}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f2f4f1;color:#16211b;font:17px/1.45 system-ui,sans-serif}
header{background:#0f5c3a;color:#fff;padding:18px 16px}header>*,main{max-width:640px;margin:0 auto}h1{font-size:24px;overflow-wrap:anywhere}header p{color:#d7e8de;font-size:15px}
main{padding:8px 16px 40px}h2{font-size:20px;margin:22px 0 8px}p{margin:0 0 10px;color:#56635b}
ol,ul{list-style:none;margin:0;padding:0;display:grid;gap:8px;counter-reset:n}
li{background:#fff;border:1px solid #d5dbd6;border-radius:12px;padding:12px 14px;display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:center}
ol li{grid-template-columns:28px 1fr auto;counter-increment:n}ol small{grid-column:2/-1}ol li:before{content:counter(n);font-weight:800;color:#0f5c3a;font-size:20px}
b{overflow-wrap:anywhere}span{font-weight:700;font-variant-numeric:tabular-nums}small{color:#56635b;font-size:15px}
i{grid-column:1/-1;height:12px;border-radius:4px;background:linear-gradient(#0f5c3a,#0f5c3a) 0/var(--v) 100% no-repeat #e0efe6;position:relative}
i:after{content:"";position:absolute;left:var(--m);top:-3px;width:3px;height:18px;margin-left:-1.5px;background:#16211b}
</style></head><body>${miolo}</body></html>`;

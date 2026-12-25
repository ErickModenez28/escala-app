import { useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { RecalcularOuNao } from '@/componentes/recalcular';
import { Botao, BotaoIcone, Campo, CampoNumero, Cartao, Chip, Chips, cor, Janela, Marcar, Nota, Opcoes, s, Tela, Titulo } from '@/componentes/ui';
import { gravarRegras, lerRegras, listarLancamentos } from '@/lib/banco';
import { mostrar, novoId } from '@/lib/numeros';
import {
  calcular, daUnidade, ehFixo, faixasEmBranco, MODELOS, semFaixasVazias, validar,
  type Criterio, type Fator, type FatorLista, type FatorNumero, type Periodo, type Regras as TipoRegras, type Valores,
} from '@/lib/regras';
import { useDados } from '@/lib/usar-dados';

const carregar = async (db: SQLiteDatabase) => ({ regras: await lerRegras(db), temViagem: (await listarLancamentos(db)).length > 0 });

export default function Regras() {
  const { db, dados } = useDados(carregar);
  if (!dados) return <Tela>{null}</Tela>;
  // A chave refaz o formulário quando as cargas mudam em outra tela.
  return <Editor key={JSON.stringify(dados.regras)} db={db} inicial={dados.regras} temViagem={dados.temViagem} />;
}

function Editor({ db, inicial, temViagem }: { db: SQLiteDatabase; inicial: TipoRegras; temViagem: boolean }) {
  const router = useRouter();
  const [r, setR] = useState(inicial);
  const [perguntar, setPerguntar] = useState(false);
  const [novoItem, setNovoItem] = useState(false);
  const mudar = (p: Partial<TipoRegras>) => setR({ ...r, ...p });
  const mudarFator = (id: string, f: Fator) => mudar({ fatores: r.fatores.map((x) => (x.id === id ? f : x)) });
  const mudou = JSON.stringify(r) !== JSON.stringify(inicial);
  const limpas = semFaixasVazias(r);
  const erro = validar(limpas);
  const porFaixa = (x: TipoRegras) => x.fatores.some((f) => f.id === 'km' && f.tipo === 'numero' && f.modo === 'faixas');
  const ehModelo = (m: TipoRegras) => r.criterio === m.criterio && (m.criterio !== 'pontos' || porFaixa(r) === porFaixa(m));

  function aplicarModelo(n: number) {
    const m = MODELOS[n].criar();
    const contar = m.criterio === 'pontos';
    const faixas = porFaixa(m);
    mudar({
      criterio: m.criterio, ...(faixas && { periodo: m.periodo }),
      fatores: r.fatores.map((f) => {
        const ativo = contar ? ehFixo(f) || f.ativo : false;
        if (!contar || f.tipo === 'lista' || !ehFixo(f)) return { ...f, ativo };
        // Faixa já preenchida nunca se perde ao trocar de modelo.
        return { ...f, ativo, modo: faixas ? 'faixas' : 'proporcional', faixas: f.faixas.length ? f.faixas : faixasEmBranco() };
      }),
    });
  }
  function criarItem(tipo: Fator['tipo']) {
    const comum = { id: novoId(), nome: '', ativo: true };
    const f: Fator = tipo === 'numero'
      ? { ...comum, tipo, unidade: '', modo: 'proporcional', peso: 1, faixas: [], seguirDestino: false }
      : { ...comum, tipo, opcoes: [{ id: novoId(), nome: 'Sim', valor: 2 }, { id: novoId(), nome: 'Não', valor: 1 }] };
    mudar({ fatores: [...r.fatores, f] });
    setNovoItem(false);
  }
  async function salvar() {
    await gravarRegras(db, { ...limpas, fatores: limpas.fatores.map((f) => ({ ...f, nome: f.nome.trim() })) });
    if (temViagem) setPerguntar(true);
    else router.back();
  }

  return (
    <Tela rodape={mudou && !perguntar ? (
      <>
        {erro ? <Nota erro>{erro}</Nota> : <Nota>Suas mudanças ainda não foram salvas.</Nota>}
        <Botao texto="Salvar regras" icone="check-bold" inativo={!!erro} onPress={() => salvar()} />
      </>
    ) : null}>
      <Titulo>Começar de um modelo</Titulo>
      <Cartao>
        {MODELOS.map((m, n) => (
          <View key={m.nome} style={{ gap: 4 }}>
            <Chips><Chip texto={m.nome} onPress={() => aplicarModelo(n)} ativo={ehModelo(m.criar())} /></Chips>
            <Nota>{m.explica}</Nota>
          </View>
        ))}
      </Cartao>

      <Titulo>Quem carrega primeiro</Titulo>
      <Opcoes<Criterio> valor={r.criterio} onChange={(criterio) => mudar({ criterio })} opcoes={[
        { valor: 'pontos', texto: 'Menos pontos' }, { valor: 'viagens', texto: 'Menos viagens' }, { valor: 'tempo', texto: 'Há mais tempo sem carregar' }]} />

      <Titulo>O que conta ponto</Titulo>
      {r.fatores.map((f) => (
        <Cartao key={f.id}>
          <Marcar texto={ehFixo(f) ? f.nome : f.nome || 'Novo item'} valor={f.ativo} onChange={(ativo) => mudarFator(f.id, { ...f, ativo })}
            explica={f.ativo ? undefined : ehFixo(f) ? 'Fica só como anotação na viagem' : 'Desligado'} />
          {f.ativo && !ehFixo(f) ? <Campo rotulo="Nome do item" value={f.nome} onChangeText={(nome) => mudarFator(f.id, { ...f, nome })} /> : null}
          {f.ativo && f.tipo === 'numero' ? <EditarNumero f={f} onChange={(x) => mudarFator(f.id, x)} /> : null}
          {f.ativo && f.id === 'carga' && f.tipo === 'lista' ? (
            <>
              <Nota>{f.opcoes.some((o) => !o.arquivada) ? f.opcoes.filter((o) => !o.arquivada).map((o) => `${o.nome} vale ${mostrar(o.valor)}`).join(' · ') : 'Nenhuma carga cadastrada ainda.'}</Nota>
              {mudou ? <Nota>Para mudar os valores das cargas, salve as regras primeiro.</Nota>
                : <Botao tipo="claro" icone="pencil" texto="Mudar cargas e valores" onPress={() => router.push('/cadastros/cargas')} />}
            </>
          ) : null}
          {f.ativo && f.id !== 'carga' && f.tipo === 'lista' ? <EditarLista f={f} onChange={(x) => mudarFator(f.id, x)} /> : null}
          {!ehFixo(f) ? <Botao tipo="perigo" icone="delete" texto="Remover item" onPress={() => mudar({ fatores: r.fatores.filter((x) => x.id !== f.id) })} /> : null}
        </Cartao>
      ))}
      <Botao tipo="claro" icone="plus" texto="Criar outro item" onPress={() => setNovoItem(true)} />

      <Titulo>Como juntar os valores</Titulo>
      <Opcoes valor={r.combinar} onChange={(combinar) => mudar({ combinar })} opcoes={[{ valor: 'multiplicar', texto: 'Multiplicar' }, { valor: 'somar', texto: 'Somar' }]} />

      <Testar r={r} />

      <Titulo>Quando os pontos zeram</Titulo>
      <Opcoes<Periodo> valor={r.periodo} onChange={(periodo) => mudar({ periodo })} opcoes={[
        { valor: 'dia', texto: 'Todo dia, o menor vira zero' }, { valor: 'semana', texto: 'Toda segunda' }, { valor: 'mes', texto: 'Todo dia 1º' },
        { valor: '30dias', texto: 'Últimos 30 dias' }, { valor: 'tudo', texto: 'Nunca zera' }]} />
      {r.periodo === 'dia' ? <Nota>Se hoje o maior fechar com 90 e o menor com 30, amanhã eles começam com 60 e 0. Quem está de férias ou parado não segura a conta dos outros.</Nota> : null}

      <Titulo>Casas depois da vírgula</Titulo>
      <Opcoes<0 | 1 | 2> valor={r.casas} onChange={(casas) => mudar({ casas })} opcoes={[{ valor: 0, texto: 'Nenhuma' }, { valor: 1, texto: 'Uma' }, { valor: 2, texto: 'Duas' }]} />

      <Janela aberta={novoItem} titulo="Que tipo de item?" onFechar={() => setNovoItem(false)}>
        <Nota>Número: você digita na viagem, como horas de espera ou pedágios.</Nota>
        <Botao texto="Número" onPress={() => criarItem('numero')} />
        <Nota>Lista: você escolhe uma opção, como estrada de terra, sim ou não.</Nota>
        <Botao texto="Lista de opções" onPress={() => criarItem('lista')} />
        <Botao tipo="claro" texto="Cancelar" onPress={() => setNovoItem(false)} />
      </Janela>
      <RecalcularOuNao aberta={perguntar} onFechar={() => { setPerguntar(false); router.back(); }} />
    </Tela>
  );
}

function EditarNumero({ f, onChange }: { f: FatorNumero; onChange: (f: FatorNumero) => void }) {
  const un = f.unidade || 'unidade';
  function trocarUnidade(unidade: string) {
    if (unidade === f.unidade) return;
    const k = unidade === 'kg' ? 1000 : 0.001;
    onChange({ ...f, unidade, peso: f.peso / k, faixas: f.faixas.map((x) => ({ ...x, ate: x.ate === null ? null : x.ate * k })) });
  }
  function trocarModo(modo: FatorNumero['modo']) {
    const faixas = modo === 'faixas' && f.faixas.length === 0
      ? faixasEmBranco() : f.faixas;
    onChange({ ...f, modo, faixas });
  }
  const acimaDe = (n: number) => f.faixas.slice(0, n).reduce((m, x) => (x.ate! > m ? x.ate! : m), 0);
  const mudarFaixa = (id: string, p: Partial<FatorNumero['faixas'][number]>) => onChange({ ...f, faixas: f.faixas.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  return (
    <>
      {f.id === 'peso' ? <Opcoes valor={f.unidade} onChange={trocarUnidade} opcoes={[{ valor: 't', texto: 'Por tonelada' }, { valor: 'kg', texto: 'Por kg' }]} /> : null}
      {!ehFixo(f) ? <Campo rotulo="Unidade (horas, pedágios...)" value={f.unidade} onChangeText={(unidade) => onChange({ ...f, unidade })} /> : null}
      <Opcoes valor={f.modo} onChange={trocarModo} opcoes={[{ valor: 'proporcional', texto: 'Valor por ' + un }, { valor: 'faixas', texto: 'Tabela de faixas' }]} />
      {f.modo === 'proporcional' ? (
        <CampoNumero key={f.unidade} rotulo={`Cada ${un} vale`} valor={f.peso} onChange={(peso) => onChange({ ...f, peso })} />
      ) : (
        <>
          <Nota>Preencha do menor para o maior. Linha em branco não conta.</Nota>
          {f.faixas.map((x, n) => (
            <View key={x.id + f.unidade} style={e.faixa}>
              <View style={{ flex: 1 }}>
                {x.ate === null ? <Text style={e.acima}>{acimaDe(n) ? `Acima de ${mostrar(acimaDe(n), 3)} ${un}` : 'Acima disso'}</Text> : <CampoNumero rotulo={acimaDe(n) ? `De ${mostrar(acimaDe(n), 3)} até` : 'Até'} sufixo={un} valor={x.ate} onChange={(ate) => mudarFaixa(x.id, { ate })} />}
              </View>
              <View style={{ flex: 1 }}><CampoNumero rotulo="Vale" valor={x.valor} onChange={(valor) => mudarFaixa(x.id, { valor })} /></View>
              <BotaoIcone icone="close" rotulo="Tirar faixa" corIcone={cor.perigo} inativo={x.ate === null || f.faixas.length <= 2} onPress={() => onChange({ ...f, faixas: f.faixas.filter((y) => y.id !== x.id) })} />
            </View>
          ))}
          <Botao tipo="claro" icone="plus" texto="Mais uma faixa" onPress={() => onChange({ ...f, faixas: [...f.faixas.slice(0, -1), { id: novoId(), ate: NaN, valor: NaN }, f.faixas[f.faixas.length - 1]] })} />
        </>
      )}
    </>
  );
}

function EditarLista({ f, onChange }: { f: FatorLista; onChange: (f: FatorLista) => void }) {
  const mudarOpcao = (id: string, p: Partial<FatorLista['opcoes'][number]>) => onChange({ ...f, opcoes: f.opcoes.map((o) => (o.id === id ? { ...o, ...p } : o)) });
  return (
    <>
      {f.opcoes.map((o) => (
        <View key={o.id} style={e.faixa}>
          <View style={{ flex: 2 }}><Campo rotulo="Opção" value={o.nome} onChangeText={(nome) => mudarOpcao(o.id, { nome })} /></View>
          <View style={{ flex: 1 }}><CampoNumero rotulo="Vale" valor={o.valor} onChange={(valor) => mudarOpcao(o.id, { valor })} /></View>
          <BotaoIcone icone="close" rotulo={`Tirar ${o.nome}`} corIcone={cor.perigo} inativo={f.opcoes.length <= 1} onPress={() => onChange({ ...f, opcoes: f.opcoes.filter((x) => x.id !== o.id) })} />
        </View>
      ))}
      <Botao tipo="claro" icone="plus" texto="Mais uma opção" onPress={() => onChange({ ...f, opcoes: [...f.opcoes, { id: novoId(), nome: '', valor: 1 }] })} />
    </>
  );
}

/** Conta de mentira para conferir com o caderno antes de salvar. */
function Testar({ r }: { r: TipoRegras }) {
  const [n, setN] = useState<Record<string, number>>({});
  const [op, setOp] = useState<Record<string, string>>({});
  const ativos = r.fatores.filter((f) => f.ativo);
  if (ativos.length === 0) return null;
  const valores: Valores = {};
  for (const f of ativos) {
    if (f.tipo === 'lista') { if (op[f.id]) valores[f.id] = op[f.id]; }
    else if (n[f.id] > 0) valores[f.id] = f.id === 'peso' ? daUnidade(f.unidade, n[f.id]) : n[f.id];
  }
  const c = calcular(r, valores);
  return (
    <>
      <Titulo>Conferir com o caderno</Titulo>
      <Cartao>
        <Nota>Ponha uma viagem de verdade e veja se dá o mesmo resultado. Nada aqui é gravado.</Nota>
        {ativos.map((f) => f.tipo === 'numero'
          ? <CampoNumero key={f.id} rotulo={f.nome || 'Novo item'} sufixo={f.unidade} valor={NaN} onChange={(v) => setN((a) => ({ ...a, [f.id]: v }))} />
          : <Chips key={f.id}>{f.opcoes.filter((o) => !o.arquivada).map((o) => <Chip key={o.id} texto={o.nome || 'Sem nome'} ativo={op[f.id] === o.id} onPress={() => setOp({ ...op, [f.id]: o.id })} />)}</Chips>)}
        {c.faltando.length ? <Nota>Falta: {c.faltando.join(', ')}</Nota> : (
          <>
            <Text style={e.conta}>{c.detalhe.map((d) => mostrar(d.valor, 4)).join(r.combinar === 'multiplicar' ? ' × ' : ' + ')}</Text>
            <Text style={e.resultado}>{mostrar(c.pontos)} pontos</Text>
          </>
        )}
      </Cartao>
    </>
  );
}

const e = StyleSheet.create({
  faixa: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  acima: { ...s.forte, fontSize: 17, paddingVertical: 15 },
  conta: { fontSize: 18, color: cor.suave, fontVariant: ['tabular-nums'] },
  resultado: { fontSize: 28, fontWeight: '800', color: cor.verde, fontVariant: ['tabular-nums'] },
});

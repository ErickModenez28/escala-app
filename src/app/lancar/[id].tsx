import { useLocalSearchParams, useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { NovaCarga, NovoMotorista } from '@/componentes/cadastro-rapido';
import { Botao, BotaoIcone, Campo, Cartao, Chip, Chips, cor, Janela, Marcar, Nota, Opcoes, s, Tela } from '@/componentes/ui';
import { apagarLancamento, carregarPlacar, gravarPreferencia, lerPreferencia, salvarLancamento } from '@/lib/banco';
import { dataFalada, hoje, somarDias } from '@/lib/datas';
import { sugestoes, type Sugestao } from '@/lib/escala';
import { lerNumero, mostrar, paraCampo } from '@/lib/numeros';
import { calcular, daUnidade, ehFixo, type Valores } from '@/lib/regras';
import { lerModo } from '@/lib/nuvem';
import { useDados } from '@/lib/usar-dados';

type Unidade = 'kg' | 't';

async function buscar(db: SQLiteDatabase, id: string, lancamentoId?: string) {
  const d = await carregarPlacar(db);
  const caminhao = d.caminhoes.find((c) => c.id === id);
  const editando = d.lancamentos.find((l) => l.id === lancamentoId);
  const salva = await lerPreferencia(db, 'unidadePeso');
  const daRegra = d.regras.fatores.find((f) => f.id === 'peso');
  const unidade: Unidade = salva === 'kg' || salva === 't' ? salva
    : daRegra?.tipo === 'numero' && daRegra.unidade === 'kg' ? 'kg' : 't';
  return { ...d, caminhao, editando, unidade, ehMotorista: (await lerModo(db)) === 'motorista' };
}
type Dados = Awaited<ReturnType<typeof buscar>>;

export default function Lancar() {
  const { id, lancamento } = useLocalSearchParams<{ id: string; lancamento?: string }>();
  const { db, dados, recarregar } = useDados(useCallback(
    (b: SQLiteDatabase) => buscar(b, id, lancamento), [id, lancamento]));
  if (!dados) return <Tela>{null}</Tela>;
  if (!dados.caminhao) return <Tela><Nota>Este caminhão não existe mais.</Nota></Tela>;
  return <Formulario db={db} dados={dados} recarregar={recarregar} />;
}

const guardadoParaTexto = (id: string, v: number, u: Unidade) =>
  paraCampo(id === 'peso' && u === 't' ? v / 1000 : v);

function Formulario({ db, dados, recarregar }: { db: SQLiteDatabase; dados: Dados; recarregar: () => Promise<void> }) {
  const router = useRouter();
  const { regras, editando, motoristas, lancamentos, ehMotorista } = dados;
  const caminhao = dados.caminhao!;
  const visiveis = regras.fatores.filter((f) => f.ativo || ehFixo(f));

  const [unidade, setUnidade] = useState<Unidade>(dados.unidade);
  const [numeros, setNumeros] = useState<Record<string, string>>(() => textosDe(editando?.valores ?? {}, dados.unidade));
  const [escolhas, setEscolhas] = useState<Record<string, string>>(() => escolhasDe(editando?.valores ?? {}));
  const [destino, setDestino] = useState(editando?.destino ?? '');
  const [obs, setObs] = useState(editando?.obs ?? '');
  const [data, setData] = useState(editando?.data ?? hoje());
  const [motoristaId, setMotoristaId] = useState(editando && !ehMotorista ? editando.motoristaId : caminhao.motoristaId);
  const [janela, setJanela] = useState<'motorista' | 'novoMotorista' | 'carga' | 'apagar' | null>(null);
  const [manual, setManual] = useState<string | null>(editando?.manual ? paraCampo(editando.pontos) : null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const valores: Valores = {};
  const invalidos: string[] = [];
  for (const f of visiveis) {
    if (f.tipo === 'lista') {
      if (escolhas[f.id]) valores[f.id] = escolhas[f.id];
      continue;
    }
    const texto = numeros[f.id] ?? '';
    const n = lerNumero(texto);
    if (n > 0) valores[f.id] = f.id === 'peso' ? daUnidade(unidade, n) : n;
    else if (texto.trim()) invalidos.push(f.nome);
  }
  const conta = calcular(regras, valores);
  // O motorista informa a viagem; quanto ela vale é assunto de quem monta a escala.
  const usaPontos = !ehMotorista && regras.fatores.some((f) => f.ativo);
  const repetir = editando ? [] : sugestoes(regras, lancamentos, caminhao.id);
  const motorista = motoristas.find((m) => m.id === motoristaId);

  function usar(sg: Sugestao) {
    setDestino(sg.destino);
    setNumeros(textosDe(sg.valores, unidade));
    setEscolhas(escolhasDe(sg.valores));
  }
  function mudarDestino(t: string) {
    setDestino(t);
    const igual = lancamentos.find((l) => l.destino.toLowerCase() === t.trim().toLowerCase() && t.trim());
    if (!igual) return;
    setNumeros((atual) => {
      const novo = { ...atual };
      for (const f of visiveis) {
        const v = igual.valores[f.id];
        if (f.tipo === 'numero' && f.seguirDestino && !novo[f.id] && typeof v === 'number') novo[f.id] = guardadoParaTexto(f.id, v, unidade);
      }
      return novo;
    });
  }
  function mudarUnidade(u: Unidade) {
    if (u === unidade) return;
    const n = lerNumero(numeros.peso ?? '');
    if (n > 0) setNumeros({ ...numeros, peso: guardadoParaTexto('peso', daUnidade(unidade, n), u) });
    setUnidade(u);
  }
  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await salvarLancamento(db, { id: editando?.id, criadoEm: editando?.criadoEm, caminhaoId: caminhao.id, motoristaId, data, destino, obs, valores, pontosManual, conferir: ehMotorista }, conta);
      await gravarPreferencia(db, 'unidadePeso', unidade);
      router.back();
    } catch (x) {
      setErro(`Não consegui salvar: ${x instanceof Error ? x.message : x}`);
      setSalvando(false);
    }
  }

  const kg = typeof valores.peso === 'number' ? valores.peso : 0;
  const pesoEstranho = kg > 100000 || (kg > 0 && kg < 100);

  // O motorista não cria carga nova: escreve qual foi, e quem monta a escala completa.
  const foraDaLista = ehMotorista && visiveis.some((f) => f.tipo === 'lista' && conta.faltando.includes(f.nome));
  const faltando = foraDaLista && obs.trim() ? conta.faltando.filter((n) => visiveis.find((f) => f.nome === n)?.tipo !== 'lista') : conta.faltando;
  const pontosManual = manual === null ? undefined : lerNumero(manual);
  const problema = Number.isNaN(pontosManual) ? 'Escreva quantos pontos vale esta viagem.' : invalidos.length ? `Confira o número em: ${invalidos.join(', ')}`
    : faltando.length && pontosManual === undefined ? `Falta: ${faltando.join(', ')}.${foraDaLista ? ' Se não achar na lista, escreva na observação.' : ''}` : '';

  return (
    <Tela
      rodape={
        <>
          {erro ? <Nota erro>{erro}</Nota> : null}
          {pesoEstranho ? <Nota erro>Confira o peso: {mostrar(kg / 1000, 3)} toneladas está certo?</Nota> : null}
          {problema ? <Nota>{problema}</Nota>
            : pontosManual !== undefined ? <Nota>Pontos escritos à mão. {conta.faltando.length ? '' : `Pela regra seriam ${mostrar(conta.pontos)}.`}</Nota>
            : usaPontos ? <Nota>{conta.detalhe.map((d) => `${d.fator}: ${d.entrada} vale ${mostrar(d.valor)}`).join('  |  ')}</Nota> : null}
          <Botao icone="check-bold" inativo={!!problema || salvando} onPress={() => salvar()}
            texto={ehMotorista ? 'Enviar' : !problema && usaPontos ? `Salvar: ${mostrar(pontosManual ?? conta.pontos)} pontos` : 'Salvar'} />
        </>
      }>
      <Text style={e.nome}>{caminhao.nome}</Text>
      {editando?.conferir && !ehMotorista ? <Nota>Informada pelo motorista. Ao salvar, fica conferida.</Nota> : null}
      {ehMotorista ? null : <View style={s.linha}>
        <Text style={e.motorista}>{motorista ? `Motorista: ${motorista.nome}` : 'Sem motorista'}</Text>
        <Chip texto={motorista ? 'Trocar' : 'Escolher'} onPress={() => setJanela('motorista')} />
      </View>}

      {repetir.length ? (
        <Cartao>
          <Text style={s.forte}>Repetir uma carga</Text>
          <Chips>{repetir.map((r) => <Chip key={r.chave} texto={r.rotulo} icone="repeat" onPress={() => usar(r)} />)}</Chips>
        </Cartao>
      ) : null}

      <Cartao>
        {visiveis.map((f) => {
          if (f.tipo === 'lista') {
            const opcoes = f.opcoes.filter((o) => !o.arquivada || o.id === escolhas[f.id]);
            return (
              <View key={f.id} style={{ gap: 8 }}>
                <Text style={s.rotulo}>{f.nome}</Text>
                <Chips>
                  {opcoes.map((o) => (
                    <Chip key={o.id} texto={o.nome} ativo={escolhas[f.id] === o.id}
                      onPress={() => setEscolhas({ ...escolhas, [f.id]: escolhas[f.id] === o.id ? '' : o.id })} />
                  ))}
                  {f.id === 'carga' && !ehMotorista ? <Chip texto="Nova carga" icone="plus" onPress={() => setJanela('carga')} /> : null}
                </Chips>
              </View>
            );
          }
          const campo = (
            <Campo key={f.id} rotulo={f.id === 'peso' ? f.nome : `${f.nome}${f.unidade ? ` (${f.unidade})` : ''}`}
              value={numeros[f.id] ?? ''} keyboardType="decimal-pad" selectTextOnFocus
              onChangeText={(t) => setNumeros({ ...numeros, [f.id]: t })} />
          );
          if (f.id === 'peso')
            return (
              <View key={f.id} style={e.peso}>
                <View style={{ flex: 1 }}>{campo}</View>
                <Opcoes<Unidade> valor={unidade} onChange={mudarUnidade} opcoes={[{ valor: 'kg', texto: 'kg' }, { valor: 't', texto: 'ton' }]} />
              </View>
            );
          if (f.id !== 'km') return campo;
          return (
            <View key={f.id} style={{ gap: 12 }}>
              <Campo rotulo="Destino" value={destino} onChangeText={mudarDestino} autoCapitalize="words" />
              {campo}
            </View>
          );
        })}
      </Cartao>

      <Cartao>
        <View style={s.linha}>
          <BotaoIcone icone="chevron-left" rotulo="Dia anterior" onPress={() => setData(somarDias(data, -1))} />
          <Text style={e.data}>{dataFalada(data)}</Text>
          <BotaoIcone icone="chevron-right" rotulo="Dia seguinte" inativo={data >= hoje()} onPress={() => setData(somarDias(data, 1))} />
        </View>
        <Campo rotulo="Observação" value={obs} onChangeText={setObs} />
        {usaPontos ? (
          <Marcar texto="Escrever os pontos à mão" valor={manual !== null} explica="Para esta viagem valer diferente da regra"
            onChange={(sim) => setManual(sim ? (conta.faltando.length ? '' : paraCampo(conta.pontos)) : null)} />
        ) : null}
        {manual !== null ? <Campo rotulo="Pontos desta viagem" value={manual} onChangeText={setManual} keyboardType="decimal-pad" selectTextOnFocus /> : null}
      </Cartao>
      {editando ? <Botao tipo="perigo" icone="delete" texto="Apagar esta viagem" onPress={() => setJanela('apagar')} /> : null}

      <Janela aberta={janela === 'motorista'} titulo="Quem dirigiu?" onFechar={() => setJanela(null)}>
        <Chips>
          {motoristas.filter((m) => m.ativo || m.id === motoristaId).map((m) => (
            <Chip key={m.id} texto={m.nome} ativo={m.id === motoristaId} onPress={() => { setMotoristaId(m.id); setJanela(null); }} />
          ))}
          <Chip texto="Novo motorista" icone="plus" onPress={() => setJanela('novoMotorista')} />
        </Chips>
        {motoristaId ? <Botao tipo="claro" texto="Deixar sem motorista" onPress={() => { setMotoristaId(null); setJanela(null); }} /> : null}
        <Botao tipo="claro" texto="Fechar" onPress={() => setJanela(null)} />
      </Janela>
      <NovoMotorista aberta={janela === 'novoMotorista'} onFechar={() => setJanela(null)}
        onCriado={async (id) => { await recarregar(); setMotoristaId(id); }} />
      <NovaCarga aberta={janela === 'carga'} onFechar={() => setJanela(null)}
        onCriada={async (id) => { await recarregar(); setEscolhas((a) => ({ ...a, carga: id })); }} />
      <Janela aberta={janela === 'apagar'} titulo="Apagar esta viagem?" onFechar={() => setJanela(null)}>
        <Nota>{ehMotorista ? 'Ela sai da sua lista.' : 'Ela sai do histórico e os pontos dela deixam de contar.'} Não dá para desfazer.</Nota>
        <Botao tipo="perigo" texto="Apagar" onPress={async () => { await apagarLancamento(db, editando!.id); setJanela(null); router.back(); }} />
        <Botao tipo="claro" texto="Cancelar" onPress={() => setJanela(null)} />
      </Janela>
    </Tela>
  );
}

function textosDe(v: Valores, u: Unidade) {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'number').map(([k, x]) => [k, guardadoParaTexto(k, x as number, u)]));
}
function escolhasDe(v: Valores) {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string')) as Record<string, string>;
}

const e = StyleSheet.create({
  nome: { fontSize: 28, fontWeight: '800', color: cor.tinta },
  motorista: { flex: 1, fontSize: 17, color: cor.suave },
  peso: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  data: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '600', color: cor.tinta },
});

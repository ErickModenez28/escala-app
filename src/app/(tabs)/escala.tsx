import { useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { descreverParada } from '@/componentes/parada';
import { Botao, BotaoIcone, Campo, Cartao, Chip, Chips, cor, Janela, Nota, s, Tela, Titulo, Vazio } from '@/componentes/ui';
import { gravarEscala, lerEscala } from '@/lib/banco';
import { dataFalada, hoje, horaAgora, lerHora, somarDias } from '@/lib/datas';
import { darHorario, marcarChegada, moverNaFila, nomePeriodo, separarDia, type ItemEscala, type NaLista } from '@/lib/escala';
import { mostrar } from '@/lib/numeros';
import { caminhoes } from '@/lib/relatorio';
import { useDados } from '@/lib/usar-dados';

export default function Escala() {
  const router = useRouter();
  const [data, setData] = useState(() => somarDias(hoje(), 1));
  const { db, dados, recarregar } = useDados(useCallback((b: SQLiteDatabase) => lerEscala(b, data), [data]));
  // O que está na tela muda no toque; a gravação vem atrás, em fila. Assim dá para tocar várias vezes seguidas.
  const [local, setLocal] = useState<{ vao: ItemEscala[]; parados: ItemEscala[] } | null>(null);
  const gravando = useRef({ dia: data, faltam: 0, ultima: Promise.resolve() });
  useEffect(() => { gravando.current.dia = data; }, [data]);
  const [quantos, setQuantos] = useState('');
  const [horaTurma, setHoraTurma] = useState('');
  const [erroTurma, setErroTurma] = useState('');
  const [turma, setTurma] = useState<{ hora: string; itens: NaLista[] } | null>(null);
  const [lugar, setLugar] = useState('');
  const [aberto, setAberto] = useState<{ parado: boolean; n: number } | null>(null);
  const [recado, setRecado] = useState('');
  const [posicao, setPosicao] = useState('');
  const [hora, setHora] = useState('');
  const [horaChegada, setHoraChegada] = useState('');
  const [erro, setErro] = useState('');
  if (!dados) return <Tela>{null}</Tela>;
  if (dados.ordem.length === 0) return <Tela><Vazio icone="format-list-numbered" texto="Quando houver caminhões cadastrados, a ordem de carregamento aparece aqui." /></Tela>;

  const { regras, ordem, locais } = dados;
  const { vao, parados } = local ?? dados;
  const dia = separarDia(vao, ordem, dados.viagensDoDia);
  const { turmas, fila, chegada, carregaram, comHora } = dia;
  // Quem carregou e não está esperando outra vez: é quem pode chegar.
  const naRua = [...new Set(carregaram.map((x) => x.i.caminhaoId))].filter((id) => !vao.some((i, n) => i.caminhaoId === id && !carregaram.some((x) => x.n === n)));
  const viagensHoje = (id: string) => dados.viagensDoDia.filter((v) => v.caminhaoId === id).length;
  const chegou = (id: string) => gravar(marcarChegada(vao, dia, id, dados.viagensDoDia, horaAgora()));
  const aMao = fila.some((x) => x.i.fixo);
  const placarDe = (id: string) => ordem.find((p) => p.caminhao.id === id)!;
  const nomeDe = (id: string) => placarDe(id).caminhao.nome;
  const motivo = (id: string) => {
    const p = placarDe(id);
    if (regras.criterio === 'pontos') return `${mostrar(p.pontos)} pontos`;
    if (regras.criterio === 'viagens') return p.viagens === 1 ? '1 viagem' : `${p.viagens} viagens`;
    return p.ultima ? `Última carga: ${dataFalada(p.ultima.slice(0, 10))}` : 'Ainda não carregou';
  };

  const linha = (i: ItemEscala, n: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`Mudar ${nomeDe(i.caminhaoId)}`} style={e.nome} onPress={() => abrir(false, n)}>
      <Text style={s.forte}>{nomeDe(i.caminhaoId)}</Text>
      <Text style={e.sub}>{i.chegou ? `${i.vez}ª viagem do dia, chegou às ${i.chegou}` : motivo(i.caminhaoId)}</Text>
      {i.local || i.recado ? <Text style={e.recado}>{[i.local, i.recado].filter(Boolean).join(' · ')}</Text> : null}
    </Pressable>
  );
  function gravar(novosVao: ItemEscala[], novosParados = parados) {
    setLocal({ vao: novosVao, parados: novosParados });
    const q = gravando.current;
    q.faltam++;
    q.ultima = q.ultima.then(() => gravarEscala(db, data, [...novosVao, ...novosParados])).finally(async () => {
      if (--q.faltam || q.dia !== data) return;
      await recarregar();
      if (!q.faltam) setLocal(null);
    });
    return q.ultima;
  }
  function trocarDia(d: string) {
    setLocal(null);
    setQuantos('');
    setHoraTurma('');
    setErroTurma('');
    setData(d);
  }
  const mover = (de: number, para: number) => { void gravar(moverNaFila(vao, fila, de, para)); };
  const qtd = Number(quantos), horaLida = lerHora(horaTurma);
  const qtdOk = /^\d+$/.test(quantos) && qtd >= 1 && qtd <= fila.length;
  const enviar = (h?: string) => router.push({ pathname: '/enviar/[data]', params: h ? { data, hora: h } : { data } });
  async function chamar(mandar: boolean) {
    if (!qtdOk) return setErroTurma(fila.length === 1 ? 'Só tem 1 caminhão na fila.' : `Diga quantos caminhões, de 1 a ${fila.length}.`);
    if (!horaLida) return setErroTurma('Digite um horário como 0630.');
    setErroTurma('');
    setQuantos('');
    setHoraTurma('');
    await gravar(darHorario(vao, fila.slice(0, qtd), horaLida));
    if (mandar) enviar(horaLida);
  }
  function abrirTurma(t: { hora: string; itens: NaLista[] }) {
    setErro('');
    setHora(t.hora);
    setTurma(t);
  }
  async function mudarTurma(t: { itens: NaLista[] }) {
    const h = lerHora(hora);
    if (!h) return setErro('Digite um horário como 0630.');
    setTurma(null);
    await gravar(darHorario(vao, t.itens, h));
  }

  const item = aberto ? (aberto.parado ? parados : vao)[aberto.n] : undefined;
  function abrir(parado: boolean, n: number) {
    const i = (parado ? parados : vao)[n];
    setErro('');
    setHora(i.hora ?? '');
    setHoraChegada(i.chegou ?? '');
    setRecado(i.recado ?? '');
    setLugar(i.local ?? '');
    setPosicao(String(fila.findIndex((x) => x.n === n) + 1));
    setAberto({ parado, n });
  }
  const fechar = () => setAberto(null);
  async function salvarItem() {
    if (!aberto || !item) return;
    const h = hora.trim() ? lerHora(hora) : undefined;
    if (h === null) return setErro('Digite um horário como 0630, ou deixe em branco para ficar na fila.');
    const c = item.chegou ? lerHora(horaChegada) : undefined;
    if (c === null) return setErro('Digite a hora em que chegou, como 1040.');
    const novo = vao.map((i, n) => (n === aberto.n ? { ...i, chegou: c, recado: recado.trim() || undefined, local: lugar.trim() || undefined } : i));
    const de = fila.findIndex((x) => x.n === aberto.n), para = Number(posicao) - 1;
    if (h || de < 0) {
      await gravar(h === item.hora ? novo : darHorario(novo, [{ i: item, n: aberto.n }], h));
    } else {
      if (!Number.isInteger(para) || para < 0 || para >= fila.length) return setErro(`O lugar na fila vai de 1 a ${fila.length}.`);
      await gravar(para === de ? novo : moverNaFila(novo, fila.map((x) => ({ i: novo[x.n], n: x.n })), de, para));
    }
    fechar();
  }

  return (
    <Tela rodape={<Botao icone="share-variant" tipo="claro" texto="Enviar a escala toda" inativo={comHora.length + chegada.length === 0} onPress={() => enviar()} />}>
      <View style={s.linha}>
        <BotaoIcone icone="chevron-left" rotulo="Dia anterior" inativo={data <= hoje()} onPress={() => trocarDia(somarDias(data, -1))} />
        <Text style={e.data}>{dataFalada(data)}</Text>
        <BotaoIcone icone="chevron-right" rotulo="Dia seguinte" onPress={() => trocarDia(somarDias(data, 1))} />
      </View>
      {fila.length ? (
        <>
          <Cartao>
            <Text style={s.forte}>{turmas.length ? 'Próximos a carregar' : 'Primeiros a carregar'}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><Campo rotulo="Quantos caminhões" value={quantos} onChangeText={(t) => { setQuantos(t); setErroTurma(''); }} keyboardType="number-pad" maxLength={3} selectTextOnFocus /></View>
              <View style={{ flex: 1 }}><Campo rotulo="Horário" value={horaTurma} onChangeText={(t) => { setHoraTurma(t); setErroTurma(''); }} keyboardType="number-pad" maxLength={5} selectTextOnFocus placeholder="0630" /></View>
            </View>
            {erroTurma ? <Nota erro>{erroTurma}</Nota> : null}
            {qtdOk && horaLida ? <Text style={e.resumo}>{caminhoes(qtd)} às {horaLida}</Text> : null}
            <Botao icone="share-variant" texto="Chamar e enviar no grupo" onPress={() => chamar(true)} />
            <Botao tipo="claro" texto="Só chamar" onPress={() => chamar(false)} />
          </Cartao>
          <Titulo>{`Na fila: ${caminhoes(fila.length)}`}</Titulo>
          <Nota>
            {aMao ? 'Ordem mudada à mão.'
              : regras.criterio === 'pontos' ? `Menos pontos primeiro (${nomePeriodo(regras.periodo, true)}).`
              : regras.criterio === 'viagens' ? `Menos viagens primeiro (${nomePeriodo(regras.periodo, false)}).`
              : 'Quem carregou há mais tempo primeiro.'}
            {' '}Toque num nome para mudar.
          </Nota>
        </>
      ) : null}
      {fila.map(({ i, n }, k) => (
        <View key={`${i.caminhaoId}-${n}`} style={[e.item, qtdOk && k < qtd && e.escolhido]}>
          <Text style={e.pos}>{k + 1}</Text>
          {linha(i, n)}
          <BotaoIcone icone="chevron-up" rotulo={`Subir ${nomeDe(i.caminhaoId)}`} inativo={k === 0} onPress={() => mover(k, k - 1)} />
          <BotaoIcone icone="chevron-down" rotulo={`Descer ${nomeDe(i.caminhaoId)}`} inativo={k === fila.length - 1} onPress={() => mover(k, k + 1)} />
        </View>
      ))}
      {aMao ? (
        <Botao tipo="claro" icone="refresh" texto="Voltar para a ordem certa" onPress={() => gravar(vao.map((i) => ({ ...i, fixo: undefined })))} />
      ) : null}
      {chegada.length ? (
        <>
          <Titulo>Por ordem de chegada</Titulo>
          <Nota>Da segunda viagem em diante, sem olhar pontos. Toque num nome para dar horário ou corrigir a chegada.</Nota>
        </>
      ) : null}
      {chegada.map(({ i, n }, k) => (
        <View key={`${i.caminhaoId}-${n}`} style={e.item}>
          <Text style={e.pos}>{k + 1}</Text>
          {linha(i, n)}
        </View>
      ))}
      {turmas.map((t) => (
        <View key={t.hora} style={{ gap: 8 }}>
          <View style={e.turma}>
            <Text style={e.hora}>{t.hora}</Text>
            <Text style={[e.sub, { flex: 1 }]}>{caminhoes(t.itens.length)}</Text>
            <BotaoIcone icone="pencil" rotulo={`Mudar a turma das ${t.hora}`} onPress={() => abrirTurma(t)} />
            <BotaoIcone icone="share-variant" corIcone={cor.verde} rotulo={`Enviar a turma das ${t.hora}`} onPress={() => enviar(t.hora)} />
          </View>
          {t.itens.map(({ i, n }) => <View key={`${i.caminhaoId}-${n}`} style={e.item}>{linha(i, n)}</View>)}
        </View>
      ))}
      {naRua.length ? (
        <>
          <Titulo>Já carregaram</Titulo>
          {data === hoje() && naRua.length ? <Nota>Voltou para carregar de novo? Toque em Chegou e ele entra na ordem de chegada.</Nota> : null}
          {naRua.map((id) => (
            <View key={id} style={[e.item, e.parado]}>
              <View style={{ flex: 1 }}>
                <Text style={s.forte}>{nomeDe(id)}</Text>
                <Text style={e.sub}>{viagensHoje(id) === 1 ? '1 viagem' : `${viagensHoje(id)} viagens`}</Text>
              </View>
              {data === hoje() ? <Chip texto="Chegou" icone="map-marker-check" onPress={() => chegou(id)} /> : null}
            </View>
          ))}
        </>
      ) : null}
      {parados.length ? <Titulo>Parados neste dia</Titulo> : null}
      {parados.map((i, n) => (
        <Pressable key={`${i.caminhaoId}-${n}`} accessibilityRole="button" style={[e.item, e.parado]} onPress={() => abrir(true, n)}>
          <Text style={[s.forte, { flex: 1, color: cor.suave }]}>{nomeDe(i.caminhaoId)}</Text>
          <Text style={e.sub}>{descreverParada(placarDe(i.caminhaoId).caminhao) || 'Só neste dia'}</Text>
        </Pressable>
      ))}

      <Janela aberta={!!item} titulo={item ? nomeDe(item.caminhaoId) : ''} onFechar={fechar}>
        {item && aberto?.parado ? (
          <Botao texto="Vai carregar neste dia" onPress={async () => { await gravar([...vao, { ...item, para: false, hora: undefined, fixo: undefined }], parados.filter((_, n) => n !== aberto.n)); fechar(); }} />
        ) : item && aberto ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {item.chegou ? <View style={{ flex: 1 }}><Campo rotulo="Chegou às" value={horaChegada} onChangeText={setHoraChegada} keyboardType="number-pad" maxLength={5} selectTextOnFocus /></View> : null}
              {fila.some((x) => x.n === aberto.n) ? <View style={{ flex: 1 }}><Campo rotulo="Lugar na fila" value={posicao} onChangeText={setPosicao} keyboardType="number-pad" maxLength={3} selectTextOnFocus /></View> : null}
              <View style={{ flex: 1 }}><Campo rotulo="Horário" value={hora} onChangeText={setHora} keyboardType="number-pad" maxLength={5} selectTextOnFocus placeholder="Na fila" /></View>
            </View>
            <Campo rotulo="Onde carrega (se quiser)" value={lugar} onChangeText={setLugar} maxLength={60} autoCapitalize="words" />
            {locais.length ? <Chips>{locais.map((l) => <Chip key={l} texto={l} ativo={lugar.trim() === l} onPress={() => setLugar(lugar.trim() === l ? '' : l)} />)}</Chips> : null}
            <Campo rotulo="Recado (se quiser)" value={recado} onChangeText={setRecado} maxLength={120} placeholder="Levar lona" />
            {erro ? <Nota erro>{erro}</Nota> : null}
            <Botao texto="Salvar" onPress={() => salvarItem()} />
            {item.hora ? <Botao tipo="claro" icone="undo" texto="Voltar para a fila" onPress={async () => { await gravar(darHorario(vao, [{ i: item, n: aberto.n }])); fechar(); }} /> : null}
            {item.hora && data === hoje() && vao.filter((i) => i.caminhaoId === item.caminhaoId).length === 1 ? (
              <Botao tipo="claro" icone="map-marker-check" texto="Já carregou e chegou de novo" onPress={async () => { await chegou(item.caminhaoId); fechar(); }} />
            ) : null}
            {vao.filter((i) => i.caminhaoId === item.caminhaoId).length > 1 ? (
              <Botao tipo="perigo" icone="close" texto="Tirar esta carga" onPress={async () => { await gravar(vao.filter((_, n) => n !== aberto.n)); fechar(); }} />
            ) : (
              <Botao tipo="perigo" icone="sleep" texto="Parado neste dia" onPress={async () => { await gravar(vao.filter((_, n) => n !== aberto.n), [...parados, { caminhaoId: item.caminhaoId, para: true }]); fechar(); }} />
            )}
          </>
        ) : null}
        <Botao tipo="claro" texto="Fechar" onPress={fechar} />
      </Janela>
      <Janela aberta={!!turma} titulo={turma ? `Turma das ${turma.hora}` : ''} onFechar={() => setTurma(null)}>
        {turma ? (
          <>
            <Campo rotulo="Horário" value={hora} onChangeText={setHora} keyboardType="number-pad" maxLength={5} selectTextOnFocus />
            {erro ? <Nota erro>{erro}</Nota> : null}
            <Botao texto="Salvar" onPress={() => mudarTurma(turma)} />
            <Botao tipo="claro" icone="undo" texto="Voltar todos para a fila" onPress={async () => { setTurma(null); await gravar(darHorario(vao, turma.itens)); }} />
          </>
        ) : null}
        <Botao tipo="claro" texto="Fechar" onPress={() => setTurma(null)} />
      </Janela>
    </Tela>
  );
}

const e = StyleSheet.create({
  nome: { flex: 1, paddingVertical: 10 },
  escolhido: { borderColor: cor.verde, borderWidth: 2 },
  resumo: { fontSize: 17, fontWeight: '700', color: cor.verde },
  turma: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, marginTop: 8, paddingHorizontal: 4 },
  data: { flex: 1, textAlign: 'center', fontSize: 22, fontWeight: '700', color: cor.tinta },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingLeft: 14, paddingRight: 4, borderRadius: 12, backgroundColor: cor.papel, borderWidth: 1, borderColor: cor.linha },
  parado: { backgroundColor: cor.fundo, paddingRight: 14, minHeight: 56 },
  pos: { fontSize: 24, fontWeight: '800', color: cor.verde, minWidth: 30, fontVariant: ['tabular-nums'] },
  hora: { fontSize: 24, fontWeight: '800', color: cor.tinta, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 15, color: cor.suave },
  recado: { fontSize: 15, fontWeight: '600', color: cor.verde },
});

import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { descreverParada } from '@/componentes/parada';
import { Botao, BotaoIcone, Campo, cor, Janela, Nota, s, Tela, Titulo, Vazio } from '@/componentes/ui';
import { compartilharTexto } from '@/lib/backup';
import { apagarEscala, gravarEscala, lerEscala } from '@/lib/banco';
import { dataFalada, hoje, lerHora, somarDias } from '@/lib/datas';
import { horaDaPosicao, NOME_PERIODO, type ItemEscala } from '@/lib/escala';
import { mostrar } from '@/lib/numeros';
import { useDados } from '@/lib/usar-dados';

export default function Escala() {
  const [data, setData] = useState(() => somarDias(hoje(), 1));
  const { db, dados, recarregar } = useDados(useCallback((b: SQLiteDatabase) => lerEscala(b, data), [data]));
  const [aberto, setAberto] = useState<{ parado: boolean; n: number } | null>(null);
  const [recado, setRecado] = useState('');
  const [posicao, setPosicao] = useState('');
  const [hora, setHora] = useState('');
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  if (!dados) return <Tela>{null}</Tela>;
  if (dados.ordem.length === 0) return <Tela><Vazio icone="format-list-numbered" texto="Quando houver caminhões cadastrados, a ordem de carregamento aparece aqui." /></Tela>;

  const { vao, parados, regras, ordem, motoristas } = dados;
  const placarDe = (id: string) => ordem.find((p) => p.caminhao.id === id)!;
  const nomeDe = (id: string) => placarDe(id).caminhao.nome;
  const motoristaDe = (id: string) => motoristas.find((m) => m.id === placarDe(id).caminhao.motoristaId)?.nome;
  const horaDe = (i: ItemEscala, pos: number) => i.hora ?? horaDaPosicao(regras, pos);
  const motivo = (id: string) => {
    const p = placarDe(id);
    if (regras.criterio === 'pontos') return `${mostrar(p.pontos)} pontos`;
    if (regras.criterio === 'viagens') return p.viagens === 1 ? '1 viagem' : `${p.viagens} viagens`;
    return p.ultima ? `Última carga: ${dataFalada(p.ultima.slice(0, 10))}` : 'Ainda não carregou';
  };

  async function gravar(novosVao: ItemEscala[], novosParados = parados) {
    setCopiado(false);
    await gravarEscala(db, data, [...novosVao, ...novosParados]);
    await recarregar();
  }
  function mover(de: number, para: number) {
    const l = [...vao];
    const [x] = l.splice(de, 1);
    l.splice(para, 0, x);
    return gravar(l);
  }
  async function compartilhar() {
    const linhas = vao.map((i, n) => `${n + 1}. ${horaDe(i, n)} - ${nomeDe(i.caminhaoId)}${motoristaDe(i.caminhaoId) ? ` (${motoristaDe(i.caminhaoId)})` : ''}${i.recado ? `: ${i.recado}` : ''}`);
    if (parados.length) linhas.push('', `Parados: ${parados.map((i) => nomeDe(i.caminhaoId)).join(', ')}`);
    await compartilharTexto([`*Escala: ${dataFalada(data)}*`, '', ...linhas].join('\n'));
    // Enviou, está valendo: congela a ordem mesmo que os pontos mudem depois.
    await gravar(vao);
    if (Platform.OS === 'web') setCopiado(true);
  }

  const item = aberto ? (aberto.parado ? parados : vao)[aberto.n] : undefined;
  function abrir(parado: boolean, n: number) {
    const i = (parado ? parados : vao)[n];
    setErro('');
    setHora(horaDe(i, n));
    setRecado(i.recado ?? '');
    setPosicao(String(n + 1));
    setAberto({ parado, n });
  }
  const fechar = () => setAberto(null);
  async function salvarItem() {
    if (!aberto || !item) return;
    const h = lerHora(hora);
    if (!h) return setErro('Digite um horário como 0630.');
    const pos = Number(posicao);
    if (!Number.isInteger(pos) || pos < 1 || pos > vao.length) return setErro(`A posição vai de 1 a ${vao.length}.`);
    const l = vao.filter((_, n) => n !== aberto.n);
    // Horário igual ao que estava na tela segue automático e acompanha a posição nova.
    const mudouHora = h !== horaDe(item, aberto.n);
    l.splice(pos - 1, 0, { ...item, hora: mudouHora ? h : item.hora, recado: recado.trim() || undefined });
    await gravar(l);
    fechar();
  }

  return (
    <Tela rodape={<Botao icone="share-variant" texto={copiado ? 'Texto copiado' : 'Enviar escala'} onPress={() => compartilhar()} />}>
      <View style={s.linha}>
        <BotaoIcone icone="chevron-left" rotulo="Dia anterior" inativo={data <= hoje()} onPress={() => setData(somarDias(data, -1))} />
        <Text style={e.data}>{dataFalada(data)}</Text>
        <BotaoIcone icone="chevron-right" rotulo="Dia seguinte" onPress={() => setData(somarDias(data, 1))} />
      </View>
      <Nota>
        {dados.mexida ? 'Escala definida.'
          : regras.criterio === 'pontos' ? `Sugestão: menos pontos primeiro (${NOME_PERIODO[regras.periodo]}).`
          : regras.criterio === 'viagens' ? `Sugestão: menos viagens primeiro (${NOME_PERIODO[regras.periodo]}).`
          : 'Sugestão: quem carregou há mais tempo primeiro.'}
        {' '}Toque num nome para mudar.
      </Nota>
      {vao.map((i, n) => (
        <View key={`${i.caminhaoId}-${n}`} style={e.item}>
          <Text style={e.pos}>{n + 1}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Mudar ${nomeDe(i.caminhaoId)}`} style={{ flex: 1 }} onPress={() => abrir(false, n)}>
            <Text style={s.forte}>{nomeDe(i.caminhaoId)}</Text>
            <Text style={e.sub}>{motivo(i.caminhaoId)}</Text>
            {i.recado ? <Text style={e.recado}>{i.recado}</Text> : null}
          </Pressable>
          <Text style={e.hora}>{horaDe(i, n)}</Text>
          <View>
            <BotaoIcone icone="chevron-up" rotulo={`Subir ${nomeDe(i.caminhaoId)}`} inativo={n === 0} onPress={() => mover(n, n - 1)} />
            <BotaoIcone icone="chevron-down" rotulo={`Descer ${nomeDe(i.caminhaoId)}`} inativo={n === vao.length - 1} onPress={() => mover(n, n + 1)} />
          </View>
        </View>
      ))}
      {parados.length ? <Titulo>Parados neste dia</Titulo> : null}
      {parados.map((i, n) => (
        <Pressable key={`${i.caminhaoId}-${n}`} accessibilityRole="button" style={[e.item, e.parado]} onPress={() => abrir(true, n)}>
          <Text style={[s.forte, { flex: 1, color: cor.suave }]}>{nomeDe(i.caminhaoId)}</Text>
          <Text style={e.sub}>{descreverParada(placarDe(i.caminhaoId).caminhao) || 'Só neste dia'}</Text>
        </Pressable>
      ))}
      {dados.mexida ? (
        <Botao tipo="claro" icone="refresh" texto="Voltar para a sugestão" onPress={async () => { await apagarEscala(db, data); await recarregar(); }} />
      ) : null}

      <Janela aberta={!!item} titulo={item ? nomeDe(item.caminhaoId) : ''} onFechar={fechar}>
        {item && aberto?.parado ? (
          <Botao texto="Vai carregar neste dia" onPress={async () => { await gravar([...vao, { ...item, para: false }], parados.filter((_, n) => n !== aberto.n)); fechar(); }} />
        ) : item && aberto ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}><Campo rotulo="Posição" value={posicao} onChangeText={setPosicao} keyboardType="number-pad" selectTextOnFocus /></View>
              <View style={{ flex: 1 }}><Campo rotulo="Horário" value={hora} onChangeText={setHora} keyboardType="number-pad" selectTextOnFocus /></View>
            </View>
            <Campo rotulo="Recado (se quiser)" value={recado} onChangeText={setRecado} maxLength={120} placeholder="Carregar em Uberaba" />
            {erro ? <Nota erro>{erro}</Nota> : null}
            <Botao texto="Salvar" onPress={() => salvarItem()} />
            <Botao tipo="claro" icone="plus" texto="Carregar mais uma vez no dia" onPress={async () => { await gravar([...vao, { caminhaoId: item.caminhaoId, para: item.para }]); fechar(); }} />
            {vao.filter((i) => i.caminhaoId === item.caminhaoId).length > 1 ? (
              <Botao tipo="perigo" icone="close" texto="Tirar esta carga" onPress={async () => { await gravar(vao.filter((_, n) => n !== aberto.n)); fechar(); }} />
            ) : (
              <Botao tipo="perigo" icone="sleep" texto="Parado neste dia" onPress={async () => { await gravar(vao.filter((_, n) => n !== aberto.n), [...parados, { caminhaoId: item.caminhaoId, para: true }]); fechar(); }} />
            )}
          </>
        ) : null}
        <Botao tipo="claro" texto="Fechar" onPress={fechar} />
      </Janela>
    </Tela>
  );
}

const e = StyleSheet.create({
  data: { flex: 1, textAlign: 'center', fontSize: 22, fontWeight: '700', color: cor.tinta },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 72, paddingLeft: 14, paddingRight: 4, borderRadius: 12, backgroundColor: cor.papel, borderWidth: 1, borderColor: cor.linha },
  parado: { backgroundColor: cor.fundo, paddingRight: 14, minHeight: 56 },
  pos: { fontSize: 24, fontWeight: '800', color: cor.verde, minWidth: 30, fontVariant: ['tabular-nums'] },
  hora: { fontSize: 19, fontWeight: '700', color: cor.tinta, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 15, color: cor.suave },
  recado: { fontSize: 15, fontWeight: '600', color: cor.verde },
});

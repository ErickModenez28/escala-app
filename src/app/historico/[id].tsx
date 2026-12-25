import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { MudarPontos } from '@/componentes/mudar-pontos';
import { descreverParada } from '@/componentes/parada';
import { Botao, BotaoIcone, Cartao, cor, Janela, Nota, s, Tela, Vazio } from '@/componentes/ui';
import { apagarAjuste, carregarPlacar } from '@/lib/banco';
import { dataFalada } from '@/lib/datas';
import { nomePeriodo, type Ajuste } from '@/lib/escala';
import { mostrar } from '@/lib/numeros';
import { useDados } from '@/lib/usar-dados';

const comSinal = (n: number) => `${n > 0 ? '+' : ''}${mostrar(n)}`;

export default function Historico() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { db, dados, recarregar } = useDados(carregarPlacar);
  const [mudando, setMudando] = useState(false);
  const [apagar, setApagar] = useState<Ajuste | null>(null);
  if (!dados) return <Tela>{null}</Tela>;
  const { regras, ordem, motoristas } = dados;
  const caminhao = dados.caminhoes.find((c) => c.id === id);
  if (!caminhao) return <Tela><Nota>Este caminhão não existe mais.</Nota></Tela>;
  const placar = ordem.find((p) => p.caminhao.id === id);
  const porPontos = regras.fatores.some((f) => f.ativo);
  const media = ordem.length ? ordem.reduce((t, p) => t + p.pontos, 0) / ordem.length : 0;
  const parada = descreverParada(caminhao);
  const linhas = [
    ...dados.lancamentos.filter((l) => l.caminhaoId === id).map((v) => ({ quando: v.data + v.criadoEm, v, a: null })),
    ...dados.ajustes.filter((a) => a.caminhaoId === id).map((a) => ({ quando: a.data + a.criadoEm, v: null, a })),
  ].sort((x, y) => y.quando.localeCompare(x.quando));

  return (
    <Tela rodape={<Botao icone="plus" texto="Lançar viagem" onPress={() => router.push({ pathname: '/lancar/[id]', params: { id } })} />}>
      <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '800', color: cor.tinta }}>{caminhao.nome}</Text>
      {parada ? <Nota>{parada}</Nota> : null}
      {placar && porPontos ? (
        <Cartao>
          <Text style={{ fontSize: 26, fontWeight: '800', color: cor.verde }}>{mostrar(placar.pontos)} pontos</Text>
          <Nota>{nomePeriodo(regras.periodo, true)}, {regras.periodo === 'dia' ? 'com' : 'em'} {placar.viagens === 1 ? '1 viagem' : `${placar.viagens} viagens`}{regras.periodo === 'dia' ? ' no mês' : ''}{placar.ajuste ? `, já com ajuste de ${comSinal(placar.ajuste)}` : ''}</Nota>
          {placar.virada ? <Nota>Fechou ontem com {mostrar(placar.virada.antes)} e virou {mostrar(placar.virada.depois)}, porque o menor voltou a zero.</Nota> : null}
          <Botao tipo="claro" icone="pencil" texto="Mudar pontos" onPress={() => setMudando(true)} />
        </Cartao>
      ) : null}
      {linhas.length === 0 ? <Vazio icone="truck" texto="Nenhuma viagem lançada para este caminhão." /> : null}
      {linhas.map(({ v, a }) => a ? (
        <Cartao key={a.id} style={{ backgroundColor: cor.amareloClaro, gap: 2 }}>
          <View style={s.linha}>
            <Text style={[s.forte, { flex: 1 }]}>Ajuste: {comSinal(a.pontos)}</Text>
            <BotaoIcone icone="delete" rotulo="Desfazer ajuste" onPress={() => setApagar(a)} />
          </View>
          <Nota>{[dataFalada(a.data), a.motivo].filter(Boolean).join(' · ')}</Nota>
        </Cartao>
      ) : v ? (
        <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`Editar viagem de ${dataFalada(v.data)}`}
          onPress={() => router.push({ pathname: '/lancar/[id]', params: { id, lancamento: v.id } })}>
          <Cartao style={{ gap: 4 }}>
            <View style={s.linha}>
              <Text style={[s.forte, { flex: 1 }]}>{dataFalada(v.data)}</Text>
              {porPontos ? <Text style={[s.forte, { color: cor.verde }]}>{mostrar(v.pontos)}</Text> : null}
            </View>
            {v.destino ? <Text style={{ fontSize: 17, color: cor.tinta }}>{v.destino}</Text> : null}
            {v.conferir ? <Text style={{ fontSize: 15, fontWeight: '700', color: '#8A5A00' }}>Informada pelo motorista, falta conferir</Text> : null}
            {v.manual ? <Nota>Pontos escritos à mão</Nota>
              : v.detalhe.length ? <Nota>{v.detalhe.map((d) => `${d.fator}: ${d.entrada} (${mostrar(d.valor)})`).join(' · ')}</Nota> : null}
            <Nota>{[motoristas.find((m) => m.id === v.motoristaId)?.nome, v.obs].filter(Boolean).join(' · ') || 'Sem motorista'}</Nota>
          </Cartao>
        </Pressable>
      ) : null)}
      <MudarPontos aberta={mudando} caminhaoId={id} nome={caminhao.nome} atual={placar?.pontos ?? 0} media={media} onFechar={() => setMudando(false)} onMudou={recarregar} />
      <Janela aberta={!!apagar} titulo="Desfazer este ajuste?" onFechar={() => setApagar(null)}>
        <Nota>O caminhão volta a ter os pontos de antes dele.</Nota>
        <Botao tipo="perigo" texto="Desfazer" onPress={async () => { await apagarAjuste(db, apagar!.id); setApagar(null); await recarregar(); }} />
        <Botao tipo="claro" texto="Cancelar" onPress={() => setApagar(null)} />
      </Janela>
    </Tela>
  );
}

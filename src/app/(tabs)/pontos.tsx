import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Botao, cor, Nota, s, Tela, Vazio } from '@/componentes/ui';
import { compartilharTexto } from '@/lib/backup';
import { carregarPlacar } from '@/lib/banco';
import { dataFalada, hoje } from '@/lib/datas';
import { nomePeriodo } from '@/lib/escala';
import { mostrar } from '@/lib/numeros';
import { useDados } from '@/lib/usar-dados';

export default function Pontos() {
  const router = useRouter();
  const { dados } = useDados(carregarPlacar);
  const [copiado, setCopiado] = useState(false);
  if (!dados) return <Tela>{null}</Tela>;
  const { regras, ordem } = dados;
  if (ordem.length === 0) return <Tela><Vazio icone="scale-balance" texto="O placar aparece aqui quando houver caminhões e viagens lançadas." /></Tela>;

  const porPontos = regras.fatores.some((f) => f.ativo);
  const porDia = porPontos && regras.periodo === 'dia';
  const viagens = (n: number) => `${n === 1 ? '1 viagem' : `${n} viagens`}${porDia ? ' no mês' : ''}`;
  const nota = (p: (typeof ordem)[number]) => (porPontos ? p.pontos : p.viagens);
  const lista = [...ordem].sort((a, b) => nota(b) - nota(a));
  const maior = Math.max(...lista.map(nota), 1);
  const media = lista.reduce((t, p) => t + nota(p), 0) / lista.length;
  const unidade = (n: number) => (porPontos ? `${mostrar(n)} pontos` : n === 1 ? '1 viagem' : `${n} viagens`);
  const contraMedia = (n: number) => {
    const d = n - media;
    if (Math.abs(d) < (porPontos ? 0.5 : 0.05)) return 'na média';
    return `${mostrar(Math.abs(d), porPontos ? 0 : 1)} ${d > 0 ? 'acima' : 'abaixo'} da média`;
  };
  async function compartilhar() {
    const linhas = lista.map((p) => `${p.caminhao.nome}: ${unidade(nota(p))}${porPontos ? ` em ${viagens(p.viagens)}` : ''}`);
    await compartilharTexto([`*Placar: ${nomePeriodo(regras.periodo, porPontos)}*`, `Até ${dataFalada(hoje())}`, '', ...linhas, '', `Média: ${mostrar(media, porPontos ? 0 : 1)}`].join('\n'));
    if (Platform.OS === 'web') setCopiado(true);
  }
  return (
    <Tela rodape={<Botao icone="share-variant" texto={copiado ? 'Texto copiado' : 'Enviar placar'} onPress={() => compartilhar()} />}>
      <Text style={e.periodo}>Placar {nomePeriodo(regras.periodo, porPontos)}</Text>
      <Nota>Média da frota: {mostrar(media, porPontos ? 0 : 1)}. O risco escuro na barra marca essa média. Toque num caminhão para ver as viagens{porPontos ? ' ou mudar os pontos' : ''}.</Nota>
      {porDia ? <Nota>Todo dia o menor volta a zero e os outros descontam o mesmo tanto.</Nota> : null}
      {lista.map((p) => (
        <Pressable key={p.caminhao.id} accessibilityRole="button" accessibilityLabel={`Histórico de ${p.caminhao.nome}`}
          onPress={() => router.push({ pathname: '/historico/[id]', params: { id: p.caminhao.id } })}
          style={({ pressed }) => [e.item, pressed && { opacity: 0.6 }]}>
          <View style={s.linha}>
            <Text style={[s.forte, { flex: 1 }]}>{p.caminhao.nome}</Text>
            <Text style={e.valor}>{mostrar(nota(p))}</Text>
          </View>
          <View style={e.trilho}>
            <View style={[e.barra, { width: `${Math.max(0, nota(p) / maior) * 100}%` }]} />
            <View style={[e.media, { left: `${Math.max(0, media / maior) * 100}%` }]} />
          </View>
          <Nota>{porPontos ? `${viagens(p.viagens)}, ` : ''}{contraMedia(nota(p))}{p.ajuste ? `, ajuste de ${p.ajuste > 0 ? '+' : ''}${mostrar(p.ajuste)}` : ''}</Nota>
          {porDia && p.virada && p.virada.antes !== p.virada.depois ? <Nota>Fechou ontem com {mostrar(p.virada.antes)}, virou {mostrar(p.virada.depois)}</Nota> : null}
        </Pressable>
      ))}
    </Tela>
  );
}

const e = StyleSheet.create({
  periodo: { fontSize: 22, fontWeight: '700', color: cor.tinta },
  item: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: cor.papel, borderWidth: 1, borderColor: cor.linha },
  valor: { fontSize: 22, fontWeight: '800', color: cor.tinta, fontVariant: ['tabular-nums'] },
  trilho: { height: 14, borderRadius: 4, backgroundColor: cor.verdeClaro },
  barra: { height: 14, borderRadius: 4, backgroundColor: cor.verde },
  media: { position: 'absolute', top: -3, width: 3, height: 20, marginLeft: -1.5, backgroundColor: cor.tinta },
});

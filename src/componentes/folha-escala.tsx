import type { ComponentRef, RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { cor } from '@/componentes/ui';
import { caminhoes, type Relatorio } from '@/lib/relatorio';

/** O que vira imagem. Letra de tamanho fixo: a do celular de quem envia não pode desmontar a folha de quem recebe. */
export function FolhaEscala({ r, folha }: { r: Relatorio; folha: RefObject<ComponentRef<typeof View> | null> }) {
  return (
    <View ref={folha} collapsable={false} style={e.folha}>
      <View style={e.topo}>
        <Text allowFontScaling={false} style={e.empresa}>{r.empresa}</Text>
        <Text allowFontScaling={false} style={e.data}>{r.data}</Text>
      </View>
      {r.turmas.map((t) => (
        <View key={t.hora}>
          <View style={e.turma}>
            <Text allowFontScaling={false} style={e.hora}>{t.hora}</Text>
            <Text allowFontScaling={false} style={e.quantos}>{caminhoes(t.linhas.length)}</Text>
          </View>
          {t.linhas.map((l, n) => (
            <View key={l.pos} style={[e.linha, n % 2 === 1 && { backgroundColor: cor.fundo }]}>
              <Text allowFontScaling={false} style={e.pos}>{l.pos}</Text>
              <View style={{ flex: 1 }}>
                <Text allowFontScaling={false} style={e.caminhao}>{l.caminhao}</Text>
                {l.motorista || l.pontos ? <Text allowFontScaling={false} style={e.sub}>{[l.motorista, l.pontos].filter(Boolean).join(' · ')}</Text> : null}
                {l.recado ? <Text allowFontScaling={false} style={e.recado}>{l.recado}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      ))}
      {r.turmas.length + r.chegada.length === 0 ? <Text allowFontScaling={false} style={[e.sub, { padding: 16 }]}>Nenhum horário definido ainda.</Text> : null}
      {r.chegada.length ? (
        <View>
          <View style={e.turma}><Text allowFontScaling={false} style={e.quantos}>Por ordem de chegada</Text></View>
          {r.chegada.map((c, n) => (
            <View key={`${c}-${n}`} style={[e.linha, n % 2 === 1 && { backgroundColor: cor.fundo }]}>
              <Text allowFontScaling={false} style={e.pos}>{n + 1}</Text>
              <Text allowFontScaling={false} style={e.caminhao}>{c}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {r.semHora.length ? (
        <View style={e.parados}>
          <Text allowFontScaling={false} style={e.sub}><Text style={{ fontWeight: '700', color: cor.tinta }}>Ainda sem horário: </Text>{r.semHora.join(', ')}</Text>
        </View>
      ) : null}
      {r.parados.length ? (
        <View style={e.parados}>
          <Text allowFontScaling={false} style={e.sub}><Text style={{ fontWeight: '700', color: cor.tinta }}>Parados neste dia: </Text>{r.parados.join(', ')}</Text>
        </View>
      ) : null}
    </View>
  );
}

const e = StyleSheet.create({
  folha: { backgroundColor: cor.papel, width: '100%', maxWidth: 440, alignSelf: 'center' },
  topo: { backgroundColor: cor.verde, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  empresa: { fontSize: 21, fontWeight: '800', color: '#FFFFFF' },
  data: { fontSize: 16, color: '#FFFFFF' },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 7, minHeight: 46 },
  pos: { fontSize: 20, fontWeight: '800', color: cor.verde, minWidth: 28, fontVariant: ['tabular-nums'] },
  caminhao: { fontSize: 17, fontWeight: '700', color: cor.tinta },
  sub: { fontSize: 14, lineHeight: 19, color: cor.suave },
  recado: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: cor.verde },
  turma: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: cor.verdeClaro },
  quantos: { fontSize: 16, fontWeight: '600', color: cor.verde },
  hora: { fontSize: 24, fontWeight: '800', color: cor.verde, fontVariant: ['tabular-nums'] },
  parados: { borderTopWidth: 1, borderColor: cor.linha, paddingHorizontal: 16, paddingVertical: 12 },
});

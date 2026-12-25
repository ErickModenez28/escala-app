import { useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Botao, cor, Icon, Nota, Tela, Vazio } from '@/componentes/ui';
import { carregarPlacar, lerPreferencia } from '@/lib/banco';
import { hoje } from '@/lib/datas';
import { useDados } from '@/lib/usar-dados';

async function carregar(db: SQLiteDatabase) {
  const { caminhoes, motoristas, lancamentos } = await carregarPlacar(db);
  // Quem sincroniza com a nuvem já está protegido.
  const datas = [await lerPreferencia(db, 'ultimoBackup'), await lerPreferencia(db, 'ultimaSinc')].filter((x) => x !== null).sort();
  const ultimo = datas.at(-1);
  const dias = ultimo ? (Date.now() - new Date(ultimo).getTime()) / 86400000 : Infinity;
  return {
    caminhoes: caminhoes.filter((c) => c.ativo), motoristas,
    deHoje: lancamentos.filter((l) => l.data === hoje()),
    pedirBackup: lancamentos.length >= 5 && dias > 7,
  };
}

export default function Lancar() {
  const router = useRouter();
  const { dados } = useDados(carregar);
  if (!dados) return <Tela>{null}</Tela>;
  if (dados.caminhoes.length === 0)
    return (
      <Tela>
        <Vazio icone="truck" texto="Comece cadastrando os caminhões que entram na escala.">
          <Botao texto="Cadastrar caminhões" icone="plus" onPress={() => router.push('/cadastros/caminhoes')} />
        </Vazio>
      </Tela>
    );
  return (
    <Tela>
      {dados.pedirBackup ? (
        <Pressable accessibilityRole="button" style={e.aviso} onPress={() => router.push('/ajustes')}>
          <Icon name="alert" size={24} color={cor.tinta} />
          <Text style={e.avisoTexto}>Faz mais de uma semana sem backup. Toque para guardar uma cópia.</Text>
        </Pressable>
      ) : null}
      <Nota>Qual caminhão carregou?</Nota>
      <View style={e.grade}>
        {dados.caminhoes.map((c) => {
          const n = dados.deHoje.filter((l) => l.caminhaoId === c.id).length;
          const m = dados.motoristas.find((x) => x.id === c.motoristaId);
          return (
            <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/lancar/[id]', params: { id: c.id } })}
              style={({ pressed }) => [e.caminhao, n > 0 && e.feito, pressed && { opacity: 0.6 }]}>
              <Text style={e.nome} numberOfLines={2}>{c.nome}</Text>
              {m ? <Text style={e.sub} numberOfLines={1}>{m.nome}</Text> : null}
              {n > 0 ? (
                <View style={e.selo}>
                  <Icon name="check-bold" size={16} color={cor.verde} />
                  <Text style={e.seloTexto}>{n === 1 ? '1 viagem hoje' : `${n} viagens hoje`}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </Tela>
  );
}

const e = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  caminhao: { flexBasis: '47%', flexGrow: 1, minHeight: 92, borderRadius: 12, padding: 14, gap: 4, justifyContent: 'center', backgroundColor: cor.papel, borderWidth: 1.5, borderColor: cor.linha },
  feito: { backgroundColor: cor.verdeClaro, borderColor: cor.verde },
  nome: { fontSize: 20, fontWeight: '700', color: cor.tinta },
  sub: { fontSize: 15, color: cor.suave },
  selo: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  seloTexto: { fontSize: 14, fontWeight: '600', color: cor.verde },
  aviso: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 12, backgroundColor: cor.amareloClaro, borderWidth: 1, borderColor: cor.amarelo },
  avisoTexto: { flex: 1, fontSize: 16, lineHeight: 22, color: cor.tinta },
});

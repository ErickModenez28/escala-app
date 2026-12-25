import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Botao, Cartao, cor, Icon, Nota, s, Tela, Vazio } from '@/componentes/ui';
import { carregarPlacar, conferirLancamentos } from '@/lib/banco';
import { dataFalada } from '@/lib/datas';
import type { Lancamento } from '@/lib/escala';
import { mostrar } from '@/lib/numeros';
import { useDados } from '@/lib/usar-dados';

/** O que os motoristas informaram. O dono aprova, muda ou apaga. */
export default function Conferir() {
  const router = useRouter();
  const { db, dados, recarregar } = useDados(carregarPlacar);
  if (!dados) return <Tela>{null}</Tela>;
  const { caminhoes, motoristas, regras } = dados;
  const lista = dados.lancamentos.filter((l) => l.conferir);
  const porPontos = regras.fatores.some((f) => f.ativo);
  // Falta dado para a conta: não dá para aprovar de passagem, senão a viagem fica valendo zero.
  const incompleta = (v: Lancamento) => porPontos && !v.pontos && !v.manual;
  const prontas = lista.filter((v) => !incompleta(v));
  const cargas = regras.fatores.find((f) => f.id === 'carga');
  const abrir = (v: Lancamento) => router.push({ pathname: '/lancar/[id]', params: { id: v.caminhaoId, lancamento: v.id } });
  const aprovar = async (ids: string[]) => { await conferirLancamentos(db, ids); await recarregar(); };
  return (
    <Tela rodape={prontas.length > 1 ? <Botao icone="check-all" texto={prontas.length === lista.length ? `Está tudo certo (${lista.length})` : `Aprovar as ${prontas.length} completas`} onPress={() => aprovar(prontas.map((l) => l.id))} /> : undefined}>
      {lista.length === 0 ? <Vazio icone="check-all" texto="Tudo conferido." /> : <Nota>Já contam no placar. Toque numa viagem para mudar ou apagar.</Nota>}
      {lista.map((v) => {
        const { km, peso } = v.valores;
        const carga = cargas?.tipo === 'lista' ? cargas.opcoes.find((o) => o.id === v.valores.carga)?.nome : undefined;
        const outra = dados.lancamentos.some((o) => o.id !== v.id && o.caminhaoId === v.caminhaoId && o.data === v.data);
        const nome = caminhoes.find((c) => c.id === v.caminhaoId)?.nome ?? 'Caminhão';
        return (
          <Cartao key={v.id}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Mudar viagem de ${nome}`} style={{ gap: 4 }} onPress={() => abrir(v)}>
              <View style={s.linha}>
                <Text style={[s.forte, { flex: 1 }]}>{nome}</Text>
                {porPontos ? <Text style={[s.forte, { color: cor.verde }]}>{mostrar(v.pontos)}</Text> : null}
                <Icon name="pencil" size={20} color={cor.verde} />
              </View>
              <Nota>{[motoristas.find((m) => m.id === v.motoristaId)?.nome, dataFalada(v.data)].filter(Boolean).join(' · ')}</Nota>
              <Text style={{ fontSize: 17, lineHeight: 24, color: cor.tinta }}>
                {[v.destino, carga, typeof km === 'number' && `${mostrar(km)} km`, typeof peso === 'number' && `${mostrar(peso / 1000, 3)} t`].filter(Boolean).join(' · ')}
              </Text>
              {v.obs ? <Nota>{v.obs}</Nota> : null}
              {outra ? <Text style={{ fontSize: 15, fontWeight: '700', color: '#8A5A00' }}>Este caminhão já tem outra viagem neste dia. Confira se não é a mesma.</Text> : null}
              {incompleta(v) ? <Nota erro>Sem pontos: falta algum dado.</Nota> : null}
            </Pressable>
            {incompleta(v) ? <Botao tipo="claro" icone="pencil" texto="Completar" onPress={() => abrir(v)} /> : <Botao tipo="claro" icone="check-bold" texto="Está certo" onPress={() => aprovar([v.id])} />}
          </Cartao>
        );
      })}
    </Tela>
  );
}

import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CodigoMotorista } from '@/componentes/codigo-motorista';
import { Botao, Cartao, cor, Icon, Nota, Tela } from '@/componentes/ui';
import { escolherInicio } from '@/lib/nuvem';

export default function Entrada() {
  const db = useSQLiteContext();
  const [motorista, setMotorista] = useState(false);
  return (
    <Tela>
      <View style={e.topo}>
        <Icon name="truck-fast" size={64} color={cor.verde} />
        <Text accessibilityRole="header" style={e.titulo}>{motorista ? 'Entrar como motorista' : 'Como você vai usar?'}</Text>
      </View>
      {motorista ? (
        <>
          <Cartao><CodigoMotorista /></Cartao>
          <Botao tipo="claro" texto="Voltar" onPress={() => setMotorista(false)} />
        </>
      ) : (
        <>
          <Botao icone="account-hard-hat" texto="Sou motorista" onPress={() => setMotorista(true)} />
          <Nota>Você recebeu um código para informar as suas viagens.</Nota>
          <Botao tipo="claro" icone="clipboard-list" texto="Eu monto a escala" onPress={() => escolherInicio(db, 'gestao')} />
          <Nota>Você cadastra os caminhões, vê os pontos e define quem carrega.</Nota>
        </>
      )}
    </Tela>
  );
}

const e = StyleSheet.create({
  topo: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  titulo: { fontSize: 26, fontWeight: '800', color: cor.tinta, textAlign: 'center' },
});

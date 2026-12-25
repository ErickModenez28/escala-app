import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cor, Icon, s } from '@/componentes/ui';

export function LinhaCadastro({ nome, sub, ativo, onPress }: { nome: string; sub?: string; ativo: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${nome}`} onPress={onPress}
      style={({ pressed }) => [e.linha, !ativo && { backgroundColor: cor.fundo }, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[s.forte, !ativo && { color: cor.suave }]}>{nome}</Text>
        <Text style={s.nota}>{[ativo ? '' : 'Desativado', sub].filter(Boolean).join(' · ')}</Text>
      </View>
      <Icon name="pencil" size={22} color={cor.verde} />
    </Pressable>
  );
}

const e = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 68, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: cor.papel, borderWidth: 1, borderColor: cor.linha },
});

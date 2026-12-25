import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { lerNumero, paraCampo } from '@/lib/numeros';

export const cor = {
  fundo: '#F2F4F1', papel: '#FFFFFF', tinta: '#16211B', suave: '#56635B', linha: '#D5DBD6',
  verde: '#0F5C3A', verdeClaro: '#E0EFE6', amarelo: '#F5B700', amareloClaro: '#FFF3CC', perigo: '#A32116',
};
export type Icone = ComponentProps<typeof MaterialCommunityIcons>['name'];
export const Icon = MaterialCommunityIcons;

export function Tela({ children, rodape }: { children: ReactNode; rodape?: ReactNode }) {
  const topo = useHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={topo} style={s.tela}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.conteudo, { paddingBottom: rodape ? 24 : 24 + bottom }]}>
        {children}
      </ScrollView>
      {rodape ? <View style={[s.rodape, { paddingBottom: 12 + bottom }]}><View style={s.miolo}>{rodape}</View></View> : null}
    </KeyboardAvoidingView>
  );
}

export function Titulo({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={s.titulo}>{children}</Text>;
}
export function Nota({ children, erro }: { children: ReactNode; erro?: boolean }) {
  return <Text style={[s.nota, erro && { color: cor.perigo, fontWeight: '600' }]}>{children}</Text>;
}
export function Cartao({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.cartao, style]}>{children}</View>;
}

/** Ignora toques repetidos enquanto a ação anterior não termina, para nada ser gravado em dobro. */
function useUmPorVez(acao: () => unknown) {
  const ocupado = useRef(false);
  return () => {
    if (ocupado.current) return;
    const r = acao();
    if (!(r instanceof Promise)) return;
    ocupado.current = true;
    void r.finally(() => { ocupado.current = false; });
  };
}

export function Botao({ texto, onPress, tipo = 'cheio', icone, inativo }: {
  texto: string; onPress: () => unknown; tipo?: 'cheio' | 'claro' | 'perigo'; icone?: Icone; inativo?: boolean;
}) {
  const tocar = useUmPorVez(onPress);
  const frente = tipo === 'cheio' ? '#FFFFFF' : tipo === 'perigo' ? cor.perigo : cor.verde;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: inativo }} disabled={inativo} onPress={tocar}
      style={({ pressed }) => [s.botao, tipo === 'cheio' ? s.cheio : s.claro, tipo === 'perigo' && { borderColor: cor.perigo }, (pressed || inativo) && { opacity: 0.5 }]}>
      {icone ? <Icon name={icone} size={22} color={frente} /> : null}
      <Text style={[s.botaoTexto, { color: frente }]}>{texto}</Text>
    </Pressable>
  );
}

export function BotaoIcone({ icone, rotulo, onPress, inativo, corIcone = cor.tinta }: {
  icone: Icone; rotulo: string; onPress: () => unknown; inativo?: boolean; corIcone?: string;
}) {
  const tocar = useUmPorVez(onPress);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={rotulo} disabled={inativo} onPress={tocar}
      style={({ pressed }) => [s.botaoIcone, (pressed || inativo) && { opacity: 0.3 }]}>
      <Icon name={icone} size={26} color={corIcone} />
    </Pressable>
  );
}

export function Chip({ texto, ativo, onPress, icone }: { texto: string; ativo?: boolean; onPress: () => void; icone?: Icone }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!ativo }} onPress={onPress}
      style={({ pressed }) => [s.chip, ativo && s.chipAtivo, pressed && { opacity: 0.6 }]}>
      {icone ? <Icon name={icone} size={18} color={ativo ? '#FFFFFF' : cor.verde} /> : null}
      <Text style={[s.chipTexto, ativo && { color: '#FFFFFF' }]}>{texto}</Text>
    </Pressable>
  );
}
export function Chips({ children }: { children: ReactNode }) {
  return <View style={s.chips}>{children}</View>;
}

/** Escolha única entre poucas opções. */
export function Opcoes<T extends string | number>({ valor, opcoes, onChange }: {
  valor: T; opcoes: { valor: T; texto: string }[]; onChange: (v: T) => void;
}) {
  return (
    <Chips>
      {opcoes.map((o) => <Chip key={String(o.valor)} texto={o.texto} ativo={o.valor === valor} onPress={() => onChange(o.valor)} />)}
    </Chips>
  );
}

export function Campo({ rotulo, style, ...p }: TextInputProps & { rotulo: string }) {
  return (
    <View style={s.campoBloco}>
      <Text style={s.rotulo}>{rotulo}</Text>
      <TextInput accessibilityLabel={rotulo} placeholderTextColor="#7B867F" {...p} style={[s.campo, style]} />
    </View>
  );
}

/** Campo numérico que aceita vírgula. Entrega NaN enquanto estiver vazio ou inválido. */
export function CampoNumero({ rotulo, valor, onChange, sufixo }: {
  rotulo: string; valor: number; onChange: (n: number) => void; sufixo?: string;
}) {
  const [texto, setTexto] = useState(paraCampo(valor));
  return (
    <Campo rotulo={sufixo ? `${rotulo} (${sufixo})` : rotulo} value={texto} keyboardType="decimal-pad" selectTextOnFocus
      onChangeText={(t) => { setTexto(t); onChange(lerNumero(t)); }} />
  );
}

export function Marcar({ texto, explica, valor, onChange }: { texto: string; explica?: string; valor: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: valor }} accessibilityLabel={texto} onPress={() => onChange(!valor)} style={s.marcar}>
      <Icon name={valor ? 'checkbox-marked' : 'checkbox-blank-outline'} size={28} color={valor ? cor.verde : cor.suave} />
      <View style={{ flex: 1 }}>
        <Text style={s.marcarTexto}>{texto}</Text>
        {explica ? <Nota>{explica}</Nota> : null}
      </View>
    </Pressable>
  );
}

export function Janela({ aberta, titulo, onFechar, children }: { aberta: boolean; titulo: string; onFechar: () => void; children: ReactNode }) {
  return (
    <Modal visible={aberta} transparent animationType="fade" onRequestClose={onFechar} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={s.fundoJanela}>
        {/* Enquanto some da tela, não aceita mais toque. */}
        <View style={[s.janela, { pointerEvents: aberta ? 'auto' : 'none' }]} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, padding: 20 }}>
            <Text accessibilityRole="header" style={s.janelaTitulo}>{titulo}</Text>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Vazio({ icone, texto, children }: { icone: Icone; texto: string; children?: ReactNode }) {
  return (
    <View style={s.vazio}>
      <Icon name={icone} size={56} color={cor.verde} />
      <Text style={s.vazioTexto}>{texto}</Text>
      {children}
    </View>
  );
}

export const s = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cor.fundo },
  conteudo: { padding: 16, gap: 12, width: '100%', maxWidth: 640, alignSelf: 'center' },
  miolo: { width: '100%', maxWidth: 608, alignSelf: 'center', gap: 10 },
  rodape: { paddingHorizontal: 16, paddingTop: 12, backgroundColor: cor.papel, borderTopWidth: 1, borderColor: cor.linha },
  titulo: { fontSize: 20, fontWeight: '700', color: cor.tinta, marginTop: 10 },
  nota: { fontSize: 15, lineHeight: 21, color: cor.suave },
  cartao: { backgroundColor: cor.papel, borderRadius: 12, padding: 14, gap: 12, borderWidth: 1, borderColor: cor.linha },
  botao: { minHeight: 54, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  cheio: { backgroundColor: cor.verde },
  claro: { backgroundColor: cor.papel, borderWidth: 1.5, borderColor: cor.verde },
  botaoTexto: { fontSize: 18, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  botaoIcone: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, backgroundColor: cor.verdeClaro, maxWidth: '100%' },
  chipAtivo: { backgroundColor: cor.verde },
  chipTexto: { fontSize: 17, fontWeight: '600', color: cor.verde, flexShrink: 1 },
  campoBloco: { gap: 6, flexGrow: 1 },
  rotulo: { fontSize: 15, fontWeight: '600', color: cor.suave },
  campo: { minHeight: 54, borderRadius: 10, borderWidth: 1.5, borderColor: '#A9B4AC', backgroundColor: cor.papel, paddingHorizontal: 14, fontSize: 20, color: cor.tinta },
  marcar: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 48 },
  marcarTexto: { fontSize: 17, color: cor.tinta, fontWeight: '600' },
  fundoJanela: { flex: 1, backgroundColor: 'rgba(12,22,16,0.55)', justifyContent: 'center', padding: 16 },
  janela: { backgroundColor: cor.papel, borderRadius: 16, maxHeight: '92%', width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden' },
  janelaTitulo: { fontSize: 22, fontWeight: '700', color: cor.tinta },
  vazio: { alignItems: 'center', gap: 14, paddingVertical: 48, paddingHorizontal: 12 },
  vazioTexto: { fontSize: 18, lineHeight: 26, color: cor.tinta, textAlign: 'center' },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  forte: { fontSize: 19, fontWeight: '700', color: cor.tinta },
});

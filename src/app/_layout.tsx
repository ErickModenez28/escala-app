import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Botao, cor } from '@/componentes/ui';
import { Sincronizador } from '@/componentes/sincronizador';
import { aoMudar, prepararBanco } from '@/lib/banco';
import { lerModo, type Modo } from '@/lib/nuvem';

export default function Layout() {
  return (
    <SQLiteProvider databaseName="escala.db" onInit={prepararBanco}>
      <StatusBar style="light" />
      <Sincronizador />
      <Telas />
    </SQLiteProvider>
  );
}

/** Cada pessoa só tem as telas dela: o motorista não chega na escala, nos pontos nem nos cadastros. */
function Telas() {
  const db = useSQLiteContext();
  const [modo, setModo] = useState<Modo | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  useEffect(() => {
    const ver = () => lerModo(db).then(setModo, setErro);
    void ver();
    return aoMudar((origem) => { if (origem === 'nuvem') void ver(); });
  }, [db]);
  if (erro) throw erro;
  if (!modo) return null;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: cor.verde }, headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontSize: 20, fontWeight: '700' }, contentStyle: { backgroundColor: cor.fundo },
      }}>
      <Stack.Protected guard={modo === 'novo'}>
        <Stack.Screen name="entrada" options={{ title: 'Escala' }} />
      </Stack.Protected>
      <Stack.Protected guard={modo === 'motorista'}>
        <Stack.Screen name="motorista" options={{ title: 'Minhas viagens' }} />
      </Stack.Protected>
      <Stack.Protected guard={modo === 'gestao'}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="conferir" options={{ title: 'Conferir viagens' }} />
        <Stack.Screen name="enviar/[data]" options={{ title: 'Enviar escala' }} />
        <Stack.Screen name="historico/[id]" options={{ title: 'Histórico' }} />
        <Stack.Screen name="conta" options={{ title: 'Conta e celulares' }} />
        <Stack.Screen name="regras" options={{ title: 'Regras' }} />
        <Stack.Screen name="cadastros/caminhoes" options={{ title: 'Caminhões' }} />
        <Stack.Screen name="cadastros/motoristas" options={{ title: 'Motoristas' }} />
        <Stack.Screen name="cadastros/cargas" options={{ title: 'Cargas' }} />
      </Stack.Protected>
      <Stack.Protected guard={modo !== 'novo'}>
        <Stack.Screen name="lancar/[id]" options={{ title: modo === 'motorista' ? 'Informar viagem' : 'Lançar viagem' }} />
      </Stack.Protected>
    </Stack>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 16, padding: 24, backgroundColor: cor.fundo }}>
      <Text style={{ fontSize: 24, fontWeight: '800', color: cor.tinta }}>Algo deu errado</Text>
      <Text style={{ fontSize: 17, lineHeight: 24, color: cor.tinta }}>Seus dados continuam guardados. Tente de novo. Se repetir, mande uma foto desta tela para quem cuida do app.</Text>
      <Text selectable style={{ fontSize: 14, color: cor.suave }}>{error.message}</Text>
      <Botao texto="Tentar de novo" onPress={() => retry()} />
    </View>
  );
}

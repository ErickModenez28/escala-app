import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';

import { Botao, cor } from '@/componentes/ui';
import { prepararBanco } from '@/lib/banco';
import { Sincronizador } from '@/componentes/sincronizador';

export default function Layout() {
  return (
    <SQLiteProvider databaseName="escala.db" onInit={prepararBanco}>
      <StatusBar style="light" />
      <Sincronizador />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: cor.verde }, headerTintColor: '#FFFFFF',
          headerTitleStyle: { fontSize: 20, fontWeight: '700' }, contentStyle: { backgroundColor: cor.fundo },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="lancar/[id]" options={{ title: 'Lançar viagem' }} />
        <Stack.Screen name="historico/[id]" options={{ title: 'Histórico' }} />
        <Stack.Screen name="conta" options={{ title: 'Conta e celulares' }} />
        <Stack.Screen name="regras" options={{ title: 'Regras' }} />
        <Stack.Screen name="cadastros/caminhoes" options={{ title: 'Caminhões' }} />
        <Stack.Screen name="cadastros/motoristas" options={{ title: 'Motoristas' }} />
        <Stack.Screen name="cadastros/cargas" options={{ title: 'Cargas' }} />
      </Stack>
    </SQLiteProvider>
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

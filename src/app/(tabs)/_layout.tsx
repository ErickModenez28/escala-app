import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cor, Icon, type Icone } from '@/componentes/ui';

const icone = (name: Icone) =>
  function IconeAba({ color }: { color: ColorValue }) {
    return <Icon name={name} size={28} color={color as string} />;
  };

export default function Abas() {
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: cor.verde }, headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontSize: 22, fontWeight: '700' },
        tabBarActiveTintColor: cor.verde, tabBarInactiveTintColor: cor.suave,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' }, tabBarHideOnKeyboard: true,
        tabBarStyle: { height: 66 + bottom, paddingTop: 6 },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Lançar', tabBarIcon: icone('truck-plus') }} />
      <Tabs.Screen name="escala" options={{ title: 'Escala', tabBarIcon: icone('format-list-numbered') }} />
      <Tabs.Screen name="pontos" options={{ title: 'Pontos', tabBarIcon: icone('scale-balance') }} />
      <Tabs.Screen name="ajustes" options={{ title: 'Ajustes', tabBarIcon: icone('cog') }} />
    </Tabs>
  );
}

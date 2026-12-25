import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { aoMudar } from '@/lib/banco';
import { API_URL, sincronizar } from '@/lib/nuvem';

/** Sincroniza ao abrir, ao voltar para o app, logo depois de cada mudança e de minuto em minuto. */
export function Sincronizador() {
  const db = useSQLiteContext();
  useEffect(() => {
    if (!API_URL) return;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const agora = () => { if (AppState.currentState !== 'background') void sincronizar(db); };
    agora();
    const minuto = setInterval(agora, 60_000);
    const estado = AppState.addEventListener('change', (s) => { if (s === 'active') agora(); });
    const parar = aoMudar((origem) => {
      if (origem !== 'aqui') return;
      clearTimeout(espera);
      espera = setTimeout(agora, 1500);
    });
    return () => { clearTimeout(espera); clearInterval(minuto); estado.remove(); parar(); };
  }, [db]);
  return null;
}

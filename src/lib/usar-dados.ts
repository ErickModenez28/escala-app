import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { aoMudar } from './banco';

/** Carrega do banco toda vez que a tela aparece. `carregar` precisa ser estável. */
export function useDados<T>(carregar: (db: SQLiteDatabase) => Promise<T>) {
  const db = useSQLiteContext();
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const recarregar = useCallback(async () => {
    try {
      setDados(await carregar(db));
    } catch (e) {
      setErro(e);
    }
  }, [carregar, db]);
  // Banco com problema mostra a tela de erro, em vez de uma tela vazia sem explicação.
  if (erro) throw erro;
  useFocusEffect(useCallback(() => {
    void recarregar();
    // Chegou coisa de outro celular: atualiza a tela que está aberta.
    return aoMudar((origem) => { if (origem === 'nuvem') void recarregar(); });
  }, [recarregar]));
  return { db, dados, recarregar };
}

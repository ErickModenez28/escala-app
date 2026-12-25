import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';

import { Botao, Campo, Nota } from '@/componentes/ui';
import { adotarConta, entrarMotorista, sincronizar } from '@/lib/nuvem';

/** O motorista entra só com o código que recebeu: sem e-mail nem senha. */
export function CodigoMotorista() {
  const db = useSQLiteContext();
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function entrar() {
    setOcupado(true);
    setErro('');
    try {
      await adotarConta(db, await entrarMotorista(codigo.trim()), 'descartar');
      void sincronizar(db);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  }
  return (
    <>
      <Campo rotulo="Código que você recebeu" value={codigo} onChangeText={setCodigo} autoCapitalize="characters" autoCorrect={false}
        placeholder="ABCD-2345" style={{ fontSize: 26, fontWeight: '700', letterSpacing: 2, textAlign: 'center' }} />
      {erro ? <Nota erro>{erro}</Nota> : null}
      <Botao texto={ocupado ? 'Aguarde...' : 'Entrar'} inativo={ocupado || codigo.trim().length < 8} onPress={() => entrar()} />
      <Nota>Não tem código? Peça para quem monta a escala.</Nota>
    </>
  );
}

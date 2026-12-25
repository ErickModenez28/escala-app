import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';

import { Botao, Janela, Nota } from '@/componentes/ui';
import { recalcularPeriodo } from '@/lib/banco';

/** Mudou a regra: vale só daqui para a frente ou refaz o período? Quem decide é o usuário. */
export function RecalcularOuNao({ aberta, onFechar }: { aberta: boolean; onFechar: () => void }) {
  const db = useSQLiteContext();
  const [resultado, setResultado] = useState('');
  function fechar() {
    setResultado('');
    onFechar();
  }
  async function refazer() {
    const { feitos, pulados } = await recalcularPeriodo(db);
    setResultado(
      `${feitos} ${feitos === 1 ? 'viagem recalculada' : 'viagens recalculadas'}.` +
      (pulados ? ` ${pulados} ficaram como estavam, porque falta alguma informação que a regra nova pede.` : ''));
  }
  return (
    <Janela aberta={aberta} titulo={resultado ? 'Pronto' : 'E as viagens já lançadas?'} onFechar={fechar}>
      {resultado ? (
        <>
          <Nota>{resultado}</Nota>
          <Botao texto="Fechar" onPress={fechar} />
        </>
      ) : (
        <>
          <Nota>A mudança já vale para as próximas viagens. Os pontos do período atual podem continuar como estão ou ser refeitos com o valor novo.</Nota>
          <Botao texto="Deixar como estão" onPress={fechar} />
          <Botao tipo="claro" texto="Refazer o período atual" onPress={() => refazer()} />
        </>
      )}
    </Janela>
  );
}

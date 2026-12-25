import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';

import { Botao, Campo, Janela, Nota, Opcoes } from '@/componentes/ui';
import { criarAjuste } from '@/lib/banco';
import { hoje } from '@/lib/datas';
import { lerNumero, mostrar, paraCampo } from '@/lib/numeros';

type Modo = 'definir' | 'somar' | 'tirar';

/** O dono muda o placar como quiser. Vira um ajuste no histórico, para depois saber o que foi mexido. */
export function MudarPontos({ aberta, caminhaoId, nome, atual, media, onFechar, onMudou }: {
  aberta: boolean; caminhaoId: string; nome: string; atual: number; media: number; onFechar: () => void; onMudou: () => Promise<void>;
}) {
  return (
    <Janela aberta={aberta} titulo={`Pontos: ${nome}`} onFechar={onFechar}>
      <Formulario {...{ caminhaoId, atual, media, onFechar, onMudou }} />
    </Janela>
  );
}

function Formulario({ caminhaoId, atual, media, onFechar, onMudou }: {
  caminhaoId: string; atual: number; media: number; onFechar: () => void; onMudou: () => Promise<void>;
}) {
  const db = useSQLiteContext();
  const [modo, setModo] = useState<Modo>('definir');
  const [texto, setTexto] = useState('');
  const [motivo, setMotivo] = useState('');
  const n = lerNumero(texto);
  const diferenca = modo === 'definir' ? Math.round((n - atual) * 100) / 100 : modo === 'somar' ? n : -n;
  const pronto = Number.isFinite(diferenca) && diferenca !== 0;
  async function salvar() {
    await criarAjuste(db, { caminhaoId, data: hoje(), pontos: diferenca, motivo });
    onFechar();
    await onMudou();
  }
  return (
    <>
      <Nota>Hoje está com {mostrar(atual)} pontos. A média da frota é {mostrar(media, 0)}.</Nota>
      <Opcoes<Modo> valor={modo} onChange={setModo} opcoes={[{ valor: 'definir', texto: 'Deixar com' }, { valor: 'somar', texto: 'Somar' }, { valor: 'tirar', texto: 'Tirar' }]} />
      <Campo rotulo="Pontos" value={texto} onChangeText={setTexto} keyboardType="decimal-pad" selectTextOnFocus />
      <Botao tipo="claro" texto={`Igualar à média (${mostrar(media, 0)})`} onPress={() => { setModo('definir'); setTexto(paraCampo(Math.round(media))); }} />
      <Campo rotulo="Motivo (se quiser)" value={motivo} onChangeText={setMotivo} maxLength={200} placeholder="Voltou de férias" />
      {pronto ? <Nota>De {mostrar(atual)} vai para {mostrar(atual + diferenca)}.</Nota> : null}
      <Botao texto="Salvar" inativo={!pronto} onPress={() => salvar()} />
      <Botao tipo="claro" texto="Cancelar" onPress={onFechar} />
    </>
  );
}

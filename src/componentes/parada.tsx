import { useState } from 'react';
import { Text, View } from 'react-native';

import { BotaoIcone, Campo, Chip, Chips, cor, Marcar, s } from '@/componentes/ui';
import { dataCurta, dataFalada, hoje, somarDias } from '@/lib/datas';
import type { Caminhao, Parada } from '@/lib/escala';

const MOTIVOS = ['Férias', 'Manutenção', 'Folga'];

export function descreverParada(c: Caminhao): string {
  const p = c.parada;
  if (!p || (p.ate && p.ate < hoje())) return '';
  const motivo = p.motivo || 'Parado';
  if (p.de > hoje()) return `${motivo} a partir de ${dataCurta(p.de)}`;
  return p.ate ? `${motivo} até ${dataCurta(p.ate)}` : `${motivo}, sem data para voltar`;
}

function Dia({ rotulo, data, min, onChange }: { rotulo: string; data: string; min?: string; onChange: (d: string) => void }) {
  return (
    <View>
      <Text style={s.rotulo}>{rotulo}</Text>
      <View style={s.linha}>
        <BotaoIcone icone="chevron-double-left" rotulo={`${rotulo}: uma semana antes`} inativo={!!min && somarDias(data, -7) < min} onPress={() => onChange(somarDias(data, -7))} />
        <BotaoIcone icone="chevron-left" rotulo={`${rotulo}: um dia antes`} inativo={!!min && data <= min} onPress={() => onChange(somarDias(data, -1))} />
        <Text style={{ flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: cor.tinta }}>{dataFalada(data)}</Text>
        <BotaoIcone icone="chevron-right" rotulo={`${rotulo}: um dia depois`} onPress={() => onChange(somarDias(data, 1))} />
        <BotaoIcone icone="chevron-double-right" rotulo={`${rotulo}: uma semana depois`} onPress={() => onChange(somarDias(data, 7))} />
      </View>
    </View>
  );
}

/** Férias, manutenção ou qualquer outro motivo para o caminhão ficar fora da escala por um tempo. */
export function EditarParada({ parada, onChange }: { parada: Parada | null; onChange: (p: Parada | null) => void }) {
  const [outro, setOutro] = useState(!!parada?.motivo && !MOTIVOS.includes(parada.motivo));
  return (
    <>
      <Marcar texto="Fora da escala por um tempo" explica="Férias, manutenção ou outro motivo" valor={!!parada}
        onChange={(sim) => onChange(sim ? { de: hoje(), ate: somarDias(hoje(), 7), motivo: 'Férias' } : null)} />
      {parada ? (
        <>
          <Chips>
            {MOTIVOS.map((m) => <Chip key={m} texto={m} ativo={!outro && parada.motivo === m} onPress={() => { setOutro(false); onChange({ ...parada, motivo: m }); }} />)}
            <Chip texto="Outro" ativo={outro} onPress={() => { setOutro(true); onChange({ ...parada, motivo: '' }); }} />
          </Chips>
          {outro ? <Campo rotulo="Motivo" value={parada.motivo} onChangeText={(motivo) => onChange({ ...parada, motivo })} maxLength={100} /> : null}
          <Dia rotulo="Primeiro dia fora" data={parada.de} onChange={(de) => onChange({ ...parada, de, ate: parada.ate && parada.ate < de ? de : parada.ate })} />
          {parada.ate ? <Dia rotulo="Último dia fora" data={parada.ate} min={parada.de} onChange={(ate) => onChange({ ...parada, ate })} /> : null}
          <Marcar texto="Sem data para voltar" valor={parada.ate === null} onChange={(sim) => onChange({ ...parada, ate: sim ? null : somarDias(parada.de, 7) })} />
        </>
      ) : null}
    </>
  );
}

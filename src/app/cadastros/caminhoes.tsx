import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { NovoMotorista } from '@/componentes/cadastro-rapido';
import { descreverParada, EditarParada } from '@/componentes/parada';
import { LinhaCadastro } from '@/componentes/lista-cadastro';
import { Botao, Campo, Chip, Chips, Janela, Nota, Opcoes, s, Tela, Vazio } from '@/componentes/ui';
import { listarCaminhoes, listarMotoristas, salvarCaminhao } from '@/lib/banco';
import type { Caminhao } from '@/lib/escala';
import { useDados } from '@/lib/usar-dados';

const carregar = async (db: SQLiteDatabase) => ({ caminhoes: await listarCaminhoes(db), motoristas: await listarMotoristas(db) });
type Rascunho = Omit<Caminhao, 'id'> & { id?: string };
const novo = (): Rascunho => ({ nome: '', motoristaId: null, proprio: false, ativo: true, parada: null });

export default function Caminhoes() {
  const { db, dados, recarregar } = useDados(carregar);
  const [r, setR] = useState<Rascunho | null>(null);
  const [novoMotorista, setNovoMotorista] = useState(false);
  const [erro, setErro] = useState('');
  if (!dados) return <Tela>{null}</Tela>;
  const { caminhoes, motoristas } = dados;
  const abrir = (c: Rascunho) => { setErro(''); setR(c); };

  async function salvar(c: Rascunho) {
    const nome = c.nome.trim();
    if (!nome) return setErro('Escreva o nome do caminhão.');
    if (caminhoes.some((x) => x.id !== c.id && x.nome.toLowerCase() === nome.toLowerCase())) return setErro('Já existe um caminhão com esse nome.');
    await salvarCaminhao(db, { ...c, nome });
    setR(null);
    await recarregar();
  }
  return (
    <Tela rodape={<Botao texto="Novo caminhão" icone="plus" onPress={() => abrir(novo())} />}>
      {caminhoes.length === 0 ? <Vazio icone="truck" texto="Cadastre cada caminhão com o nome que vocês usam no dia a dia." /> : null}
      {[...caminhoes].sort((a, b) => Number(b.ativo) - Number(a.ativo)).map((c) => (
        <LinhaCadastro key={c.id} nome={c.nome} ativo={c.ativo} onPress={() => abrir(c)}
          sub={[descreverParada(c), c.proprio ? 'Próprio' : 'Agregado', motoristas.find((m) => m.id === c.motoristaId)?.nome].filter(Boolean).join(' · ')} />
      ))}
      <Janela aberta={!!r && !novoMotorista} titulo={r?.id ? 'Editar caminhão' : 'Novo caminhão'} onFechar={() => setR(null)}>
        {r ? (
          <>
            <Campo rotulo="Nome" value={r.nome} onChangeText={(nome) => setR({ ...r, nome })} autoFocus={!r.id && !r.nome} />
            <Opcoes valor={r.proprio ? 1 : 0} onChange={(v) => setR({ ...r, proprio: v === 1 })}
              opcoes={[{ valor: 0, texto: 'Agregado' }, { valor: 1, texto: 'Próprio' }]} />
            <View style={{ gap: 8 }}>
              <Text style={s.rotulo}>Motorista de sempre</Text>
              <Chips>
                {motoristas.filter((m) => m.ativo || m.id === r.motoristaId).map((m) => (
                  <Chip key={m.id} texto={m.nome} ativo={m.id === r.motoristaId} onPress={() => setR({ ...r, motoristaId: m.id === r.motoristaId ? null : m.id })} />
                ))}
                <Chip texto="Novo motorista" icone="plus" onPress={() => setNovoMotorista(true)} />
              </Chips>
            </View>
            <EditarParada parada={r.parada} onChange={(parada) => setR({ ...r, parada })} />
            {erro ? <Nota erro>{erro}</Nota> : null}
            <Botao texto="Salvar" onPress={() => salvar(r)} />
            {r.id ? <Botao tipo={r.ativo ? 'perigo' : 'claro'} texto={r.ativo ? 'Tirar da escala' : 'Voltar para a escala'} onPress={() => salvar({ ...r, ativo: !r.ativo })} /> : null}
            <Botao tipo="claro" texto="Cancelar" onPress={() => setR(null)} />
          </>
        ) : null}
      </Janela>
      <NovoMotorista aberta={novoMotorista} onFechar={() => setNovoMotorista(false)}
        onCriado={async (id) => { await recarregar(); setR((a) => a && { ...a, motoristaId: id }); }} />
    </Tela>
  );
}

import { useState } from 'react';

import { FormCarga } from '@/componentes/cadastro-rapido';
import { LinhaCadastro } from '@/componentes/lista-cadastro';
import { RecalcularOuNao } from '@/componentes/recalcular';
import { Botao, Janela, Nota, Tela, Vazio } from '@/componentes/ui';
import { listarCargas, salvarCarga } from '@/lib/banco';
import { mostrar } from '@/lib/numeros';
import type { Opcao } from '@/lib/regras';
import { useDados } from '@/lib/usar-dados';

export default function Cargas() {
  const { db, dados, recarregar } = useDados(listarCargas);
  const [edita, setEdita] = useState<Opcao | 'nova' | null>(null);
  const [perguntar, setPerguntar] = useState(false);
  const fechar = () => setEdita(null);
  const atual = edita && edita !== 'nova' ? edita : undefined;
  if (!dados) return <Tela>{null}</Tela>;

  async function salvou(antes?: Opcao) {
    await recarregar();
    const depois = (await listarCargas(db)).find((c) => c.id === antes?.id);
    if (antes && depois && depois.valor !== antes.valor) setPerguntar(true);
  }
  return (
    <Tela rodape={<Botao texto="Nova carga" icone="plus" onPress={() => setEdita('nova')} />}>
      {dados.length === 0 ? <Vazio icone="package-variant-closed" texto="Nenhuma carga cadastrada ainda." />
        : <Nota>O valor entra na conta dos pontos. Carga que rende mais pode valer mais.</Nota>}
      {[...dados].sort((a, b) => Number(!!a.arquivada) - Number(!!b.arquivada)).map((c) => (
        <LinhaCadastro key={c.id} nome={c.nome} sub={`Vale ${mostrar(c.valor)}`} ativo={!c.arquivada} onPress={() => setEdita(c)} />
      ))}
      <Janela aberta={!!edita} titulo={atual ? 'Editar carga' : 'Nova carga'} onFechar={fechar}>
        <FormCarga key={atual?.id ?? 'nova'} inicial={atual && { ...atual, ativo: !atual.arquivada }} onFechar={fechar} onSalva={() => salvou(atual)} />
        {atual ? (
          <Botao tipo={atual.arquivada ? 'claro' : 'perigo'} texto={atual.arquivada ? 'Reativar' : 'Desativar'}
            onPress={async () => { await salvarCarga(db, { ...atual, ativo: !!atual.arquivada }); fechar(); await recarregar(); }} />
        ) : null}
      </Janela>
      <RecalcularOuNao aberta={perguntar} onFechar={() => setPerguntar(false)} />
    </Tela>
  );
}

import { useState } from 'react';

import { AcessoMotorista } from '@/componentes/acesso-motorista';
import { FormMotorista } from '@/componentes/cadastro-rapido';
import { LinhaCadastro } from '@/componentes/lista-cadastro';
import { Botao, Janela, Tela, Vazio } from '@/componentes/ui';
import { listarMotoristas, salvarMotorista } from '@/lib/banco';
import type { Motorista } from '@/lib/escala';
import { useDados } from '@/lib/usar-dados';

export default function Motoristas() {
  const { db, dados, recarregar } = useDados(listarMotoristas);
  const [edita, setEdita] = useState<Motorista | 'novo' | null>(null);
  const fechar = () => setEdita(null);
  const atual = edita && edita !== 'novo' ? edita : undefined;
  if (!dados) return <Tela>{null}</Tela>;
  return (
    <Tela rodape={<Botao texto="Novo motorista" icone="plus" onPress={() => setEdita('novo')} />}>
      {dados.length === 0 ? <Vazio icone="account-hard-hat" texto="Nenhum motorista cadastrado ainda." /> : null}
      {[...dados].sort((a, b) => Number(b.ativo) - Number(a.ativo)).map((m) => (
        <LinhaCadastro key={m.id} nome={m.nome} sub={m.telefone} ativo={m.ativo} onPress={() => setEdita(m)} />
      ))}
      <Janela aberta={!!edita} titulo={atual ? 'Editar motorista' : 'Novo motorista'} onFechar={fechar}>
        <FormMotorista key={atual?.id ?? 'novo'} inicial={atual} onFechar={fechar} onSalvo={async () => recarregar()} />
        {atual ? <AcessoMotorista key={`acesso-${atual.id}`} motorista={atual} /> : null}
        {atual ? (
          <Botao tipo={atual.ativo ? 'perigo' : 'claro'} texto={atual.ativo ? 'Desativar' : 'Reativar'}
            onPress={async () => { await salvarMotorista(db, { ...atual, ativo: !atual.ativo }); fechar(); await recarregar(); }} />
        ) : null}
      </Janela>
    </Tela>
  );
}

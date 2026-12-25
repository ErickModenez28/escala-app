import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';

import { Botao, Campo, CampoNumero, Janela, Nota } from '@/componentes/ui';
import { listarCargas, listarMotoristas, salvarCarga, salvarMotorista } from '@/lib/banco';

type Props = { aberta: boolean; onFechar: () => void };
const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function NovaCarga({ aberta, onFechar, onCriada }: Props & { onCriada: (id: string) => Promise<void> }) {
  return <Janela aberta={aberta} titulo="Nova carga" onFechar={onFechar}><FormCarga onFechar={onFechar} onSalva={onCriada} /></Janela>;
}

export function FormCarga({ inicial, onFechar, onSalva }: {
  inicial?: { id: string; nome: string; valor: number; ativo: boolean };
  onFechar: () => void; onSalva: (id: string) => Promise<void>;
}) {
  const db = useSQLiteContext();
  const [nome, setNome] = useState(inicial?.nome ?? '');
  const [valor, setValor] = useState(inicial?.valor ?? 1);
  const [erro, setErro] = useState('');
  async function salvar() {
    if (!nome.trim()) return setErro('Escreva o nome da carga.');
    if (!(valor > 0)) return setErro('O valor precisa ser maior que zero.');
    if ((await listarCargas(db)).some((c) => c.id !== inicial?.id && igual(c.nome, nome))) return setErro('Já existe uma carga com esse nome.');
    const id = await salvarCarga(db, { id: inicial?.id, nome: nome.trim(), valor, ativo: inicial?.ativo ?? true });
    onFechar();
    await onSalva(id);
  }
  return (
    <>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} autoCapitalize="sentences" autoFocus />
      <CampoNumero rotulo="Quanto vale na pontuação" valor={valor} onChange={setValor} />
      <Nota>Se todas as cargas valem igual, deixe 1 em todas.</Nota>
      {erro ? <Nota erro>{erro}</Nota> : null}
      <Botao texto="Salvar" onPress={() => salvar()} />
      <Botao tipo="claro" texto="Cancelar" onPress={onFechar} />
    </>
  );
}

export function NovoMotorista({ aberta, onFechar, onCriado }: Props & { onCriado: (id: string) => Promise<void> }) {
  return <Janela aberta={aberta} titulo="Novo motorista" onFechar={onFechar}><FormMotorista onFechar={onFechar} onSalvo={onCriado} /></Janela>;
}

export function FormMotorista({ inicial, onFechar, onSalvo }: {
  inicial?: { id: string; nome: string; telefone: string; ativo: boolean };
  onFechar: () => void; onSalvo: (id: string) => Promise<void>;
}) {
  const db = useSQLiteContext();
  const [nome, setNome] = useState(inicial?.nome ?? '');
  const [telefone, setTelefone] = useState(inicial?.telefone ?? '');
  const [erro, setErro] = useState('');
  async function salvar() {
    if (!nome.trim()) return setErro('Escreva o nome do motorista.');
    if ((await listarMotoristas(db)).some((m) => m.id !== inicial?.id && igual(m.nome, nome))) return setErro('Já existe um motorista com esse nome.');
    const id = await salvarMotorista(db, { id: inicial?.id, nome: nome.trim(), telefone: telefone.trim(), ativo: inicial?.ativo ?? true });
    onFechar();
    await onSalvo(id);
  }
  return (
    <>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} autoCapitalize="words" autoFocus />
      <Campo rotulo="Telefone (se quiser)" value={telefone} onChangeText={setTelefone} keyboardType="phone-pad" />
      {erro ? <Nota erro>{erro}</Nota> : null}
      <Botao texto="Salvar" onPress={() => salvar()} />
      <Botao tipo="claro" texto="Cancelar" onPress={onFechar} />
    </>
  );
}

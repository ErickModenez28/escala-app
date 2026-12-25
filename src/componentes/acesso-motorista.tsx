import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Platform, Text } from 'react-native';

import { Botao, cor, Nota } from '@/componentes/ui';
import { compartilharTexto } from '@/lib/backup';
import { listarCaminhoes } from '@/lib/banco';
import type { Motorista } from '@/lib/escala';
import { API_URL, criarConvite, lerConta, listarEquipe, sincronizar, tirarPessoa, type Conta, type Pessoa } from '@/lib/nuvem';

/** Dentro do cadastro do motorista: dá, renova ou tira o acesso dele ao app. */
export function AcessoMotorista({ motorista }: { motorista: Motorista }) {
  const db = useSQLiteContext();
  const [conta, setConta] = useState<Conta | null | undefined>(undefined);
  const [acesso, setAcesso] = useState<Pessoa | null | undefined>(undefined);
  const [temCaminhao, setTemCaminhao] = useState(true);
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  useEffect(() => {
    let naTela = true;
    void (async () => {
      const c = await lerConta(db);
      const caminhoes = await listarCaminhoes(db);
      if (!naTela) return;
      setConta(c);
      setTemCaminhao(caminhoes.some((x) => x.ativo && x.motoristaId === motorista.id));
      // Sem internet não dá para saber; os botões continuam ali.
      const gente = c ? await listarEquipe(db).catch(() => null) : null;
      if (naTela && gente) setAcesso(gente.find((p) => p.motorista_id === motorista.id) ?? null);
    })();
    return () => { naTela = false; };
  }, [db, motorista.id]);
  if (!API_URL || conta === undefined || !motorista.ativo) return null;
  if (!conta) return <Nota>Para ele informar as viagens do próprio celular, crie a sua conta em Ajustes, Conta e celulares.</Nota>;
  if (conta.usuario.papel !== 'dono') return null;

  const fazer = async (f: () => Promise<void>) => {
    setOcupado(true);
    setAviso(null);
    try {
      await f();
    } catch (e) {
      setAviso({ texto: e instanceof Error ? e.message : String(e), erro: true });
    } finally {
      setOcupado(false);
    }
  };
  const gerar = () => fazer(async () => {
    // O cadastro dele precisa estar no servidor antes do código.
    await sincronizar(db);
    setCodigo((await criarConvite(db, motorista.id)).codigo);
  });
  const mensagem = `${motorista.nome}, este é o seu código para informar as viagens no app Escala: ${codigo}\nAbra o app, toque em "Sou motorista" e digite o código. Vale por 48 horas.`;
  return (
    <>
      {codigo ? (
        <>
          <Text selectable style={{ fontSize: 30, fontWeight: '800', letterSpacing: 2, textAlign: 'center', color: cor.verde }}>{codigo}</Text>
          <Nota>Vale 48 horas e só para {motorista.nome}. Ele só vê e informa as viagens dele.</Nota>
          <Botao icone="share-variant" texto="Enviar código" onPress={() => fazer(async () => {
            await compartilharTexto(mensagem);
            if (Platform.OS === 'web') setAviso({ texto: 'Texto copiado.' });
          })} />
        </>
      ) : (
        <Botao tipo="claro" icone="cellphone-key" inativo={ocupado} texto={ocupado ? 'Aguarde...' : acesso ? 'Usa o app: gerar código novo' : 'Dar acesso ao app'} onPress={gerar} />
      )}
      {temCaminhao ? null : <Nota erro>Ligue um caminhão a ele em Ajustes, Caminhões. Sem isso ele não consegue informar viagem.</Nota>}
      {acesso && !codigo ? (
        <Botao tipo="perigo" icone="cellphone-off" texto="Tirar o acesso ao app" inativo={ocupado}
          onPress={() => fazer(async () => { await tirarPessoa(db, acesso.id); setAcesso(null); setAviso({ texto: 'Acesso tirado.' }); })} />
      ) : null}
      {aviso ? <Nota erro={aviso.erro}>{aviso.texto}</Nota> : null}
    </>
  );
}

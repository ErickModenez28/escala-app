import { useRouter } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CodigoMotorista } from '@/componentes/codigo-motorista';
import { Botao, Cartao, cor, Icon, Janela, Nota, s, Tela, Titulo, Vazio, type Icone } from '@/componentes/ui';
import { listarCaminhoes, listarCargas, listarLancamentos, listarMotoristas } from '@/lib/banco';
import { dataFalada } from '@/lib/datas';
import type { Lancamento } from '@/lib/escala';
import { lerConta, lerRecusas, limparRecusas, sair, sincronizar, useEstadoNuvem } from '@/lib/nuvem';
import { mostrar } from '@/lib/numeros';
import { useDados } from '@/lib/usar-dados';

async function carregar(db: SQLiteDatabase) {
  const pendentes = await db.getAllAsync<{ id: string }>('SELECT id FROM lancamentos WHERE sujo = 1 AND excluido = 0');
  return {
    conta: await lerConta(db), eu: (await listarMotoristas(db))[0], caminhoes: await listarCaminhoes(db), cargas: await listarCargas(db),
    viagens: await listarLancamentos(db), porEnviar: new Set(pendentes.map((p) => p.id)), recusas: await lerRecusas(db),
  };
}
type Situacao = { texto: string; icone: Icone; cor: string };

/** Tudo que o motorista vê: as viagens dele e o botão de informar mais uma. */
export default function Motorista() {
  const router = useRouter();
  const nuvem = useEstadoNuvem();
  const { db, dados, recarregar } = useDados(carregar);
  const [janela, setJanela] = useState<'caminhao' | 'sair' | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { if (!nuvem.rodando) void recarregar(); }, [nuvem.rodando, recarregar]);
  if (!dados) return <Tela>{null}</Tela>;
  if (!dados.conta)
    return (
      <Tela>
        <Titulo>Entre de novo</Titulo>
        <Nota>Seu acesso neste celular acabou. Peça um código novo para continuar.{dados.porEnviar.size ? ' As viagens que ainda não foram enviadas estão guardadas.' : ''}</Nota>
        <Cartao><CodigoMotorista /></Cartao>
      </Tela>
    );
  const { viagens, porEnviar, cargas, recusas } = dados;
  const meus = dados.caminhoes.filter((c) => c.motoristaId && c.ativo);
  const lancar = (id: string, lancamento?: string) => router.push({ pathname: '/lancar/[id]', params: { id, ...(lancamento && { lancamento }) } });
  const situacao = (v: Lancamento): Situacao => porEnviar.has(v.id) ? { texto: 'Guardada, falta enviar', icone: 'cloud-upload-outline', cor: '#8A5A00' }
    : v.conferir ? { texto: 'Enviada', icone: 'check', cor: cor.suave }
    : { texto: 'Conferida', icone: 'check-all', cor: cor.verde };

  return (
    <Tela rodape={meus.length ? <Botao icone="plus" texto="Informar viagem" onPress={() => (meus.length === 1 ? lancar(meus[0].id) : setJanela('caminhao'))} /> : undefined}>
      <View>
        <Text accessibilityRole="header" style={e.nome}>{dados.eu?.nome ?? dados.conta.usuario.nome}</Text>
        <Nota>{[dados.conta.empresa.nome, ...meus.map((c) => c.nome)].join(' · ')}</Nota>
      </View>
      {nuvem.erro ? <Nota erro>{nuvem.erro}</Nota> : null}
      {recusas.length ? (
        <Cartao style={{ backgroundColor: cor.amareloClaro, borderColor: cor.amarelo }}>
          {recusas.map((r, n) => <Text key={n} style={e.aviso}>{r}</Text>)}
          <Botao tipo="claro" texto="Entendi" onPress={async () => { await limparRecusas(db); await recarregar(); }} />
        </Cartao>
      ) : null}
      {meus.length === 0 && !nuvem.rodando ? <Vazio icone="truck-alert" texto="Você ainda não está ligado a nenhum caminhão. Avise quem monta a escala." /> : null}
      {meus.length && viagens.length === 0 ? <Vazio icone="truck" texto="Carregou? Toque em Informar viagem." /> : null}
      {viagens.length ? <Titulo>Suas viagens</Titulo> : null}
      {viagens.map((v) => {
        const st = situacao(v);
        const mexe = v.conferir || porEnviar.has(v.id);
        const carga = cargas.find((c) => c.id === v.valores.carga)?.nome;
        const { km, peso } = v.valores;
        return (
          <Pressable key={v.id} disabled={!mexe} accessibilityRole="button" accessibilityLabel={`Viagem de ${dataFalada(v.data)}. ${st.texto}`} onPress={() => lancar(v.caminhaoId, v.id)}>
            <Cartao style={{ gap: 4 }}>
              <View style={s.linha}>
                <Text style={[s.forte, { flex: 1 }]}>{dataFalada(v.data)}</Text>
                {mexe ? <Icon name="pencil" size={20} color={cor.verde} /> : null}
              </View>
              <Text style={e.detalhe}>{[v.destino, carga, typeof km === 'number' && `${mostrar(km)} km`, typeof peso === 'number' && `${mostrar(peso / 1000, 3)} t`].filter(Boolean).join(' · ')}</Text>
              {meus.length > 1 ? <Nota>{dados.caminhoes.find((c) => c.id === v.caminhaoId)?.nome}</Nota> : null}
              <View style={e.situacao}>
                <Icon name={st.icone} size={18} color={st.cor} />
                <Text style={{ fontSize: 15, fontWeight: '600', color: st.cor }}>{st.texto}</Text>
              </View>
            </Cartao>
          </Pressable>
        );
      })}
      <Botao tipo="claro" icone="logout" texto="Sair deste celular" onPress={() => { setErro(''); setJanela('sair'); }} />

      <Janela aberta={janela === 'caminhao'} titulo="Qual caminhão?" onFechar={() => setJanela(null)}>
        {meus.map((c) => <Botao key={c.id} tipo="claro" texto={c.nome} onPress={() => { setJanela(null); lancar(c.id); }} />)}
        <Botao tipo="claro" texto="Cancelar" onPress={() => setJanela(null)} />
      </Janela>
      <Janela aberta={janela === 'sair'} titulo="Sair deste celular?" onFechar={() => setJanela(null)}>
        <Nota>Para entrar de novo você vai precisar de outro código.</Nota>
        {erro ? <Nota erro>{erro}</Nota> : null}
        <Botao tipo="perigo" texto="Sair" onPress={async () => {
          try {
            await sincronizar(db);
            await sair(db);
          } catch (x) {
            setErro(x instanceof Error ? x.message : String(x));
          }
        }} />
        <Botao tipo="claro" texto="Cancelar" onPress={() => setJanela(null)} />
      </Janela>
    </Tela>
  );
}

const e = StyleSheet.create({
  nome: { fontSize: 28, fontWeight: '800', color: cor.tinta },
  detalhe: { fontSize: 17, lineHeight: 24, color: cor.tinta },
  situacao: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aviso: { fontSize: 16, lineHeight: 22, color: cor.tinta },
});

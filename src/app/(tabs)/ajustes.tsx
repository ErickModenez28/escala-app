import { useRouter, type Href } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Botao, Cartao, cor, Icon, Janela, Nota, s, Tela, Titulo, type Icone } from '@/componentes/ui';
import { enviarBackup, escolherBackup, restaurar, type Backup } from '@/lib/backup';
import { lerPreferencia } from '@/lib/banco';
import { API_URL, lerConta } from '@/lib/nuvem';
import { dataFalada, paraISO } from '@/lib/datas';
import { useDados } from '@/lib/usar-dados';

type Item = { href: Href; icone: Icone; nome: string; explica: string };
const CONTA: Item = { href: '/conta', icone: 'cloud-sync', nome: 'Conta e celulares', explica: 'Usar em mais de um celular e guardar na nuvem' };
const ITENS: Item[] = [
  { href: '/regras', icone: 'tune-variant', nome: 'Regras', explica: 'O que conta ponto e quem carrega primeiro' },
  { href: '/cadastros/caminhoes', icone: 'truck', nome: 'Caminhões', explica: 'Quem entra na escala' },
  { href: '/cadastros/motoristas', icone: 'account-hard-hat', nome: 'Motoristas', explica: 'Nomes e telefones' },
  { href: '/cadastros/cargas', icone: 'package-variant-closed', nome: 'Cargas', explica: 'Materiais e quanto cada um vale' },
];
const carregar = async (db: SQLiteDatabase) => ({ ultimo: await lerPreferencia(db, 'ultimoBackup'), conta: await lerConta(db) });

export default function Ajustes() {
  const router = useRouter();
  const { db, dados, recarregar } = useDados(carregar);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  const tentar = async (acao: () => Promise<void>) => {
    setAviso(null);
    try {
      await acao();
    } catch (x) {
      setBackup(null);
      setAviso({ texto: x instanceof Error ? x.message : String(x), erro: true });
    }
  };
  return (
    <Tela>
      {(API_URL ? [...ITENS, CONTA] : ITENS).map((i) => (
        <Pressable key={i.nome} accessibilityRole="button" onPress={() => router.push(i.href)} style={({ pressed }) => [e.item, pressed && { opacity: 0.6 }]}>
          <Icon name={i.icone} size={30} color={cor.verde} />
          <View style={{ flex: 1 }}>
            <Text style={s.forte}>{i.nome}</Text>
            <Nota>{i.explica}</Nota>
          </View>
          <Icon name="chevron-right" size={26} color={cor.suave} />
        </Pressable>
      ))}
      <Titulo>Backup</Titulo>
      <Cartao>
        <Nota>
          {dados?.conta
            ? 'Seus dados já vão para a nuvem. O backup é uma cópia extra, que fica com você.'
            : 'Os dados ficam só neste celular. Se ele quebrar ou sumir, o backup é o que salva: guarde no Google Drive ou mande para alguém de confiança.'}
        </Nota>
        <Nota>{dados?.ultimo ? `Último backup gerado: ${dataFalada(paraISO(new Date(dados.ultimo)))}.` : 'Nenhum backup gerado ainda.'}</Nota>
        <Botao icone="content-save" texto="Guardar backup" onPress={() => tentar(async () => { await enviarBackup(db); await recarregar(); })} />
        <Botao tipo="claro" icone="backup-restore" texto="Restaurar backup" onPress={() => tentar(async () => setBackup(await escolherBackup()))} />
        {aviso ? <Nota erro={aviso.erro}>{aviso.texto}</Nota> : null}
      </Cartao>
      <Janela aberta={!!backup} titulo="Trocar tudo pelo backup?" onFechar={() => setBackup(null)}>
        {backup ? (
          <>
            <Nota>
              Backup de {dataFalada(paraISO(new Date(backup.criadoEm)))}, com {backup.dados.caminhoes.length} caminhões e {backup.dados.lancamentos.length} viagens.
            </Nota>
            <Nota erro>O que está no app agora será apagado{dados?.conta ? ' em todos os celulares da conta' : ''} e não dá para desfazer.</Nota>
            <Botao tipo="perigo" texto="Trocar pelos dados do backup" onPress={() => tentar(async () => {
              await restaurar(db, backup);
              setBackup(null);
              setAviso({ texto: 'Backup restaurado.' });
              await recarregar();
            })} />
          </>
        ) : null}
        <Botao tipo="claro" texto="Cancelar" onPress={() => setBackup(null)} />
      </Janela>
    </Tela>
  );
}

const e = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, padding: 14, borderRadius: 12, backgroundColor: cor.papel, borderWidth: 1, borderColor: cor.linha },
});

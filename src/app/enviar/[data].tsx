import { useLocalSearchParams } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { FolhaEscala } from '@/componentes/folha-escala';
import { Botao, cor, Marcar, Nota, Tela } from '@/componentes/ui';
import { compartilharTexto } from '@/lib/backup';
import { gravarEscala, gravarPreferencia, lerEscala, lerPreferencia } from '@/lib/banco';
import { enviarImagem, enviarPdf } from '@/lib/enviar';
import { lerConta } from '@/lib/nuvem';
import { montarRelatorio, relatorioHtml, relatorioTexto } from '@/lib/relatorio';
import { useDados } from '@/lib/usar-dados';

export default function Enviar() {
  const { data } = useLocalSearchParams<{ data: string }>();
  const { db, dados, recarregar } = useDados(useCallback(async (b: SQLiteDatabase) => ({
    ...(await lerEscala(b, data)), empresa: (await lerConta(b))?.empresa.nome, comPontos: (await lerPreferencia(b, 'pontosNaEscala')) === '1',
  }), [data]));
  const folha = useRef<ComponentRef<typeof View>>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  if (!dados) return <Tela>{null}</Tela>;
  const relatorio = montarRelatorio({ ...dados, data });

  const enviar = async (f: () => Promise<void>, feito = '') => {
    setAviso(null);
    try {
      await f();
      // Enviou, está valendo: congela a ordem mesmo que os pontos mudem depois.
      if (!dados.mexida) {
        await gravarEscala(db, data, [...dados.vao, ...dados.parados]);
        await recarregar();
      }
      if (feito && Platform.OS === 'web') setAviso({ texto: feito });
    } catch (e) {
      setAviso({ texto: `Não deu para enviar. ${e instanceof Error ? e.message : String(e)}`, erro: true });
    }
  };
  return (
    <Tela rodape={(
      <>
        {aviso ? <Nota erro={aviso.erro}>{aviso.texto}</Nota> : null}
        <Botao icone="image" texto="Enviar imagem" onPress={() => enviar(() => enviarImagem(folha, data), 'Imagem baixada.')} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Botao tipo="claro" icone="file-pdf-box" texto="PDF" onPress={() => enviar(() => enviarPdf(relatorioHtml(relatorio), data))} /></View>
          <View style={{ flex: 1 }}><Botao tipo="claro" icone="text" texto="Texto" onPress={() => enviar(() => compartilharTexto(relatorioTexto(relatorio)), 'Texto copiado.')} /></View>
        </View>
      </>
    )}>
      <Nota>É assim que vai chegar no WhatsApp.</Nota>
      <View style={e.moldura}><FolhaEscala r={relatorio} folha={folha} /></View>
      {dados.regras.fatores.some((f) => f.ativo) ? (
        <Marcar texto="Mostrar os pontos de cada um" valor={dados.comPontos}
          onChange={async (v) => { await gravarPreferencia(db, 'pontosNaEscala', v ? '1' : '0'); await recarregar(); }} />
      ) : null}
    </Tela>
  );
}

const e = StyleSheet.create({ moldura: { borderWidth: 1, borderColor: cor.linha, width: '100%', maxWidth: 442, alignSelf: 'center' } });

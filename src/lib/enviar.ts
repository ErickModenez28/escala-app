import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { Platform, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

/** Quem recebe vê o nome do arquivo, então ele precisa dizer o que é. */
async function comNome(uri: string, nome: string) {
  const destino = new File(Paths.cache, nome);
  if (destino.exists) await destino.delete();
  const arquivo = new File(uri);
  await arquivo.move(destino);
  return destino.uri;
}

export async function enviarImagem(folha: RefObject<ComponentRef<typeof View> | null>, data: string) {
  const nome = `Escala ${data}.png`;
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = await captureRef(folha, { format: 'png', result: 'data-uri' });
    a.download = nome;
    a.click();
    return;
  }
  const uri = await captureRef(folha, { format: 'png', result: 'tmpfile' });
  await Sharing.shareAsync(await comNome(uri, nome), { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Enviar escala' });
}

export async function enviarPdf(html: string, data: string) {
  if (Platform.OS === 'web') {
    // O navegador imprime a página inteira; a folha vai num quadro à parte.
    const quadro = document.createElement('iframe');
    quadro.style.cssText = 'position:fixed;width:0;height:0;border:0';
    quadro.srcdoc = html;
    quadro.onload = () => {
      quadro.contentWindow!.onafterprint = () => quadro.remove();
      quadro.contentWindow!.print();
    };
    document.body.append(quadro);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  await Sharing.shareAsync(await comNome(uri, `Escala ${data}.pdf`), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Enviar escala' });
}

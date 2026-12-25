import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform, Share } from 'react-native';

import { gravarPreferencia, NOMES_TABELAS, substituirTudo, TABELAS, type Celula, type Tabela } from './banco';
import { hoje } from './datas';

export type Backup = { app: 'escala'; versao: 1; criadoEm: string; dados: Record<Tabela, Record<string, Celula>[]> };

export async function gerarBackup(db: SQLiteDatabase): Promise<Backup> {
  const dados = {} as Backup['dados'];
  for (const t of NOMES_TABELAS)
    dados[t] = await db.getAllAsync<Record<string, Celula>>(`SELECT id, ${TABELAS[t].join(', ')} FROM ${t} WHERE excluido = 0`);
  return { app: 'escala', versao: 1, criadoEm: new Date().toISOString(), dados };
}

export function lerBackup(texto: string): Backup {
  let b: Backup;
  try {
    b = JSON.parse(texto);
  } catch {
    throw new Error('Este arquivo não é um backup do Escala.');
  }
  if (b?.app !== 'escala' || !NOMES_TABELAS.every((t) => Array.isArray(b.dados?.[t])))
    throw new Error('Este arquivo não é um backup do Escala.');
  if (b.versao !== 1) throw new Error('Este backup é de uma versão mais nova do app.');
  return b;
}

export const restaurar = (db: SQLiteDatabase, b: Backup) => substituirTudo(db, b.dados);

export async function enviarBackup(db: SQLiteDatabase) {
  const texto = JSON.stringify(await gerarBackup(db));
  const nome = `escala-backup-${hoje()}.json`;
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
    a.download = nome;
    a.click();
  } else {
    const arquivo = new File(Paths.cache, nome);
    if (arquivo.exists) await arquivo.delete();
    await arquivo.create();
    await arquivo.write(texto);
    await Sharing.shareAsync(arquivo.uri, { mimeType: 'application/json', dialogTitle: 'Guardar backup' });
  }
  await gravarPreferencia(db, 'ultimoBackup', new Date().toISOString());
}

export async function escolherBackup(): Promise<Backup | null> {
  // Alguns gerenciadores marcam .json com outro tipo; aceitar tudo e validar o conteúdo.
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (r.canceled) return null;
  const a = r.assets[0];
  const texto = Platform.OS === 'web' && a.file ? await (a.file as unknown as Blob).text() : await new File(a.uri).text();
  return lerBackup(texto);
}

/** Abre o "compartilhar" do Android (WhatsApp etc.). No navegador, copia o texto. */
export async function compartilharTexto(mensagem: string) {
  if (Platform.OS === 'web') await navigator.clipboard.writeText(mensagem);
  else await Share.share({ message: mensagem });
}

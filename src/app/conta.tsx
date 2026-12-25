import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import { Botao, BotaoIcone, Campo, Cartao, cor, Janela, Marcar, Nota, Opcoes, s, Tela, Titulo } from '@/componentes/ui';
import { CodigoMotorista } from '@/componentes/codigo-motorista';
import { compartilharTexto } from '@/lib/backup';
import { lerPreferencia } from '@/lib/banco';
import { dataFalada, paraISO } from '@/lib/datas';
import {
  adotarConta, apagarConta, atualizarConta, cadastrar, criarConvite, entrar, lerConta, ligarLink, listarEquipe, precisaDecidir,
  sair, sincronizar, tirarPessoa, trocarSenha, usarConvite, useEstadoNuvem, type Conta as TipoConta, type Entrada, type Pessoa,
} from '@/lib/nuvem';
import { useDados } from '@/lib/usar-dados';

const carregar = async (db: SQLiteDatabase) => ({ conta: await lerConta(db), ultima: await lerPreferencia(db, 'ultimaSinc') });

/** Roda uma ação mostrando "ocupado" e a mensagem de erro, sem deixar tocar duas vezes. */
function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const fazer = async (f: () => Promise<void>) => {
    setOcupado(true);
    setErro('');
    try {
      await f();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  };
  return { ocupado, erro, fazer };
}

export default function Conta() {
  const { db, dados, recarregar } = useDados(carregar);
  if (!dados) return <Tela>{null}</Tela>;
  return dados.conta
    ? <Dentro db={db} conta={dados.conta} ultima={dados.ultima} recarregar={recarregar} />
    : <Fora db={db} recarregar={recarregar} />;
}

type Modo = 'criar' | 'entrar' | 'convite' | 'motorista';
function Fora({ db, recarregar }: { db: SQLiteDatabase; recarregar: () => Promise<void> }) {
  const [modo, setModo] = useState<Modo>('criar');
  const [f, setF] = useState({ empresa: '', nome: '', email: '', senha: '', codigo: '' });
  const [decidir, setDecidir] = useState<Entrada | null>(null);
  const { ocupado, erro, fazer } = useAcao();
  const campo = (k: keyof typeof f) => ({ value: f[k], onChangeText: (t: string) => setF({ ...f, [k]: t }) });
  const { empresa, nome, email, senha, codigo } = f;
  const falta = !email.trim() || (modo === 'entrar' ? !senha : senha.length < 8 || !nome.trim()) || (modo === 'criar' && !empresa.trim()) || (modo === 'convite' && !codigo.trim());

  async function concluir(e: Entrada, dadosDaqui: 'juntar' | 'descartar') {
    await adotarConta(db, e, dadosDaqui);
    setDecidir(null);
    await recarregar();
    void sincronizar(db);
  }
  const enviar = () => fazer(async () => {
    const e = modo === 'criar' ? await cadastrar({ empresa, nome, email, senha }) : modo === 'entrar' ? await entrar({ email, senha }) : await usarConvite({ codigo, nome, email, senha });
    if (await precisaDecidir(db, e)) setDecidir(e);
    else await concluir(e, 'juntar');
  });
  return (
    <Tela>
      <Nota>Com uma conta, a escala fica igual em todos os celulares e guardada na nuvem. O app continua funcionando sem internet.</Nota>
      <Opcoes<Modo> valor={modo} onChange={setModo} opcoes={[{ valor: 'criar', texto: 'Criar conta' }, { valor: 'entrar', texto: 'Já tenho conta' }, { valor: 'convite', texto: 'Recebi um convite' }, { valor: 'motorista', texto: 'Sou motorista' }]} />
      {modo === 'motorista' ? (
        <Cartao>
          <Nota erro>Os caminhões e viagens que estão neste celular serão apagados e ficam só as suas viagens. Se for precisar deles, guarde um backup antes, em Ajustes.</Nota>
          <CodigoMotorista />
        </Cartao>
      ) : <Cartao>
        {modo === 'convite' ? <Campo rotulo="Código do convite" {...campo('codigo')} autoCapitalize="characters" autoCorrect={false} /> : null}
        {modo === 'criar' ? <Campo rotulo="Nome da transportadora" {...campo('empresa')} autoCapitalize="words" /> : null}
        {modo !== 'entrar' ? <Campo rotulo="Seu nome" {...campo('nome')} autoCapitalize="words" autoComplete="name" /> : null}
        <Campo rotulo="E-mail" {...campo('email')} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" />
        <Campo rotulo={modo === 'entrar' ? 'Senha' : 'Senha (8 letras ou mais)'} {...campo('senha')} secureTextEntry autoCapitalize="none" autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} />
        {erro ? <Nota erro>{erro}</Nota> : null}
        <Botao texto={ocupado ? 'Aguarde...' : modo === 'criar' ? 'Criar conta' : 'Entrar'} inativo={falta || ocupado} onPress={() => enviar()} />
      </Cartao>}
      <Janela aberta={!!decidir} titulo="Este celular já tem dados" onFechar={() => setDecidir(null)}>
        <Nota>O que fazer com os caminhões e viagens que já estão aqui, agora que você entrou em {decidir?.empresa.nome}?</Nota>
        <Botao texto="Usar só os da conta" onPress={() => fazer(() => concluir(decidir!, 'descartar'))} />
        <Nota>Apaga o que está neste celular e baixa os dados da conta.</Nota>
        <Botao tipo="claro" texto="Juntar os dois" onPress={() => fazer(() => concluir(decidir!, 'juntar'))} />
        <Nota>Manda também os caminhões e viagens daqui. As regras e as escalas que valem são as da conta. Caminhão que existir nos dois aparece repetido.</Nota>
        <Botao tipo="claro" texto="Cancelar" onPress={() => setDecidir(null)} />
      </Janela>
    </Tela>
  );
}

function Dentro({ db, conta, ultima, recarregar }: { db: SQLiteDatabase; conta: TipoConta; ultima: string | null; recarregar: () => Promise<void> }) {
  const nuvem = useEstadoNuvem();
  const { ocupado, erro, fazer } = useAcao();
  const [equipe, setEquipe] = useState<Pessoa[] | null>(null);
  const [codigo, setCodigo] = useState('');
  const [tirar, setTirar] = useState<Pessoa | null>(null);
  const [janela, setJanela] = useState<'senha' | 'apagar' | null>(null);
  const [senhas, setSenhas] = useState({ atual: '', nova: '' });
  const [aviso, setAviso] = useState('');
  const dono = conta.usuario.papel === 'dono';

  // Sem internet devolve null, e a tela mostra o que já sabe.
  const buscar = useCallback(async () => {
    try {
      await atualizarConta(db);
      return await listarEquipe(db);
    } catch {
      return null;
    }
  }, [db]);
  const mostrar = useCallback(async (e: Pessoa[] | null) => {
    if (e) setEquipe(e);
    await recarregar();
  }, [recarregar]);
  useEffect(() => {
    let naTela = true;
    void buscar().then((e) => { if (naTela) void mostrar(e); });
    return () => { naTela = false; };
  }, [buscar, mostrar]);
  useEffect(() => { if (!nuvem.rodando) void recarregar(); }, [nuvem.rodando, recarregar]);

  const quando = ultima ? new Date(ultima) : null;
  const hora = quando ? `${String(quando.getHours()).padStart(2, '0')}:${String(quando.getMinutes()).padStart(2, '0')}` : '';
  const fecharJanela = () => { setJanela(null); setSenhas({ atual: '', nova: '' }); };
  const mandar = (t: string) => fazer(async () => {
    await compartilharTexto(t);
    if (Platform.OS === 'web') setAviso('Texto copiado.');
  });
  return (
    <Tela>
      <Titulo>{conta.empresa.nome}</Titulo>
      <Cartao>
        <Nota>{conta.usuario.nome} · {conta.usuario.email}</Nota>
        {nuvem.erro ? <Nota erro>{nuvem.erro}</Nota> : null}
        <Nota>{nuvem.rodando ? 'Sincronizando...' : quando ? `Última sincronização: ${dataFalada(paraISO(quando))}, às ${hora}` : 'Ainda não sincronizou.'}</Nota>
        <Botao tipo="claro" icone="cloud-sync" texto="Sincronizar agora" inativo={nuvem.rodando} onPress={() => sincronizar(db)} />
      </Cartao>
      {erro ? <Nota erro>{erro}</Nota> : null}
      {aviso ? <Nota>{aviso}</Nota> : null}

      <Titulo>Quem usa</Titulo>
      <Cartao>
        {equipe === null ? <Nota>Conecte à internet para ver a equipe.</Nota> : equipe.map((p) => (
          <View key={p.id} style={s.linha}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: cor.tinta }}>{p.nome}</Text>
              <Nota>{p.papel === 'motorista' ? 'Motorista: só informa as viagens dele' : `${p.papel === 'dono' ? 'Dono' : 'Equipe: vê e muda tudo'} · ${p.email}`}</Nota>
            </View>
            {dono && p.papel !== 'dono' ? <BotaoIcone icone="close" corIcone={cor.perigo} rotulo={`Tirar ${p.nome}`} onPress={() => setTirar(p)} /> : null}
          </View>
        ))}
        {dono && codigo ? (
          <>
            <Text selectable style={{ fontSize: 30, fontWeight: '800', letterSpacing: 2, textAlign: 'center', color: cor.verde }}>{codigo}</Text>
            <Nota>Vale para uma pessoa, por 48 horas. No celular dela: Ajustes, Conta e celulares, Recebi um convite.</Nota>
            <Botao icone="share-variant" texto="Enviar código" onPress={() => mandar(`Código para entrar na escala da ${conta.empresa.nome}: ${codigo}\nNo app: Ajustes > Conta e celulares > Recebi um convite. Vale por 48 horas.`)} />
          </>
        ) : dono ? <><Nota>Quem é da equipe vê e muda tudo, igual a você. Para dar acesso a um motorista, vá em Ajustes, Motoristas.</Nota><Botao tipo="claro" icone="account-plus" texto="Convidar alguém da equipe" inativo={ocupado} onPress={() => fazer(async () => setCodigo((await criarConvite(db)).codigo))} /></> : null}
      </Cartao>

      {dono || conta.link ? <Titulo>Página de consulta</Titulo> : null}
      {dono || conta.link ? (
        <Cartao>
          {dono ? (
            <Marcar texto="Deixar consultar pela internet" valor={!!conta.link} onChange={(v) => void fazer(async () => { await ligarLink(db, v); await recarregar(); })}
              explica="Desligado, só quem é da equipe vê. Ligado, quem tiver o link vê os nomes dos caminhões, a escala e os pontos. Motivos de ajuste e telefones não aparecem. Desligar mata o link antigo." />
          ) : null}
          {conta.link ? <Botao icone="share-variant" texto="Enviar link" onPress={() => mandar(`Escala e pontos da ${conta.empresa.nome}: ${conta.link}`)} /> : null}
        </Cartao>
      ) : null}

      <Titulo>Conta</Titulo>
      <Botao tipo="claro" icone="lock" texto="Trocar senha" onPress={() => setJanela('senha')} />
      <Botao tipo="claro" icone="logout" texto="Sair deste celular" inativo={ocupado} onPress={() => fazer(async () => { await sincronizar(db); await sair(db); await recarregar(); })} />
      <Botao tipo="perigo" icone="delete" texto="Apagar conta" onPress={() => setJanela('apagar')} />

      <Janela aberta={!!tirar} titulo={`Tirar ${tirar?.nome}?`} onFechar={() => setTirar(null)}>
        <Nota>A pessoa para de receber e enviar mudanças. O que já está no celular dela continua lá.</Nota>
        <Botao tipo="perigo" texto="Tirar" inativo={ocupado} onPress={() => fazer(async () => { await tirarPessoa(db, tirar!.id); setTirar(null); await mostrar(await buscar()); })} />
        <Botao tipo="claro" texto="Cancelar" onPress={() => setTirar(null)} />
      </Janela>
      <Janela aberta={janela !== null} titulo={janela === 'senha' ? 'Trocar senha' : 'Apagar conta'} onFechar={fecharJanela}>
        {janela === 'apagar' ? (
          <Nota erro>{dono ? 'Apaga da nuvem todos os dados da transportadora e o acesso de todo mundo. Não dá para desfazer. O que está neste celular continua nele.' : 'Apaga só o seu acesso. Os dados da transportadora continuam com o dono.'}</Nota>
        ) : null}
        <Campo rotulo="Senha atual" value={senhas.atual} onChangeText={(atual) => setSenhas({ ...senhas, atual })} secureTextEntry autoCapitalize="none" autoComplete="current-password" />
        {janela === 'senha' ? <Campo rotulo="Senha nova (8 letras ou mais)" value={senhas.nova} onChangeText={(nova) => setSenhas({ ...senhas, nova })} secureTextEntry autoCapitalize="none" autoComplete="new-password" /> : null}
        {erro ? <Nota erro>{erro}</Nota> : null}
        {janela === 'senha' ? (
          <Botao texto="Trocar" inativo={ocupado || !senhas.atual || senhas.nova.length < 8} onPress={() => fazer(async () => { await trocarSenha(db, senhas.atual, senhas.nova); fecharJanela(); setAviso('Senha trocada. Os outros celulares da sua conta precisam entrar de novo.'); })} />
        ) : (
          <Botao tipo="perigo" texto="Apagar para sempre" inativo={ocupado || !senhas.atual} onPress={() => fazer(async () => { await apagarConta(db, senhas.atual); fecharJanela(); await recarregar(); })} />
        )}
        <Botao tipo="claro" texto="Cancelar" onPress={fecharJanela} />
      </Janela>
    </Tela>
  );
}

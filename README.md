# Escala

App Android para a transportadora montar a escala do dia seguinte de forma justa: cada viagem vale pontos, e quem tem menos carrega primeiro.

- `src/`: o app (Expo, React Native, TypeScript). Funciona inteiro sem internet, com os dados em SQLite no celular.
- `api/`: a API (Node 24, Fastify, Postgres). Só é necessária para usar mais de um celular, guardar na nuvem e dar o link aos motoristas.

## Rodar neste computador

```powershell
npm run web -- --port 8090
```

```powershell
npm --prefix api start
```

O app abre em http://localhost:8090. Sem `DATABASE_URL`, a API usa um Postgres embutido na pasta `api/dados`.

## Testes

```powershell
npm test
```

```powershell
npm --prefix api test
```

`npm run tipos` e `npm run lint` conferem o código do app; `npm --prefix api run tipos`, o da API.

## Colocar a API no ar

1. No Neon, crie um projeto na região AWS South America East 1 (São Paulo) e copie o endereço de conexão.
2. No Render, New > Blueprint, escolha este repositório. O `render.yaml` configura tudo e pede só o `DATABASE_URL`: cole ali, nunca no git nem em conversa.
3. As tabelas são criadas sozinhas na primeira partida. `/saude` responde `{"ok":true}` quando está no ar.

Noutra hospedagem com Node 24, suba o projeto inteiro (a API usa arquivos de `src/lib`) e siga `api/.env.exemplo`.

Quem pode usar (cobrança manual):

```powershell
npm --prefix api run admin -- listar
```

As outras ações estão no começo de `api/src/admin.ts`. Com o Postgres embutido, pare a API antes de usar.

## Cópia de segurança do banco

Crie `api/.env.backup` com uma linha, `DATABASE_URL=...`, o endereço do banco de produção. Depois:

```powershell
npm --prefix api run backup
```

Cada cópia é conferida antes de valer, e ficam as 90 mais novas em `escala-backups`, ao lado do projeto. Elas têm nomes, telefones e e-mails: não compartilhe. Para devolver uma cópia, aponte `DATABASE_URL` em `api/.env` para um banco **vazio** e rode:

```powershell
npm --prefix api run restaurar -- C:\caminho\escala-2026-01-01T10-00-00.json.gz
```

## Gerar o app para o celular

```powershell
.\gerar-apk.ps1 -Api https://endereco-da-api
```

Usa o JDK 17 e o Android SDK de `C:\Android` e a chave de `C:\Projetos\escala-chave`. Guarde uma cópia da chave fora deste PC: sem ela não dá para atualizar o app já instalado.

O endereço da API entra no app na hora de gerar, pela variável `EXPO_PUBLIC_API_URL`. Sem ela, o app sai sem a tela de conta e guarda tudo só no celular.

Depois de publicado, não mude `android.package` em `app.json`: o Android trataria como outro app, sem os dados.

## Como os celulares se entendem

Cada registro leva a hora da última mudança, e vale a mais nova. A escala de um dia é um registro só: se duas pessoas mexerem na mesma escala sem internet, fica a versão de quem salvou por último. Viagens e ajustes são registros separados e nunca se atropelam.

## Quem pode o quê

| | Dono | Equipe | Motorista |
|---|---|---|---|
| Entra com | e-mail e senha | convite, e-mail e senha | só o código, de um uso, que o dono gera em Ajustes, Motoristas |
| Escala, pontos, regras, cadastros | vê, muda e compartilha | vê, muda e compartilha | não vê |
| Viagens | todas | todas | informa as dele, no caminhão dele, e corrige até serem conferidas |
| Convites, link público, apagar conta | sim | não | não |

Quem barra é a API (`api/src/motorista.ts`), não só a tela: para o motorista, ela devolve apenas o que é dele, sem pontos, e refaz a conta de cada viagem que chega.
Viagem informada por motorista já conta no placar e fica marcada para conferir até o dono aprovar ou mudar.

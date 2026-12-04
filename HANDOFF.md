# BEAT Sports — Sistema de Torneios · Guia para quem vai desenvolver

Sistema de gestão de torneios de esportes de praia (futevôlei etc.) usado em
eventos reais. Este documento resume o que existe, como funciona e as regras do
projeto, para você continuar o desenvolvimento sem precisar do histórico das
conversas anteriores.

- Site em produção: https://tabela-beat-sport.vercel.app/
- Repositório: https://github.com/lfelipe1989/tabela-beat-sport (branch `main` → deploy automático no Vercel)
- Versões salvas: branches `versao-v1.0` e `versao-v1.1` (ver `VERSOES.md`)
- Idioma do produto e do dono: português do Brasil

## Regras do projeto (importante)

1. **O sistema de torneio é independente.** Ele convive no mesmo projeto Supabase de
   outro app (financeiro), mas não pode ler, escrever nem depender dele. Tudo do
   torneio fica no schema `beat_torneio`. Nunca mexer em outros schemas.
2. **Não alterar dados de eventos em andamento.** Há etapas ao vivo com resultados
   reais. Mudanças de banco devem ser **aditivas** (novas colunas/tabelas), nunca
   destrutivas, e testadas sem tocar nos dados existentes.
3. **Segredos nunca vão para o repositório nem para chats.** Senha de admin e chaves
   do Supabase ficam só nas variáveis de ambiente do Vercel / `.env.local`.
4. Alterações grandes: salvar uma versão (branch `versao-vX.Y` + entrada em
   `VERSOES.md`) para poder voltar atrás.

## Stack

- Next.js 14 (App Router), JavaScript puro (sem TypeScript), componentes client
- Supabase (Postgres) — schema `beat_torneio`
- Vercel (deploy automático a cada push na `main`)
- Sem biblioteca de UI: estilos em `app/globals.css`

## Variáveis de ambiente

Ver `.env.local.example`. Nomes usados no código:

| Variável | Uso |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | chave pública (leitura no navegador) |
| `SUPABASE_SERVICE_ROLE_KEY` | chave de serviço, **só no servidor** (rotas `/api`) |
| `ADMIN_PASSWORD` | senha do administrador |

No painel do Supabase, o schema `beat_torneio` precisa estar em
Project Settings → API → Exposed schemas.

## Como rodar

```
npm install
cp .env.local.example .env.local   # preencher com valores reais
npm run dev
```

## Estrutura do código

```
app/
  page.js                      início
  etapas/page.js               lista de etapas (cor de atividade: verde ≤10 min, amarelo ≤30, vermelho >30)
  etapas/[id]/page.js          ADM da etapa (duplas, sorteio, resultados, estimativa de duração)
  etapas/[id]/ver/page.js      visualização pública (somente leitura, atualiza a cada 15 s)
  etapas/[id]/lancar/page.js   lançamento de resultado pelo árbitro (link com token)
  atletas/, ligas/, ranking/   cadastros e ranking
  api/                         rotas do servidor (usam a service role key)
components/MatchMeta.js        numeração dos jogos e "Vencedor → / Perdedor →"
lib/bracketEngine.js           MOTOR do torneio (toda a lógica de chaveamento)
lib/ranking.js                 pontuação por colocação
lib/supabaseClient.js          cliente do navegador (anon key)
lib/supabaseAdmin.js           cliente do servidor + autorização
lib/adminClient.js             pede/guarda a senha de admin no navegador (sessionStorage)
supabase/schema.sql            schema completo; migracao-atividade-etapas.sql = gatilhos de atividade
```

## Banco de dados (schema `beat_torneio`)

Tabelas: `atletas`, `ligas`, `etapas`, `etapa_participantes`, `etapa_resultados`,
`etapa_tokens`, `pontos_colocacao`, `categorias`. Views: `ranking_geral`,
`ranking_por_liga`.

Colunas de `etapas` que importam:
- `formato`: `grupos_eliminatoria`, `eliminatoria_simples`, `grupos_apenas`, `dupla_eliminatoria_ate_semi`
- `status`: `planejada` → `em_andamento` → `finalizada`
- `disputa_terceiro`, `modo_ranking`, `liga_id`, `data_evento`
- `estado_chaveamento` (JSON): todo o estado do torneio (grupos, jogos, chave, campeão)
- `atualizado_em`: atualizado por gatilhos (`etapa_atividade`, `etapa_toque_participantes/resultados`); alimenta a cor de atividade
- `nivel_jogo`, `tempo_medio_jogo`, `quadras`: estimativa de duração (v1.1)

No evento real, as duplas foram cadastradas como **um único atleta com o nome da
dupla** (não há cadastro individual por atleta).

## Autenticação

- **Admin:** cabeçalho `x-admin-password` (confere com `ADMIN_PASSWORD`). O navegador
  pede a senha e guarda em `sessionStorage`.
- **Árbitro:** link `/etapas/[id]/lancar?t=<token>`; o token vem de `etapa_tokens` e
  vale só para aquela etapa (cabeçalho `x-etapa-token`). Pode lançar resultado, não
  altera estrutura da etapa.
- Escrita sempre passa por rotas `/api` com service role; o navegador só lê com a anon key.
- `authorizeEtapaAction` (em `lib/supabaseAdmin.js`) devolve o escopo: `admin` ou `token`.

## Motor do torneio (`lib/bracketEngine.js`)

Estado em JSON (`estado_chaveamento`): `groups`, `groupMatches`, `bracket`
(`rounds`, `thirdPlaceMatch`), `champion`, `qualifiersPerGroup`, `extraQualifiers`;
ou `doubleElim` (`winners`, `losers`, `semifinals`, `finalMatch`, `thirdPlaceMatch`).
Partida: `{ id, teamA, teamB, sets, winner, auto? }`. BYE é um participante de
verdade com id `BYE::n`.

Conceitos principais:
- **Jogo liberado assim que as duas duplas estão definidas**, sem esperar a rodada.
- **BYE:** jogo contra BYE já nasce com vitória automática da dupla real (`auto: true`),
  editável. É possível trocar um BYE por uma dupla depois do sorteio (`placeTeamOnBye`).
- `reconcileMatch`: ao recalcular a chave, mantém a partida se as duplas são as mesmas;
  se mudaram, zera.
- `advanceBracket` / `advanceDoubleElim`: reconstroem a chave a partir dos resultados.
  Na dupla eliminação, a semifinal evita rematch da última rodada da chave dos vencedores.
- `normalizeTorneio`: atualiza estados antigos ao carregar.
- `applyMatchResult` / `findMatch`: lançamento de resultado **no servidor**.
- `bestNextPlaced` + `generateKnockoutFromGroups(..., extraQualifiers)`: classificação
  dos melhores 3ºs (ou próximos colocados) no formato grupos + eliminatória.
- `buildMatchGraph`: numeração dos jogos e origem/destino de cada dupla.
- `estimateSchedule`: estimativa de duração (ver abaixo).

### Lançamento de resultado e concorrência

`POST /api/etapas/[id]/jogo` aplica o resultado de **um jogo** sobre o estado mais
recente do banco (evita que um árbitro com a página desatualizada apague o resultado
de outro). Responde 409 se as duplas do jogo mudaram, 404 se o jogo não existe, e
bloqueia etapa finalizada. As telas fazem polling (ver 15 s, lançar 20 s).

### Estimativa de duração (v1.1)

`estimateSchedule` simula o torneio com duplas fictícias e divide os jogos em "ondas"
(jogos que só dependem de resultados já concluídos). Cada onda ocupa
`ceil(jogos / quadras)` horários de jogo; duração = horários × tempo médio. Jogos
contra BYE não contam. É levemente pessimista (a próxima onda só começa quando a
anterior termina) — decisão consciente do dono. Uma simulação jogo a jogo foi
oferecida e recusada por enquanto.

## Testes

Não há suíte automatizada. Na prática, o motor foi validado com simulações em Node
(copiando `bracketEngine.js` para `.mjs`) e conferindo o estado real de etapas no banco.
Um bom primeiro passo para quem assume: criar testes do motor (chaves de 4 a 32 duplas,
com e sem BYE, 3º lugar, dupla eliminação, melhores 3ºs).

## Ideias / pendências conhecidas

- Testes automatizados do motor.
- Estimativa de duração jogo a jogo, considerando quadras vagas adiantando jogos.
- Total do evento somando todas as categorias (hoje a estimativa é por categoria).

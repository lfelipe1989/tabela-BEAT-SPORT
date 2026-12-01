# Versões do sistema BEAT Sports (Tabela de Torneios)

Cada versão é uma "foto" do sistema num momento estável. Se uma alteração
der problema, dá para voltar para a última versão boa.

## Como registrar uma nova versão (combinado)
De vez em quando, antes de começar mudanças grandes ou depois de validar
algo em evento, pedir ao Claude: **"registra a versão"**. Ele cria uma
ramificação `versao-vX.Y` no GitHub apontando para o commit atual e
acrescenta a entrada abaixo neste arquivo.

## Como voltar para uma versão
1. **Rápido (Vercel):** painel do projeto → Deployments → achar o deploy do
   commit da versão → ⋯ → **Promote to Production** (ou Rollback).
   Não mexe em código, volta em segundos.
2. **No código (GitHub):** pedir ao Claude "volta para a versão vX.Y". Ele
   restaura os arquivos daquela ramificação em cima da `main`.

O banco de dados (Supabase) **não volta junto** com o código. As mudanças de
banco feitas até aqui só adicionam coisas (colunas/gatilhos), então o código
de versões antigas continua funcionando com o banco atual.

---

## v1.0 — 31/10/2026 (commit 06e52c0, ramificação `versao-v1.0`)
Versão usada e validada no evento **Rei da Selva – Edição SC**.

**Formatos de etapa:** grupos + eliminatórias (com opção de melhores 3ºs/4ºs),
eliminatória simples, somente grupos, dupla eliminação até a semifinal.
Disputa de 3º lugar opcional em todos.

**Torneio:**
- Jogos liberados assim que as duas duplas estão definidas (sem esperar a rodada).
- Jogos contra BYE já nascem com a vitória da dupla real (editável); BYE pode
  ser trocado por uma dupla depois do sorteio.
- Edição de dupla e adição/remoção de dupla com o torneio iniciado.
- Classificados por grupo editáveis até gerar o mata-mata.
- Numeração dos jogos e "Vencedor → / Perdedor →" (origem e destino de cada dupla).

**Links e segurança:** links por etapa — `/ver` (só visualização, atualiza
sozinho) e `/lancar?t=…` (árbitros). Resultado lançado no servidor jogo a jogo
(dois árbitros não apagam o resultado um do outro) com aviso de falha de internet.

**Painel:** lista de etapas com cor por movimentação (verde ≤10 min, amarelo ≤30,
vermelho >30). Ranking geral/por liga, ligas, atletas, zerar ranking.

**Banco (schema `beat_torneio`, Supabase compartilhado):**
tabelas `atletas`, `ligas`, `etapas` (inclui `estado_chaveamento`, `modo_ranking`,
`liga_id`, `disputa_terceiro`, `atualizado_em`), `etapa_participantes`,
`etapa_resultados`, `etapa_tokens`, `pontos_colocacao`, `categorias`; views
`ranking_geral` e `ranking_por_liga`; gatilhos `etapa_atividade` e
`etapa_toque_*` (atualizam `atualizado_em`). Scripts em `supabase/`.

---

## v1.1 — 30/11/2026 (commit 8860d61, ramificação `versao-v1.1`)
Tudo da v1.0 + **estimativa de duração da categoria**.

- Card "⏱️ Estimativa de duração" no ADM da etapa: nível (Iniciante 30 min,
  Intermediário 25, Avançado/Livre 25, Profissional 20, Personalizado), tempo
  médio por jogo e quadras disponíveis → total de jogos, horários de jogo e
  duração (com detalhe por fase em grupos + eliminatória). Jogos contra BYE
  não contam. Atualiza sozinho ao mudar duplas/formato/classificados.
- Banco: colunas novas em `beat_torneio.etapas`: `nivel_jogo` (text),
  `tempo_medio_jogo` (int), `quadras` (int). Só adição, não afeta a v1.0.
- Para voltar à v1.0: usar o branch `versao-v1.0` (as colunas novas podem ficar).

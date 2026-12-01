# Contrato 12.4 — lacunas do bot (Início, Finanças, Cartão, Metas)

Data: 2026-12-01. Decisão da sessão sob o guarda-chuva do item 12 aprovado (dono ausente; dono veta ao voltar). Fase: `docs/superpowers/specs/2026-11-25-item-12-bot-v2-fases.md` (12.4). A parte Finanças (categorias e "últimos 15" no editar/apagar) já veio na 12.1c — aqui entra só a leitura de lançamentos recentes.

## D1 — Leituras novas (leitura pura, sem rascunho de gravação)
- **insights** — frases: "meus insights", "o que o lumen viu", "o que o lumen andou vendo". Via `InsightsService.list` (igual ao GET /insights da tela — vazios, calcula na hora). Até 10 linhas `- <mensagem>`; WARNING ganha o sufixo ` · atenção`, CRITICAL ` · crítico`; `+N outros`; vazio = `Nenhum insight no momento.` **"meus avisos" continua sendo dos alertas (12.3)** — insights não rouba a palavra.
- **forecast** — frases: "minha previsão", "previsão", "como vai fechar o mês", "como fecha o mês", "previsão do saldo". Via `ForecastsService.getCurrent` (a última, ou calcula na hora como a tela — nunca devolve vazio). Texto: `Sua previsao: saldo de R$ X em dd/mm — <risco>.` Rótulos: LOW `janela tranquila`, MEDIUM `fique de olho`, HIGH `risco alto`.
- **recent_transactions** — frases: "últimos lançamentos", "meus últimos lançamentos", "lançamentos recentes". Os 10 mais recentes DO OWN userId (data desc, createdAt desc), linha igual à da lista dos 15 do editar/apagar; vazio = `Nenhum lançamento ainda.` Não confunde com "gastos do mês" (spend_total) nem com "o que vence".
- **goal_history** — frases: "histórico de aportes da meta X", "histórico da meta X", "aportes da meta X". `GoalsService.listContributions` (serve até meta concluída; visão do grupo é a do serviço, o motor não amplia). Sem nome no corpo: pergunta com lista numerada das metas do dono (máx 5, padrão 12.2 — número escolhe, texto vira busca nova); a escolha devolve INFO e fecha a sessão (kind de escolha `GOAL_PICK`, espelha o `CARD_PICK` de leitura da 9b). Sem achar: `Não achei meta com isso.` Mostra os 10 aportes mais recentes: `- dd/mm · R$ X · você` (ou `· <primeiro nome>` de contribuidor do grupo), `+N outros`.

## D2 — Escrita de cartões (serviço da tela, rascunho + confirmar)
- **set_default_card** — "definir nubank como cartão padrão", "tornar nubank o padrão", "quero o nubank como padrão". **Exige a palavra "padrão"** ("cartão nubank" sozinho continua sendo a leitura da 9b-2). Nome resolve nos cartões ATIVOS (contém normalizado, igual 9b): um → prévia; vários → lista numerada (`cardChoice`); nenhum → `Nao achei cartao com isso.` + lista dos ativos. Apply: `CreditCardsService.makeDefault` (409 do serviço passa como mensagem).
- **archive_card** — "arquivar cartão nubank", "arquiva o nubank" (exige o verbo "arquivar", palavra hoje sem dono). Mesma resolução. Prévia avisa: `O cartao sai da lista, mas nada e apagado. O bot nao desarquiva — para desfazer, use a tela.` Apply: `CreditCardsService.archive` (padrão não arquiva: o 409 `Promova outro cartao antes de arquivar o padrao.` passa como mensagem; arquivado de novo = idempotente pelo serviço).

## D3 — Retirar de meta (espelho do aporte)
- **withdraw_goal** — "retirar 200 da meta viagem", "tirar 200 da viagem" (verbo `retirar/tirar` + valor + alvo, espelhando o aporte: valor que falta é perguntado uma vez com o parser de valores; o alvo busca só em METAS ACTIVE — reserva não tem retirada, a tela não tem). Rascunho `GOAL_WITHDRAW` com os mesmos campos do `CONTRIBUTION` (goalId/goalTitle/amountCents/candidateIds): prévia `Retirar da meta: R$ 200,00 de "Viagem" (saldo atual: R$ 800,00).` Apply: `GoalsService.withdraw(userId, goalId, { amount })` — guardas do serviço (saldo insuficiente etc.) passam como mensagem conhecida.

## D4 — Fiação no motor
- Injeções novas: `InsightsService` (dep 18) e `ForecastsService` (dep 19) — construtor passa a 19 args; specs/harnesses atualizam. Retirar/histórico usam o `GoalsService` (dep 6) já injetado; cartões, o `CreditCardsService` (dep 11); `recent_transactions` lê `prisma.transaction` com userId direto, como as outras leituras.
- Módulo puro novo `lacunas-texts.ts`: textos/perguntas/linhas das quatro leituras e dos dois rascunhos de cartão (tudo D8-neutro, valores via `formatCurrency`-existente do motor).

## D5 — Menu e ajuda
Raiz continua com 8 áreas. Opções novas: Início — "💡 Meus insights", "🔮 Minha previsão"; Finanças — "🧾 Últimos lançamentos"; Cartão — "⭐ Definir cartão padrão", "🗄️ Arquivar cartão"; Metas — "↩️ Retirar de uma meta", "📜 Histórico de aportes". Ajuda ganha as seções com as frases novas (todas casam no matcher — `teaching-texts.spec`).

## D6 — App
`DraftKind` recebe `GOAL_WITHDRAW`, `CARD_DEFAULT`, `CARD_ARCHIVE`, `GOAL_PICK`; `PendingField` recebe `cardChoice` (rótulo "cartão"); `goalChoice` já existe com rótulo "meta". O cartão mostra as linhas do backend como sempre.

## D7 — Gates e tom
Sem gate de plano (nenhuma dessas escritas cria registro novo; leitura nunca tem gate). Respostas sem emoji (emoji só em menu/ajuda, regra do menu guiado).

## D8 — Isolamento (regras invioláveis de 2026-11-14)
Todo serviço novo recebe SEMPRE o userId do token; `describe 14` no `isolation.spec.ts` cobre: segredos de insight/forecast/meta por dono, escolha forjada (id de meta de B no rascunho de A), confirmar forjado dos rascunhos novos, `goal_history` não mostra meta de B, `recent_transactions` só do dono.

## D9 — Fora
Desarquivar cartão (a tela também não tem isso no bot), retirada de RESERVA (a tela não tem), forçar refresh de insights, marcar insight como lido, histórico de acerto da previsão (`ForecastSnapshot`), escrita por similaridade, "o que você recomenda" com IA (Selah fora do bot até 12.8).

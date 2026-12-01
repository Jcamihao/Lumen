# 12.4 — Lacunas no bot (resultado)

Data: 2026-12-01. Branch `feat/bot-lacunas-12-4` (base develop `693bb67`), commits `11864bf` (feat), `0438de5` (test harness 19 args), `24ad863` (fix DI). Contrato: `docs/superpowers/specs/2026-12-01-conversa-contrato-item-12-4.md` (D1–D9, decisão da sessão — dono veta ao voltar). Sessão única (Qwen), tudo `nice -n 19 ionice -c3`, jest `--maxWorkers=2` (mutante/e2e com 1).

## O que entrou
- **Leituras novas (D1/D2):** "meus insights" (lista 10 + "+N outros", rótulos · atenção/· crítico), "minha previsão" (`Sua previsão: saldo de R$ X em dd/mm — <rotulo de risco>`, `getCurrent` nunca devolve vazio), "ultimos lancamentos" (10 linhas `dd/mm · descricao · R$`, "+N outros" pelo `transaction.count` real). Modulo puro `lacunas-texts.ts` com os textos e guards de rascunho.
- **Histórico de aportes (D3):** `goal_history` busca em TODAS as metas do dono (inclusive concluídas); meta única = INFO direto; mais de uma = escolha numerada (sessão com `kind GOAL_PICK`); número/texto resolve, sem acerto re-pergunta; id plantado de outra conta nunca chega ao `listContributions` (guarda do serviço + filtro duplo). Linha `- dd/mm · R$ X · você|<nome do grupo>`.
- **Retirar de meta (D4):** `withdraw_goal` com rascunho `GOAL_WITHDRAW` espelhando o aporte (prévia com valor + saldo atual, confirmar grava pelo `GoalsService.withdraw` — guardas 404/400 do serviço viram a mensagem do bot, nada de saldo negativo).
- **Cartão padrão e arquivar (D5/D6):** `set_default_card`/`archive_card` com rascunhos `CARD_DEFAULT`/`CARD_ARCHIVE` e escolha numerada `CARD_PICK` encadeada (propósito no draft); o 409 do serviço ("Promova outro cartao antes de arquivar o padrao.") passa como resposta; prévia de arquivar avisa que nada é apagado e o bot NÃO desarquiva (desfazer = tela).
- **Matcher (`intent.matcher.ts`):** tabela de leituras novas que NÃO rouba "meus avisos" dos alertas; `withdraw` não pega "tirar limite/teto" (guarda no token seguinte + limite de 6 palavras); `set_default_card` exige a palavra "padrao" e rejeita leituras ("qual meu cartao padrao"); `archive_card` verbo novo; histórico com skip de ligadores ("da meta viagem" → "viagem").
- **Menu e ajuda (D7):** 7 opções novas (Início: insights/previsão; Finanças: últimos lançamentos; Cartão: padrão/arquivar; Metas: retirar/histórico) e as frases na ajuda. Front: 4 `DraftKind`s novos (união apenas, sem switch a tocar).
- **Motor:** deps 17→19 (`InsightsService`, `ForecastsService`); `PendingAnswer` ganhou saída `CLOSE` (escolha de leitura fecha a sessão e devolve INFO).

## Verificações
- tsc limpo (com `npx prisma generate` antes — drift do schema do 13 de novo); `nest build` ok (cuidado: `dist/tsconfig.build.tsbuildinfo` defasado emitia JS velho — apagar e reconstruir antes de confiar no dist).
- Backend **186 suítes / 4248 testes**; conversa **2207 × 3 fusos** (UTC/SP/Tóquio); parsers 1103.
- Specs novas: `lacunas-texts.spec.ts` (8), `lacunas.service.spec.ts` (18), `intent.matcher.lacunas.spec.ts`, isolamento `describe 14` (97/97 no arquivo; A/B/C sem segredo cruzado em leitura, histórico, retirada, padrão e arquivar, com id plantado).
- **Mutantes 20/20 mortos** (17 na 1a roda + 3 no reteste com contexto único e 2 casos de spec novos): `~/tmp-lumen/mutantes-12-4*.sh` (cópias aqui).
- **Integração real descartável 37/37 rc=0** (`integrar-12-4.sh` + `integracao-12-4.mjs`; bins PG18/Redis8 5546/6392 + backend real 3100, derrubado no fim): "+2 outros" com 12 lançamentos reais, histórico com escolha e texto-busca, retirada com saldo conferido por psql (`130.00`), guarda de saldo do serviço, cartão padrão/arquivar com 409 do padrão, isolamento B, confirmação forjada = 404, DUPLICATE por messageId, eventos `goal_history`/`withdraw_goal` gravados. Plano elevado por `INSERT INTO "Subscription"` GRANT/ACTIVE/INDIVIDUAL (o plano mora em Subscription, não em User).
- karma **627/628** — a única falha é a conhecida da sessão Familia (`EnvelopesCardComponent "dono escolhe quem recebe e salva"`, pré-existente da develop, nada a ver com a 12.4). `ng build` ok.
- `git diff develop...HEAD -- backend/prisma/` vazio (sem mudança de schema; sem migration nova).

## NÃO verificado
- Telegram/WhatsApp reais (limite antigo das fases do bot).
- Visual dos rascunhos novos no app em tela estreita (só karma/build).
- "arquivar" de cartão com lançamentos futuros/parcelas (a guarda do serviço não olha isso; comportamento da tela, não do bot).
- Push develop+tags: sem credencial nesta máquina (retry no fechamento, registrado no HANDOFF).

## Lições
- **Jest nunca pega fiação de DI do Nest:** `InsightsModule`/`ForecastsModule` faltando no `imports` do `ConversationModule` passou em todos os 4248 testes e só apareceu no boot da integração (`UnknownDependenciesException ... InsightsService at index [17]`). Fix `24ad863`. Integração real continua sendo o que pega isso.
- `tsbuildinfo` defasado faz `nest build` emitir JS velho: apagar `dist/tsconfig.build.tsbuildinfo` e reconstruir antes de confiar no dist.
- O "tirar teto do nubank" antigo nunca esteve na lista de frases de limpar-limite — o guard de withdraw devolve null e a frase cai no Selah (esperado do contrato; coberto por spec).

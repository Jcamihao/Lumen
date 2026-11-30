# Revisao lote 2: tasks + installments

Data: 2026-11-30. Conferido por: Claude Sonnet 5.5 (agente principal). Base: 812744f..HEAD.

## Resultado
Refatoracao sem mudanca de comportamento. Comparacao linha a linha com os originais: sem diferenca.

- tasks: list (where, ordem, include, serialize), create (relacoes do dono com os mesmos 404 e mensagens, defaults, subtarefas, Decimal, completedAt, touch), serializeTask (Number/null). Identicos.
- installments: list (materializeDue, touch se created>0, filtro userId, ordem, conversoes Number, paidAmount/remainingAmount), create/createForConversation (mesmas validacoes, mesma data via toYmd, mesmo plano e centavos), afterCommit (materializar e touch depois do commit, falha de cada etapa vira flag, nunca sobe nem repete, log so com nome do erro), transacao/lock/userId do dono em writePurchase, entitlement antes do plano. Identicos.
- DI/consumidores: construtores inalterados; modulos, controllers, conversation.service e assistant continuam usando TasksService/InstallmentsService. `toInstallmentResponse` era exportada do service mas nao tinha consumidor externo.
- Tamanhos: todos os arquivos <=120 linhas, funcoes <=20.

## Defeitos corrigidos
1. Ciclo de import so de tipo write-purchase <-> purchase-row (e plan-purchase): `PurchaseSchedule` movido para `persistence/purchase-schedule.ts` (641af7a).
2. Import sem uso `buildSubtaskRows` em tasks.service.ts removido.

## Mutantes: 70 injetados, 70 mortos (63 de cara, 7 mortos apos novos testes), 0 sobreviventes, 0 equivalentes
Cobertos: userId removido/trocado em list, findTask, where da listagem, create-data, relacoes (categoria/meta de outro usuario), findOwned, categoria financeira, hoje do dono, linha da compra, cartao, lock; ordem (tasks e installments, 3 campos); filtros; defaults de create; recorrencia; Decimal; serializacao Number/null; centavos (parcela, ultima, floor); data/anchorDay/nextDueDate; afterCommit (flag, propagacao de falha, userId, nomes de log); entitlement; touch em list/remove/create; uncertain/callbackFinished.

Sobreviventes iniciais (7) e testes que os mataram:
- recurrenceRule dropped
- remaining max
- paid >=
- roundToCents
- toCents floor
- refresh log name
- mat log name
Testes novos: `tasks/tasks.create.recurrence.spec.ts`, `installments/installments.list.rounding.characterization.spec.ts`, `installments/installments.receipt-and-log.characterization.spec.ts`.

## Numeros verdes (2026-11-30, Claude)
- `npx jest src/tasks src/installments`: 20 suites, 172 testes.
- TZ=UTC, America/Sao_Paulo, Asia/Tokyo: 172/172 em cada.
- 15 execucoes seguidas em UTC: 15/15 verdes.
- `npx tsc --noEmit`: vazio.

## NAO verificado
- Banco real/Postgres: tudo com Prisma mockado. Lock real (FOR NO KEY UPDATE) e commit real nao exercitados aqui.
- Queda real no commit: coberta so por mock de `$transaction` (installments.persist.tx.spec).
- `graphify update .` nao rodado (worktree leve).
- Mutantes de update/remove de tasks e do materializador: fora do escopo do lote.

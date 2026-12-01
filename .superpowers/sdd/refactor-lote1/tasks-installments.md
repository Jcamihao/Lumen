# Revisao refactor lote 1: TasksService.update e InstallmentsService.persist

Data: 2026-11-30. Revisor: Claude Sonnet 5.5 (agente). Commits revisados: fe4a268..9cf25d5.

## Veredito
Comportamento preservado. Nenhum defeito real encontrado. Nenhuma mudanca em codigo de producao.

## Conferencia linha a linha (installments)
- Divisao: `Math.round(total*100)` em centavos; parcela = `Math.round(cents/n)`; a ULTIMA absorve a sobra (`total - parcela*(n-1)`). Soma = total exato. Round e o original; floor/ceil mudam resultado (mutantes mortos). Se parcela ou ultima < 1 centavo: 400 com a mesma mensagem.
- Ordem das validacoes igual: entitlement, descricao, total, parcelas, categoria (dono + EXPENSE), plano, fuso, janela.
- Datas: parseDateOnly e utcDate (meia-noite UTC), `anchorDay` = dia UTC do 1o vencimento (dia 31 e fim de mes tratados pelo materializador, fora do escopo). Hoje = localToday no fuso do usuario, um unico relogio. `notBefore: today` antes da janela (mes passado ate +2 anos), mensagens e erros iguais.
- Transacao: lock do User e resolucao do cartao pelo mesmo tx, create no tx, `userId` do token, flag callbackFinished para InstallmentWriteUncertainError. Efeitos pos-commit (materializar, touchUserData) continuam em afterCommit, fora da transacao.
- Limitacao aceita: com n parcelas a ultima pode diferir ate (n-1)/2 centavos da demais (regra original).

## Conferencia (tasks)
- buildUpdateData equivale ao objeto original (categoryId null passa direto; validateRelationships trata null como falsy, equivalente ao antigo `null -> undefined`).
- Conclusao: isCompletingNow (DONE e antes != DONE), completedAt (DONE=now, outro status=null, sem status=undefined), sequencia de habito (em dia <= dueDate, senao 1; longest = max).
- Spawn so com transicao para DONE, `isRecurring` e regra. Proxima data: map de regras nomeadas + `Nd/Nw/Nm/Ny` + padrao semanal, igual ao switch original.
- `buildNextOccurrence` devolve dueDate `null` sem regra: INALCANCAVEL, pois o spawn exige `task.recurrenceRule` truthy. Equivalente (t33, t34).
- Categoria/meta de outro usuario: 404 com as mesmas mensagens; filtro `userId` mantido em findTask, categoria e meta.
- DI: sem providers novos; modulos intactos. Consumidores (assistant, conversation) usam so a API publica, inalterada.

## Tamanhos
- Novos: todos <= 47 linhas. Funcao > 20 linhas: `writePurchase` (~30, callback da transacao). Registrado, nao corrigido (refactor fora do pedido).
- Services: tasks.service.ts 170 e installments.service.ts 208 linhas, por metodos fora do escopo (list/create/serialize; list/afterCommit/remove). So registro.
- Duplicacao: `toISOString().slice(0,10)` em createForConversation duplica `toYmd` (preexistente). Imports de write-purchase.ts fora de ordem (cosmetico).

## Mutantes (68 aplicados, 1 por vez, jest src/tasks src/installments, revertidos)
Sobreviventes na 1a rodada e destino:
- i2 ceil em plan.ts (0,07*100=7,000000000000001): MATOU com teste 0,07 em 3x.
- i10 userId removido do create (killed por tsc, o filtro inicial so olhava "Tests failed"); teste novo tambem cobre.
- i11, i12, i13 lock/cartao/create fora do tx: MATOU (installments.persist.tx.spec.ts).
- i24 fuso fixo UTC: MATOU (Toquio dia 16).
- i25 categoria sem filtro de dono: MATOU.
- i26 total <= 0,01: MATOU (mensagem da regra de parcela).
- t3 sem exigir isRecurring no habito: MATOU. t4 `<` no lugar de `<=`: MATOU (prazo exato). t15 spawn sem regra: MATOU. t21 userId fora da proxima: killed por tsc e teste. t27 sem lowercase: MATOU ("DAILY"; o teste " WEEKLY " nao matava pois cai no padrao semanal).
Equivalentes:
- t25 fallback `['d',7]` = `['w',1]`: mesma data.
- t33, t34 dueDate com regra ausente: inalcancavel (spawn exige regra).
Demais (centavo ultima/primeira, floor/round, n+-1, data/anchorDay, userId, fora da tx, status, completedAt, spawn sem isRecurring, proximas datas, filtros de dono, janela, limites): mortos pelos testes existentes.

## Testes adicionados (commits separados)
- 45ad16c installments.persist.mutants.spec.ts
- 5086237 installments.persist.tx.spec.ts
- 0f62692 tasks.update.mutants.spec.ts

## Verde (2026-11-30, conferido pelo agente)
- jest src/tasks src/installments: 138 passed (era 127).
- TZ=UTC, America/Sao_Paulo, Asia/Tokyo: 138 passed cada.
- 15 execucoes seguidas em UTC: 15/15 verdes.
- tsc --noEmit: vazio. git status limpo apos mutantes.

## NAO verificado
- Banco real/integracao em contêiner (so mocks de Prisma).
- Dia 31 / fim de mes na geracao das parcelas seguintes (materializador, fora do escopo).
- Comportamento sob concorrencia real do lock.

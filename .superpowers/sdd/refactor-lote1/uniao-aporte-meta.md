# Uniao: aporte recorrente de meta (item 13, fatia 2)

Data: 2026-11-29. Conferido por: Claude Sonnet 5.5 (agente principal, sem subagente).
Branch: teste/uniao-refactor-item13. Arquivo: backend/src/life-engine/workers/goal-recurring-contributions.ts

## Fidelidade ao develop (processRecurringGoalContributions)
Conferido linha a linha, sem divergencia de logica: day<1 retorna 0; busca ACTIVE + recurringAmount not null + recurringDay; por meta, transacao com lockGoalRow ANTES de findUnique; guardas (existe, ACTIVE, recurringAmount != null, recurringDay === dia) devolvem null; saldo novo sobre o saldo relido; ACHIEVED so com alvo e saldo >= alvo; goal.update + Transaction TRANSFER (userId, linkedGoalId); notificacao e log depois do commit e so se aplicou; retorno = aplicadas.
Pulse: pulse-user.processor.ts usa o retorno de contributeDue como autoContributions; pulse-scan.processor.ts soma outcome.autoContributions. Igual ao develop (soma por usuario).

## Mutantes (34, rodando npx jest src/life-engine)
Mortos: 34. Sobreviventes: 0. Equivalentes: 0.
Lista: sem lock; lock com id errado; sem releitura; calculo sobre saldo da busca; sem cada guarda (meta, ACTIVE, recurringAmount, dia); dia !==; >= vira > e <=; ACHIEVED sem alvo; alvo === null; userId trocado; sem linkedGoalId; tipo INCOME; valor x2; saldo sem somar; status nao gravado; update com where errado; notifica sem aplicar; notifica antes do commit; sem notificacao; titulo concluida falso; retorna devido; conta sem aplicar; day<0; day<2; sem return no day<1; sem log; findMany sem userId; findMany sem ACTIVE.
Nota: o mutante "sem log" so foi morto pelo teste novo (rodada inicial invalida por sintaxe, refeita com String()).
Teste novo: goal-recurring-contributions.invariants.spec.ts. Os 6 testes do develop sozinhos nao matariam day<1, alvo, userId, linkedGoalId, ordem/commit, contagem.
Defeitos reais: nenhum.

## Verde
TZ=UTC, America/Sao_Paulo, Asia/Tokyo: 61/61 cada. 15 execucoes seguidas em UTC: 15/15. npx tsc --noEmit: vazio.

## NAO verificado
- Concorrencia real (lock em Postgres): so fake de tx; FOR NO KEY UPDATE nao exercitado em banco.
- Formatacao de moeda (Intl) alem de BRL; texto da notificacao so parcialmente conferido.
- Suite fora de src/life-engine.

# Integracao em Postgres descartavel (dinheiro)

Prova com banco real o que os testes unitarios so simulam: a trava `FOR NO KEY UPDATE` do aporte de meta
(manual e recorrente ao mesmo tempo) e a reivindicacao atomica dos materializers (conta fixa e parcela).

```bash
docker run -d --rm --name lumen-int-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=lumen_int -p 127.0.0.1:<porta livre, conferida com ss -ltn>:5432 postgres:16-alpine
export DATABASE_URL='postgresql://postgres:pw@127.0.0.1:<porta>/lumen_int?schema=public'
cd backend && npx prisma migrate deploy && TZ=UTC npx jest --config test/integration-db/jest.config.js
docker stop lumen-int-pg   # --rm remove; confira com ss -ltn que a porta ficou livre
```

Nunca aponte para um banco que nao seja descartavel: o teste cria usuarios e lancamentos. Fica fora do `npm test` de proposito.

Verificado em 2026-11-30: 4 de 4 verdes. Mutantes: sem `lockGoalRow` no aporte recorrente e sem o lock no `GoalsService.contribute` fazem 1 teste falhar cada.

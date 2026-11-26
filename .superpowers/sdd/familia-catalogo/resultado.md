# Item 13, fatia 1 — catálogo FAMILY e "grupo" (resultado)

Data: 2026-11-26. Branch: feat/familia-catalogo (base develop 0679611 + docs 586307f). Implementação: haiku. Revisão: sonnet. Conferência independente, mutantes e integração real: agente principal (Claude Sonnet 5.5).

## O que mudou
- Enum Prisma `BillingPlan` ganhou `FAMILY` (migration `20261126120000_plano_familia`, `ADD VALUE IF NOT EXISTS`).
- Catálogo: FAMILY (rótulo "Família", 4 vagas, 15 cartões, 600 perguntas/mês, R$ 34,90/mês e R$ 300/ano, `sellable: false`, rank 3). Compartilhado passa de 2 para 4 vagas pelo mesmo preço. `GROUP_PLANS` e `isGroupPlan`.
- Todo ponto que decidia grupo por `=== 'SHARED'` agora usa plano de grupo (SHARED ou FAMILY): `AccessScopeService`, `EntitlementsService` (membro herda a linha de grupo do pagador; Individual nunca empresta), `BillingService`, `GroupService`. Vagas vêm do catálogo pela assinatura de grupo ativa do pagador (`groupSeatsOf`, maior capacidade), não da coluna `Subscription.seats`. Plano caído mostra a capacidade do Compartilhado, como antes.
- Checkout não aceita FAMILY (DTO e guarda `sellable`). Concessão admin (API) aceita FAMILY (decisão T1).
- Frontend: tipo `FAMILY`, rótulo "Família", aviso de membro vale para os dois planos de grupo.

## Números verdes (2026-11-26, conferidos pelo agente principal)
- `tsc` backend limpo; frontend `tsconfig.app.json` e `tsconfig.spec.json` limpos (rodados pelo haiku).
- billing + access-scope + credit-cards: 13 suítes, 330 testes em UTC, America/Sao_Paulo e Asia/Tokyo.
- Mutantes (haiku, 9): 9 mortos, 0 sobreviventes. Os 8 sugeridos pelo revisor foram cobertos.
- Integração real: Postgres 16-alpine descartável (porta 56731, conferida livre antes e depois), `prisma migrate deploy` de todas as migrations, enum com `{INDIVIDUAL,SHARED,FAMILY}`; GroupService e EntitlementsService reais: FAMILY e SHARED aceitam 3 membros além do pagador e recusam o 4º; membro herda o plano; Individual não gerencia grupo; corrida de 5 aceites simultâneos deixa exatamente 3 (5 execuções seguidas, 4/4 verdes). Contêiner removido, porta sem listener.

## Revisão sonnet
0 graves. Riscos de teste (vagas iguais nos dois planos, fake sem filtro `in`, falta de SHARED+FAMILY juntos) e nits (duplicatas, migration idempotente, comentários) corrigidos.

## Limitações aceitas / documentadas
- `createGrant` aceita FAMILY (e SHARED) para quem já é membro ativo de outro grupo: a pessoa vira pagadora e membro. Pré-existente no SHARED; não tratado aqui.
- `Subscription.seats` de linhas SHARED antigas continua 2; nada lê a coluna para decidir.
- O admin (tela) só concede INDIVIDUAL; FAMILY só por API até haver seletor.
- Título de membro Família: "Plano Família de <nome>".

## NÃO verificado
- Specs do frontend (Karma/ChromeHeadless não roda aqui: faltam libnspr4, libnss3, libasound); só compilam.
- Telas no navegador; lint; suíte completa do backend (só billing, access-scope, credit-cards; repetição 15/30x não feita).
- Armadilha de ambiente: `backend/node_modules` compartilhado com a pasta principal faz o `prisma generate` de um lado sobrescrever o client do outro. Neste worktree o `.prisma` e o `@prisma` foram copiados para isolar.

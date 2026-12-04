# Item 13, fatia 4 — Visão "Casa" (resultado)

Data: 2026-12-04. Branch `feat/familia-casa` (base develop `45f32cd` = fechamento 12.10). Contrato: `docs/superpowers/specs/2026-12-04-conversa-contrato-item-13-fatia4.md` (D1–D8 + emendas D1/D3 — decisão da sessão sob o contrato do item 13 aprovado; dono veta ao voltar). Sem tag/nota de release (padrão das fatias do 13). Máquina leve o tempo todo (`nice -n 19 ionice -c3`, jest `--maxWorkers=2`).

## O que entrou
- **Backend (`src/house/`, módulo próprio):** `GET /billing/group/house` → `HouseService`. Módulo separado para não criar ciclo `BillingModule ↔ AccessScopeModule` (a rota fica sob o prefixo do grupo por string). Só Família: `resolveFamily` → sem grupo Família ativo 403 `FAMILY_ONLY` (formato das fatias 2/3). Resposta `{ month, balance, monthIncome, monthExpense, spentByPerson }`.
- **Onde dos dados (D3, com emenda):** `{ sharedGroupOwnerId: grupo, userId: { in: memberIds } }` — TODOS os itens marcados como compartilhados do grupo, **inclusive os do próprio leitor**. Pegada real do planejamento: o `scopeWhere('shared')` da 11b EXCLUI o leitor por design (lá "shared" = o dos outros); usá-lo direto esconderia a linha do próprio usuário na própria Casa. Mutante anti-regressão na conta.
- **Saldo com a regra assinada do app (D4):** `signedBalance` reaproveitado (INCOME soma; EXPENSE e TRANSFER subtraem) sobre TODO o histórico compartilhado — a Casa bate com o "Meu" de cada um somado, sem reimplementar a regra.
- **Mês do espectador em data pura (D5):** `transaction.date` é data-sem-hora à meia-noite UTC; a janela sai do fuso do usuário (fallback SP) como `monthToDateUtc` faz — `[utcDate(y,m,1), utcDate(y,m+1,1))`. NÃO `currentMonthWindow` (desloca 3h e comeria o dia 1). `month` = `'YYYY-MM'` (a tela só format).
- **`spentByPerson` (D6):** formato exato da reserva da fatia 3 (`{firstName, spent, mine}`, maior primeiro, empate por nome, `firstName: null` para ex-membro), nenhum `userId` na resposta.
- **App:** rota `/casa` no shell logado, página `house-page` (saldo + entradas/saídas do mês + lista por pessoa com chip "você" e "Membro removido"; vazio orientado; 403 vira aviso de plano). `loadHouse()` no `BillingService`, tipo `HouseView`. Nenhuma migration, nenhuma tabela, nenhum cache.

## Achados durante a fatia
- **O `shared` da 11b não servia** (acima) — corrigido no caminho (`de6e28f`), com teste batendo o where exato com o leitor dentro.
- **`@for` com track por nome** quebraria com dois membros de primeiro nome igual (chave duplicada no track) — trocado por `$index` (`6d07bd7`), lista estática carregada uma vez.

## Verificações
- tsc limpo (backend e frente, inclusive `tsconfig.spec`); backend **193 suítes / 4331 testes** (era 192/4324); foco `house+billing+access-scope+transactions+envelopes+goals` **546 × 3 fusos** (UTC/SP/Tóquio).
- Specs novas: `house.service.spec.ts` (7: gate FAMILY_ONLY sem consultar nada; where exato saldo/mês com o leitor dentro; regra assinada do saldo com TRANSFER fora do gasto; ordem/empate/`mine`/sem `userId`; fuso SP×Tóquio na fronteira do dia 1; fallback sem timezone = SP; zeros com `month` mesmo assim) e `house-page.component.spec.ts` (4: render com chip e membro removido, vazio junto do resumo, 403→aviso, falha genérica).
- **Mutantes 9/9 mortos** (`~/tmp-lumen/mutantes-13-4.sh`, cópia aqui): gate, where sem filtro (vê privado), gasto↔receita, desempate por nome, `mine`, janela do mês, rótulo zero-based, leitor fora (anti-regressão da 11b), fallback de fuso.
- **Integração real descartável 11/11 rc=0** (`integrar-13-4.sh` + `integracao-13-4.mjs`, bins PG18/Redis8 5546/6392 + backend real 3100, derrubado no fim): grupo Família por `Subscription` GRANT + `GroupMembership` via psql (venda só na fatia 9; `updatedAt` da Subscription não tem default no banco — INSERT precisa passar `now()`); lançamentos e marcas pelas rotas reais de cada membro; pagadora e membro veem os mesmos números com "você" trocando de linha; saldo histórico 150 exclui o privado de 500 e inclui o mês anterior e a transferência; FREE e SHARED recebem 403 `FAMILY_ONLY`; duas Famílias não se veem. O boot do `dist/main.js` também confere a DI do `HouseModule` (o lesson da 12.4).
- karma **631/632** (única falha = EnvelopesCard conhecida da Familia, pré-existente; antes da fatia era 627/628 — os +4 são os meus) e `ng build` ok.

## NÃO verificado
- Visual da tela em celular estreito/tema escuro (karma só lógica/DOM; sem captura manual — navegador da fatia é a régua).
- Membro que sai no meio do mês: os itens dele ficam fora da lista de membros (`keepUsersWithPlan`) e somem do `spentByPerson` — cobre por spec de isolamento da 11b, não re-testado aqui.
- A glosa "itens de membro cuja FAMILY caiu ficam fora" vale por `resolveFamily`; sem teste novo (coberto no access-scope).

## Pendência sabiada
- Entrada da tela na navegação (sidebar/home) condicionada ao plano Família: fica com a tela da home do app (contrato D7). Rota `/casa` já funciona digitada e trata o 403.

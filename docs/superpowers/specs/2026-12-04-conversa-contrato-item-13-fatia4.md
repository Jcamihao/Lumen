# Contrato da fatia 4 do item 13 — Visão "Casa" (backend + tela)

Data: 2026-12-04. Sessão sob o contrato do item 13 aprovado (`2026-11-26-conversa-contrato-item-13.md`, item 3 da seção 2: "Saldo e gastos do grupo somados no mês, com a divisão por pessoa. Só entra o que cada um marcou como compartilhado") e o plano de tarefas (`2026-11-26-item-13-tarefas.md`, fatia 4: endpoint de leitura + tela + testes de fuso e isolamento). Decisão da sessão — dono veta ao voltar.

## Decisões

- **D1 — Rota.** `GET /billing/group/house` (GET puro, sem DTO) num `HouseController` de um `HouseModule` novo (o prefixo da rota é só string; fica fora do GroupController porque `AccessScopeModule` já importa `BillingModule` — injetar `AccessScopeService` no Billing criaria ciclo; os módulos das fatias 2/3 fazem exatamente este padrão). `HouseService` faz a leitura agregada. Identidade sempre `user.sub`.
- **D2 — Só Família.** `access.resolveFamily(userId)`; sem grupo Família ativo (SHARED, Individual, sem grupo, plano caído) → 403 `FAMILY_ONLY` com mensagem no formato das fatias 2/3 ("Visão Casa é do plano Família. Veja os planos em Plano."). Só LEITURA — nenhuma escrita nasce aqui.
- **D3 — Dados = só o marcado.** Onde de transação = `{ sharedGroupOwnerId: grupo, userId: { in: membrosFamiliaAtivos } }` (todos marcados como compartilhados no grupo, **inclusive os do próprio leitor** — atenção: NÃO é o `scopeWhere('shared')` da 11b, que exclui o leitor para ele ver só o dos outros). Item nunca marcado (privado) fica fora de todo número. Sem materialização de contas fixas aqui (é leitura rápida; a lista do dono já materializa).
- **D4 — Números.** Resposta `{ month, balance, monthIncome, monthExpense, spentByPerson: [{ firstName, spent, mine }] }`:
  - `balance` = saldo da casa em TODO o histórico compartilhado, com a MESMA regra do app/bot (`signedBalance`: INCOME soma, EXPENSE e TRANSFER subtraem — reuso da função pura, não reimplemento);
  - `monthIncome`/`monthExpense` = soma do mês corrente do VIEWER (D5);
  - `spentByPerson` = EXPENSE do mês por autor, maior primeiro, empate por primeiro nome (o formato exato do `spentByPerson` da reserva da fatia 3), `mine` marca a linha do próprio leitor.
- **D5 — Mês do espectador em datas puras.** `transaction.date` é data-sem-hora gravada à meia-noite UTC; a janela do mês sai do FUSO DO USUÁRIO como `monthToDateUtc` faz (nunca `currentMonthWindow`, que desloca o dia 1): `[utcDate(y, m, 1), utcDate(y, m+1, 1))` com y/m do "hoje" local. `month` = `'YYYY-MM'` desse mês (a tela monta o rótulo; nada de Intl no front para isso).
- **D6 — Privacidade.** Nenhum `userId` na resposta; nomes pelo `firstNamesById` (primeiro nome só; ex-membro vira `firstName: null`, a tela mostra "Membro removido").
- **D7 — Tela.** Rota `casa` no shell logado (`/casa`), página `house-page` em `features/billing/`: saldo em destaque, "No mês: entradas / saídas", lista por pessoa com chip "você", vazio com convite a marcar itens como compartilhados, e a mensagem do 403 quando o plano não é Família (a rota pode ser digitada; esconder a entrada por plano é da home do app, fora desta fatia). Método `loadHouse()` no `BillingService`, tipo `HouseView` em `domain.models.ts`.
- **D8 — Nada no banco.** Nenhuma tabela, nenhuma migration. Cache: nenhum (diferente do dashboard, a Casa não tem chave própria; leitura direta).

## Testes combinados

- `house.service.spec.ts` (mock do Prisma no padrão `envelopes.sharing.spec`): FAMILY_ONLY para SHARED/sem grupo; where compartilhado exato (`sharedGroupOwnerId` + `userId in` em TODAS as agregações); saldo = regra `signedBalance` sobre todo o histórico; EXPENSE/INCOME só no mês do fuso (caso fuso: dia 1 com usuário em Tóquio; mês vira no limite UTC); `spentByPerson` ordem/empate/`mine`/sem `userId`; vazio total (`month` mesmo assim, listas vazias, zeros).
- Fusos: os specs correm em UTC/SP/Tóquio na régua de sempre.
- Integração real (descartável): grant FAMILY, pagador + 2 membros, itens compartilhados e privados, data do mês anterior e do dia 1; `GET /billing/group/house` pelos três; SHARED recebe 403; B de outro grupo não vê nada.
- karma da tela por régua + specs próprias da página.

## NÃO verificado planejado

Asaas/venda não toca aqui. Notificações de aviso (80%/100%) são da fatia 5. Bot (metas/reservas compartilhadas) é a fatia 8.

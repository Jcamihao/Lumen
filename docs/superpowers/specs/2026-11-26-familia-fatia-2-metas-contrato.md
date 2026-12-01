# Item 13, fatia 2 — metas compartilhadas por pessoa (contrato curto)

Data: 2026-11-26. Base: contrato do item 13 (suposições S2 e D1–D7 aprovadas) e tarefas 2.1–2.8 de `2026-11-26-item-13-tarefas.md`. Esta fatia é só o **backend**; o app vem em fatia própria (2b).

## Regras
- Só o plano **FAMILY** compartilha meta (D5). "Família" = o usuário e o outro têm plano efetivo FAMILY ativo e estão no mesmo grupo (pagador ou membro ativo). Isso é conferido na hora, a cada leitura e escrita (D2); linhas de `GoalShare` de um plano caído ficam dormentes (invisíveis) e voltam se o plano voltar. (Desvio aceito de D3: a queda do plano não apaga as linhas; saída de membro apaga.)
- O criador da meta (qualquer membro do grupo, não só o pagador) escolhe com quem compartilhar: de 0 a 3 pessoas do próprio grupo, exceto ele mesmo. Lista vazia = deixa de compartilhar.
- Permissões. **Criador:** tudo (editar, aportar, sacar, apagar, escolher com quem compartilha). **Quem recebeu:** ver, aportar e editar título, descrição, `targetAmount`, `targetDate` e `status`. Quem recebeu **não** altera `currentAmount`, `recurringAmount`, `recurringDay`, não saca, não apaga e não muda a lista (403 com mensagem clara). Quem não tem acesso recebe 404.
- Aporte (D1): lançamento `TRANSFER` com `linkedGoalId` nasce com o `userId` de **quem aportou**; `currentAmount` é a soma. Bloqueio da linha da meta com `SELECT ... FOR NO KEY UPDATE` por `id` e conferência de acesso **dentro** da transação, depois do bloqueio (D7). Notificação "Meta concluída" vai ao criador e a quem aportou (se forem pessoas diferentes). O limite de metas ativas (reativar) conta para o **criador**.
- "Quem colocou quanto": `GET /goals/:id/contributions` lista os lançamentos ligados à meta de qualquer pessoa, cada um com `contributorFirstName` e `mine`.
- Saída do grupo, remoção do membro ou troca de grupo (os três caminhos de `GroupService` que chamam `detachSharedItems`): apagar todas as linhas de `GoalShare` em que o usuário que saiu é o criador da meta ou o destinatário. Meta e aportes ficam.
- Identidade sempre do token. `memberUserIds` do corpo é validado contra o grupo do criador no servidor.

## API
- `GET /goals`: metas próprias mais as compartilhadas comigo. Cada item ganha `access: 'OWNER' | 'SHARED'`, `ownerFirstName` (null se OWNER) e `sharedWith: Array<{ userId, firstName }>` (só para OWNER; `[]` caso contrário).
- `GET /goals/share-candidates`: `Array<{ userId, firstName }>` — pessoas do meu grupo FAMILY (exceto eu) com quem posso compartilhar. Vazio se não sou FAMILY.
- `PUT /goals/:id/sharing` corpo `{ memberUserIds: string[] }` (array de UUID, único, no máximo 3): só o criador. Não-FAMILY: 403 com `code: 'FAMILY_ONLY'` e mensagem "Metas compartilhadas são do plano Família. Veja os planos em Plano.". Id fora do grupo: 400. Responde `{ sharedWith }`.
- Demais rotas de `/goals` mantêm o formato; `PATCH :id`, `PATCH :id/contribute` e `GET :id/contributions` passam a aceitar quem recebeu a meta.

## Dados
- Modelo `GoalShare { id, goalId, memberUserId, createdAt }`, único (goalId, memberUserId), índice em `memberUserId`, FKs com `onDelete: Cascade` para `Goal` e `User`. Migration SQL escrita à mão (`20261126130000_metas_compartilhadas`), só CREATE TABLE, índices e FKs.
- `AccessScopeService.resolveFamily(userId, db?)`: igual a `resolve`, mas exige plano efetivo FAMILY de quem lê e filtra `memberIds` para quem também tem FAMILY.

## Verificação exigida
tsc; jest de goals, billing, access-scope e conversation; mutantes (acesso, permissões, soma, lock, detach); 3 fusos; integração real em Postgres descartável (migration, aporte de dois membros ao mesmo tempo, saída de membro, plano caído); relatório; handoff.

## NÃO verificado (a preencher no relatório)
App (fatia 2b), bot (fatia 8).

# Item 13, fatia 3 — reservas compartilhadas por pessoa (contrato curto, BACKEND)

Data: 2026-11-26. Base: contrato do item 13 (D1–D7 aprovadas), tarefas 3.1–3.5 e **a fatia 2 como molde** (`2026-11-26-familia-fatia-2-metas-contrato.md`, `GoalsService`, `.superpowers/sdd/familia-metas/resultado.md`). Reserva = `Envelope`. O app vem na fatia 3b.

## Regras (iguais às da meta, trocando "aportar" por "gastar")
- Só o plano **FAMILY** compartilha reserva (D5). Acesso conferido na hora: leitor e criador com plano efetivo FAMILY, mesmo grupo (`AccessScopeService.resolveFamily`), mais linha em `EnvelopeShare`. Linhas de plano caído ficam dormentes.
- O criador (qualquer membro do grupo) escolhe de 0 a 3 pessoas do grupo, só com plano FAMILY. Lista vazia = deixa de compartilhar.
- **Criador:** tudo. **Quem recebeu:** ver, **vincular os próprios gastos à reserva** e editar `name`, `color`, `icon`, `monthlyAmount`. Quem recebeu **não** pausa/reativa (`isActive`), não apaga e não muda a lista (403). Sem acesso: 404. (Mudar o valor mensal só afeta os próximos depósitos, como hoje.)
- **Gasto (D1 adaptado):** o lançamento EXPENSE nasce no livro de **quem gastou** (`Transaction.userId` dele) com `envelopeId` da reserva. Hoje `TransactionsService.validateRelationships` só aceita reserva do próprio usuário: passa a aceitar reserva **própria ou compartilhada com ele** (mesma checagem de acesso, dentro da mesma transação/db recebida). Só o autor muda o `envelopeId` do próprio lançamento (regra existente `AUTHOR_ONLY_FIELDS`).
- A reserva **soma o gasto de todos os que têm vínculo** (a conta `spent` por `envelopeId` já ignora `userId`; manter). `available = deposited - spent`.
- **Privacidade (D4):** quem recebeu vê total depositado, total gasto, disponível e **o gasto por pessoa** (`spentByPerson: Array<{ firstName, spent, mine }>`, soma de EXPENSE por `userId` ligado à reserva, maior primeiro). **Não** expor lançamentos individuais de outras pessoas por esta rota; o detalhe de um lançamento alheio só aparece onde já aparece hoje (lançamento marcado como compartilhado, fatia 11b).
- Depósitos mensais (`ensureTopUps`): quem lê uma reserva compartilhada ativa também gera os depósitos atrasados (é idempotente, usa o valor do criador), para o saldo não ficar velho se o criador não abrir o app.
- Saída do membro, remoção ou troca de grupo (os três caminhos de `GroupService.detachSharedItems`): apagar `EnvelopeShare` em que a pessoa é criadora da reserva ou destinatária. Reserva e gastos já feitos ficam (continuam na soma; decisão aceita, igual aos aportes da meta).
- Locks: toda escrita de reserva compartilhável em transação com `lockEnvelopeRow` (`SELECT ... FOR NO KEY UPDATE`, novo em `access-scope/lock.ts`), depois `lockUserRow` do ator quando houver conferência de saída de membro, e acesso conferido **dentro** da transação (ordem reserva -> usuário, como na meta).
- Limite de reservas (`entitlements`) conta para o **criador** ao reativar.
- Identidade só do token; `memberUserIds` validado contra o grupo FAMILY do criador no servidor.

## API (`/envelopes`)
- `GET /envelopes`: próprias mais compartilhadas comigo. Cada item ganha `access: 'OWNER'|'SHARED'`, `ownerFirstName` (null se OWNER), `sharedWith: Array<{userId, firstName}>` (só OWNER; `[]` caso contrário) e `spentByPerson`. Para SHARED: sem `userId` do criador.
- `GET /envelopes/share-candidates` (declarar antes das rotas com `:id`) e `PUT /envelopes/:id/sharing` com `{ memberUserIds }` (0 a 3, UUID, único), mesmos erros da meta (`FAMILY_ONLY` 403 com mensagem "Reservas compartilhadas são do plano Família. Veja os planos em Plano.", 400 para id fora do grupo).
- `PATCH :id` aceita quem recebeu só nos campos permitidos; `DELETE :id` só criador. Respostas de create/update/remove seguem o formato atual (o app faz merge dos campos de compartilhamento; ver o defeito achado na fatia 2b).

## Dados
- `EnvelopeShare { id, envelopeId, memberUserId, createdAt }`, único (envelopeId, memberUserId), índice em memberUserId, FKs cascade. Migration à mão `20261126140000_reservas_compartilhadas`, só CREATE TABLE, índices e FKs.

## Bot
`envelopesReply` (conversation.service) ignora reservas `SHARED` até a fatia 8, como já faz com metas.

## Verificação exigida
tsc; jest de envelopes, transactions, access-scope, billing, conversation, life-engine; mutantes; 3 fusos; integração real em Postgres descartável (migration, acesso, gasto de dois membros ao mesmo tempo somando certo, saída de membro, plano caído, Compartilhado recusado); relatório; handoff.

## NÃO verificado (preencher no relatório)
App (fatia 3b), bot (fatia 8), Postgres queda no meio do commit.

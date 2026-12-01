# Item 13, fatia 3 — reservas compartilhadas por pessoa, backend (resultado)

Data: 2026-11-26. Branch: feat/familia-reservas (base develop 1c69c91). Contrato: docs/superpowers/specs/2026-11-26-familia-fatia-3-reservas-contrato.md (molde: fatia 2). Implementação e correções: haiku. Revisão de segurança: sonnet. Conferência independente, integração real e números: agente principal (Claude Sonnet 5.5).

## O que mudou
- Tabela `EnvelopeShare` (migration à mão `20261126140000_reservas_compartilhadas`; `prisma migrate diff` do banco migrado contra o schema: "No difference detected").
- `EnvelopesService`: `list` (próprias e compartilhadas, com `access`, `ownerFirstName`, `sharedWith` e `spentByPerson`), `shareCandidates`, `setSharing` (0 a 3 pessoas FAMILY do grupo), `update` (destinatário edita nome, cor, ícone e valor mensal; não pausa, não apaga, não muda a lista), `remove` só do criador. Escritas em transação com `lockEnvelopeRow` (`FOR NO KEY UPDATE`) e acesso conferido dentro dela.
- `TransactionsService`: um gasto pode ser vinculado a reserva própria ou compartilhada com o usuário; create e update em transação com lock reserva e depois usuário. O gasto fica no livro de quem gastou; a reserva soma o gasto de todos.
- Privacidade (D4): o destinatário vê total depositado, total gasto, disponível e o gasto por pessoa; nenhum lançamento alheio. A reserva nas transações volta só com `id, name, color, icon` (antes voltava o registro inteiro do criador).
- Saída, remoção ou troca de grupo apagam as linhas de `EnvelopeShare` da pessoa; reserva e gastos ficam.
- Os depósitos atrasados também são gerados por quem lê uma reserva compartilhada, sem abrir lock quando não falta mês.
- Bot: `envelopesReply` ignora reservas SHARED até a fatia 8.
- Também nas metas: `setSharing` agora trava o criador junto dos destinatários e `[]` descompartilha mesmo sem plano FAMILY.
- Rotas: `GET /envelopes/share-candidates` e `PUT /envelopes/:id/sharing`.

## Números verdes (2026-11-26, agente principal)
- `tsc` limpo.
- envelopes, transactions, goals, access-scope, billing, life-engine, conversation, telegram, whatsapp, credit-cards, assistant: 81 suítes, 2951 testes em UTC, America/Sao_Paulo e Asia/Tokyo.
- Mutantes: 27 (implementação) e 16 (correções), todos mortos; 2 sobreviventes da primeira rodada viraram teste.
- Integração real (Postgres 16-alpine descartável, porta conferida livre antes e depois, contêiner removido): migration sem diferença; acesso (dono, destinatário, outro membro, estranho); gasto de destinatário aceito e de não destinatário recusado; soma 150 e disponível 850; privacidade (resposta sem o id do criador); 20 gastos simultâneos de 2 membros somam 210; 10 listagens simultâneas sem depósito duplicado; saída do membro apaga o compartilhamento e o gasto fica na soma; plano caído esconde; criador sem plano descompartilha; Compartilhado recebe `FAMILY_ONLY`. 8 execuções seguidas 6/6. Metas depois das mudanças: 5 execuções 2/2, inclusive a corrida `setSharing` contra saída do criador (sem share órfão).

## Revisão sonnet
Nenhum vazamento pelas rotas de reserva. 1 grave leve (resposta de transações devolvia a reserva inteira do criador), 5 riscos e nits: corrigidos (select enxuto, lock do criador, catch-up sem lock sem depósito pendente, mesmo `envelopeId` não revalida, descompartilhar sem plano); o ternário de lock do `update` não era defeito (a trava de cartão e a de usuário são a mesma linha), ganhou teste de ordem.

## Limitações aceitas
- Ex-membro continua com nome e gasto em `spentByPerson` (o gasto fica na soma, como os aportes da meta).
- Dois membros com o mesmo primeiro nome aparecem como duas linhas iguais; `spentByPerson` é uma consulta por reserva (N+1).
- O limite de reservas ativas ao reativar é contado sem trava (igual ao de antes).
- A trava do dono do cartão parceiro (`findUsableCard`) vem depois da do autor e fora da ordem de id: risco teórico de deadlock com outro escritor; já existia, não mexido.
- Os helpers de compartilhamento (`Person`, `replaceShares`, `namedPeople`, `touchUsers`) estão duplicados entre metas e reservas; vale extrair antes de reaproveitar de novo.

## NÃO verificado
- App (fatia 3b) e bot de reservas compartilhadas (fatia 8).
- Lint; queda do Postgres no meio do commit; repetição 15/30 dos testes unitários.

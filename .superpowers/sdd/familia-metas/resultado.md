# Item 13, fatia 2 — metas compartilhadas por pessoa, backend (resultado)

Data: 2026-11-26. Branch: feat/familia-metas. Contrato: docs/superpowers/specs/2026-11-26-familia-fatia-2-metas-contrato.md. Implementação e correções: haiku. Revisão de segurança: sonnet. Conferência independente, integração real e números: agente principal (Claude Sonnet 5.5).

## O que mudou
- Tabela `GoalShare` (migration à mão `20261126130000_metas_compartilhadas`; `prisma migrate diff` do banco migrado contra o schema: "No difference detected").
- `AccessScopeService.resolveFamily`: leitor com plano efetivo FAMILY, no mesmo grupo, e só pessoas também FAMILY.
- `GoalsService`: `list` (próprias + compartilhadas comigo, com `access`, `ownerFirstName`, `sharedWith`; para SHARED sem `userId` e com recorrência nula), `shareCandidates`, `setSharing` (0 a 3 pessoas do grupo; só FAMILY), `contribute` (lançamento no livro de quem aportou), `update` (destinatário não muda `currentAmount` nem recorrência), `withdraw` e `remove` só do criador, `listContributions` com `contributorFirstName` e `mine`.
- Todas as escritas em transação com `FOR NO KEY UPDATE` na meta e acesso conferido dentro da transação; ordem de locks meta e depois usuário.
- `GroupService.detachSharedItems` (convite aceito em outro grupo, sair, remover membro) apaga os `GoalShare` da pessoa.
- Aporte recorrente (`life-workers.service.ts`) virou atômico (transação, lock e releitura): antes podia perder um aporte concorrente de destinatário.
- Bot: `goalsReply` ignora metas `SHARED` até a fatia 8.
- Rotas: `GET /goals/share-candidates`, `PUT /goals/:id/sharing`.

## Números verdes (2026-11-26, agente principal)
- `tsc` limpo.
- goals, access-scope, billing, life-engine, conversation, telegram, whatsapp, credit-cards, assistant: 71 suítes, 2761 testes em UTC, America/Sao_Paulo e Asia/Tokyo.
- Mutantes: 12 na primeira rodada e 27 na de correção, todos mortos.
- Integração real (Postgres 16-alpine descartável, porta 56741 conferida livre antes e depois, contêiner removido): migration aplicada; acesso (dono, destinatário, não destinatário, estranho); soma e quem aportou; permissões negadas; 30 aportes simultâneos de 3 pessoas somam 300; aportes durante update e saque somam certo; saída do membro apaga o compartilhamento e deixa a soma; plano caído esconde e plano de volta restaura; Compartilhado recebe `FAMILY_ONLY`. 9 execuções seguidas, 6/6 em todas.

## Revisão sonnet (segurança)
Nenhum vazamento de leitura ou escrita. 2 graves de integridade (`withdraw` e `update` sem lock perdiam aporte concorrente) e 5 riscos (aporte recorrente, corridas de `setSharing` e `contribute` com saída de membro, cache, dados do criador visíveis ao destinatário): todos corrigidos e cobertos por teste.

## Limitações aceitas
- Desvio de D3: a queda do plano não apaga `GoalShare`; as linhas ficam dormentes e voltam se o plano voltar. A saída do membro apaga.
- Criador pode sacar valor que destinatários aportaram (o saldo é um só). Pergunta ao dono (abaixo).
- Limite de metas ativas conta antes de gravar, sem trava (igual ao `create` de antes).
- Aporte recorrente: o lock evita perda, mas não impede duas execuções no mesmo dia se dois workers pegarem a mesma meta; dedupe do job não conferido.
- Lock de `acceptInvite` trava pagador e depois quem entra, fora da ordem de id; risco teórico, não reproduzido.

## NÃO verificado
- App (fatia 2b) e bot de metas compartilhadas (fatia 8).
- Lint; repetição 15/30 dos testes unitários.
- Postgres real só em contêiner local; queda no meio do commit não foi provocada.

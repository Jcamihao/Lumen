# Item 13, fatia 3b — tela de Reservas compartilhadas (resultado)

Data: 2026-11-26. Branch: feat/familia-reservas-app (base develop f76a3d1). Implementação: haiku. Conferência independente: agente principal (Claude Sonnet 5.5). Contrato: docs/superpowers/specs/2026-11-26-familia-fatia-3-reservas-contrato.md. Molde: fatia 2b.

## O que mudou (frontend)
- Tipos e serviço: `Envelope` com `access`, `ownerFirstName`, `sharedWith`, `spentByPerson`; `listEnvelopeShareCandidates` e `setEnvelopeSharing`.
- Card de Reservas: reserva recebida mostra "Compartilhada por <nome>" e esconde Pausar, Retomar, Excluir e Compartilhar; o criador vê "Compartilhada com ..." e um painel com checkbox por pessoa do grupo (até 3). "Gasto por pessoa" aparece quando mais de uma pessoa gastou. Compartilhar emite `changed`, que recarrega o seletor de reservas da página de Finanças.
- Página de Finanças: os dois seletores de reserva mostram "Nome (de Ana)" quando a reserva é de outra pessoa; assim o destinatário vincula o gasto a ela.
- Lógica pura em `core/utils/envelope-sharing.utils.ts` (rótulos, gasto por pessoa, `mergeEnvelopeUpdate`, `envelopeSelectLabel`); reaproveita `GOAL_SHARE_MAX_MEMBERS` e `readGoalSharingErrorMessage` do utilitário de metas (o código `FAMILY_ONLY` é o mesmo).

## Números (2026-11-26)
- `tsc` dos dois tsconfigs (app e spec) e `ngc` (templates) limpos, conferidos pelo agente principal.
- Specs das funções puras, em node com jasmine-core e esbuild (fora do Karma): envelope-sharing 32 passaram, goal-sharing 34 passaram, 0 falhas.
- Mutantes nos utilitários: 17 injetados, 16 mortos, 1 sobrevivente equivalente (`||` no lugar de `??` em array).

## Limitações aceitas
- Não há tela para editar nome ou valor mensal de uma reserva (a API aceita para o destinatário).
- Reserva pausada continua no seletor de gastos (o backend não bloqueia).
- Dois membros com o mesmo primeiro nome aparecem como duas linhas (limitação do backend).

## NÃO verificado
- Tela no navegador e Karma (faltam libs do Chrome). Os 3 testes novos do card e o spy da página de Finanças só compilam; o componente não tem teste que rode aqui.
- Integração da tela com o backend real; lint.

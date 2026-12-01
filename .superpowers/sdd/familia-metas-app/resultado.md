# Item 13, fatia 2b — tela de Metas compartilhadas (resultado)

Data: 2026-11-26. Branch: feat/familia-metas-app (base develop 2a704d7). Implementação: haiku. Conferência independente e correção do defeito achado: agente principal (Claude Sonnet 5.5). Contrato: docs/superpowers/specs/2026-11-26-familia-fatia-2-metas-contrato.md.

## O que mudou (frontend)
- Tipos: `Goal` com `access`, `ownerFirstName`, `sharedWith`; `GoalContribution` com `contributorFirstName` e `mine`. Serviço com `listGoalShareCandidates` e `setGoalSharing`.
- Tela de Metas: meta recebida mostra "Compartilhada por <nome>" e esconde Sacar, Remover, aporte automático e Compartilhar (mantém aportar e histórico); o criador vê "Compartilhada com ..." e um painel com checkbox por pessoa do grupo (até 3). O histórico mostra quem aportou e, com mais de uma pessoa, "Quem colocou quanto".
- Lógica pura em `core/utils/goal-sharing.utils.ts` (rótulos, totais por pessoa, mensagem de erro do 403 FAMILY_ONLY, `mergeGoalUpdate`).

## Defeito achado na conferência
As respostas de criar, aportar, editar e sacar do backend não trazem `access`, `ownerFirstName` nem `sharedWith`. A tela trocava a meta pela resposta, então uma meta recebida voltava a parecer própria depois do primeiro aporte (mostrava Sacar, Remover e Compartilhar). Corrigido com `mergeGoalUpdate` (preserva os três campos) e 4 testes.

## Números (2026-11-26)
- `tsc` dos dois tsconfigs (app e spec) e `ngc` (template) limpos.
- Specs das funções puras rodados em node com jasmine-core e esbuild (fora do Karma): 34 passaram, 0 falharam. Mutantes: 7 do haiku e 4 do `mergeGoalUpdate`, todos mortos.
- Nomes dos campos conferidos contra `backend/src/goals/goals.service.ts` (`contributorFirstName`, `mine`, `access`, `ownerFirstName`, `sharedWith`).

## Limitações aceitas
- "Quem colocou quanto" agrupa por primeiro nome; duas pessoas com o mesmo primeiro nome somam juntas (o contrato não manda `userId` no aporte).
- Não há tela para editar título, descrição, alvo, prazo e status de uma meta (nem para o criador); o direito de editar do destinatário existe só na API.
- "Total economizado" e "Progresso geral" no topo contam as metas recebidas também.

## NÃO verificado
- Tela no navegador e Karma (faltam libnspr4, libnss3 e libasound no Chrome daqui). O componente não tem teste automatizado; só a lógica pura tem.
- Integração com o backend real pela tela; cache offline com metas compartilhadas (meta sem `access` é tratada como própria); lint.

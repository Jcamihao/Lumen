# 12.2 — Tarefas no bot: resultado (2026-11-26)

Branch `feat/bot-tarefas-12-2`, merge `6e0673f` na develop, tag `v1.27.0`. Contrato da fatia (decisão da sessão sob o guarda-chuva do item 12 aprovado): `docs/superpowers/specs/2026-11-25-conversa-contrato-item-12-2.md` (D1–D10; D2/D4 corrigidos em `8be3f88` — datas do parser real: hoje/ontem/anteontem/dd/mm, sem "amanhã"). Quem implementou e conferiu: Qwen (sessão única, sem subagentes), com a develop recebida duas vezes pelo caminho (menu guiado `a3e6a41` e ajuda/`v1.26.1` `0679611`) seguindo o handoff que o outro agente deixou (`docs/HANDOFF-BOT-MENU-GUIADO-PARA-12-2.md`).

## O que é
Criar, listar (4 filtros), concluir, editar e apagar tarefas pelo motor de conversa (app, WhatsApp e Telegram — mesmo motor), falando com o MESMO `TasksService` da tela: streak, `completedAt` e spawn de recorrência (`daily/weekly/...` ou `Nd/Nw/...`) vêm de graça.

## Entregue
- **Matcher** (`parsers/intent.matcher.ts`): consultas `tasks`/`tasks_today`/`tasks_overdue`/`tasks_done`; comandos `criar/nova tarefa X`, `concluir...`, `editar tarefa X`, `apagar tarefa X`. Concluir SEM a palavra "tarefa" busca só por título EXATO (D2, `strict`); corpo com número sem a palavra fica com o 8a ("fiz 50 no mercado" é lançamento). Editar/apagar EXIGEM a palavra. `renomear tarefa x para y` não rouba do cartão (lista `RENAME_NOT_CARD`).
- **Módulo puro** `backend/src/conversation/task-change.ts`: datas (`hoje`/`atrasada (dd/mm)`/`dd/mm`/`sem data`), linha `1) Título · data` (`TASK_CHANGE_MAX_CANDIDATES=5`), busca contém/exata sem acento/caixa, parse da etapa de editar (título/nome, data/para/prazo, `sem data`), textos D8 sempre neutros.
- **Motor** (`conversation.service.ts`): rascunho `TASK` (criar: data só sai do corpo; sem pergunta de data; sem gate de plano — decisão D3) e `TASK_CHANGE` na máquina dos 8a/8b: lista numerada (número OU nova busca), COMPLETE só vê PENDING/IN_PROGRESS, conflito de `updatedAt` entre escolha e confirmação, apagar exige a palavra `apagar` ou flag REST `delete:true` (entra no `isDeleteChange`), prévia avisa subtarefas (cascata) e recorrência ("a próxima é criada"), alvo relido com id+userId. Leituras D4: 4 filtros, até 10 linhas + `+N outras`, concluídas = DONE/CANCELLED.
- **Menu**: ramo `✅ Tarefas` (6 áreas na raiz) no estilo do menu guiado (emoji + `guide` + `intro`); ajuda com a seção Tarefas (frases casam no matcher — `teaching-texts.spec`).
- **App**: `DraftKind` `TASK`/`TASK_CHANGE`, `taskChoice` → rótulo "tarefa", `changeAction: 'COMPLETE'`, `taskId` no `ReplyData`; cartão reusa as linhas do backend.
- Drive-by: flake do karma consertado (`life-api.user-sync.spec.ts`: spy vivia no describe; ordem aleatória decidia o resultado — visto na conferência, pré-existente do `ccf20f0`).

## Verificado (tudo `nice -n 19 --maxWorkers=1`; notebook esquentando)
- tsc backend e frontend limpos (após `prisma generate` — ver "achados").
- Backend inteiro: 111 suítes/3566 (duas vezes: após merge da develop `cd0ab33` e após o segundo merge `56530c6`). Foco (conversation+telegram+whatsapp+tasks) 55 suítes/2291 × 3 fusos (UTC, São Paulo, Tóquio).
- Conversation: 40 suítes/2055, com as novas: `task-change.spec.ts` (puro), `task-change.service.spec.ts` (motor, 31 cenários), `intent.matcher.task-write.spec.ts`, isolamento `describe 12` no `isolation.spec.ts` (segredos de tarefa A/B/C, id plantado, confirmação forjada) e menu/ajuda nas seis áreas.
- **Mutantes: 21/21 mortos** (`.superpowers/sdd/bot-tarefas-12-2/mutantes` → script em `~/tmp-lumen/mutantes-12-2.sh`; M11 precisou de 2ª rodada porque o sed com `\d` não aplicava — corrigido no script, e aí morreu).
- **Integração real descartável: 32/32** (`~/tmp-lumen/integrar-12-2.sh` + `integracao-12-2.mjs`, Postgres 18/Redis 8 dos bins, portas 5546/6392, backend 3100, ambiente derrubado no fim): criar sem/com data perguntando nome quando falta; 4 filtros no banco (atrasada primeiro, `+N outras`); strict vs substring; concluir grava DONE+completedAt; recorrência `daily` faz spawn com dueDate +1 dia (conferido por SQL); editar título/data e `sem data` (meia-noite UTC); **conflito de `updatedAt` provocado via psql** recusa e mantém a data velha; apagar com 2 subtarefas some em cascata, `confirmar` nu não apaga, palavra `apagar` apaga; **100 confirmações concorrentes = 1 tarefa**; isolamento A/B (buscar nome de B dá "não achei"; confirmação forjada do rascunho de B por A = 404, tarefa de B intacta); tom sem emoji. O script teve 2 falsos negativos na 1ª corrida (ele procurava "Comprar pão" maiúsculo; o motor ecoa o título como foi dito, minúsculo) — correção no script, não no código.
- karma 554/554 (duas execuções seguidas após o fix do flake) e `ng build` ok; `prisma migrate diff` do banco com as 35 migrations contra o schema: "No difference detected."; graphify atualizado.

## NÃO verificado
- Telegram/WhatsApp reais (as frases do ramo Tarefas valem no canal quando o dono ligar os bots; menu guiado e ajuda também nunca foram testados no real).
- Visual do cartão de tarefa no app em tela estreita (karma só, sem E2E).
- Streak de hábito no bot (o update da tela cuida; unit do TasksService cobre, não é da 12.2).
- Gate de plano: tarefas ficam SEM gate por decisão D3 (diferente de metas/reservas); se o dono quiser limite depois, é uma linha no `startTaskDraft`/`applyTask`.

## Achados do caminho
- O `node_modules` da pasta principal tinha client Prisma gerado 13:35 de um schema com `BillingPlan.FAMILY` (experimento do item 13 de outra sessão neste node_modules); o `tsc` quebrou com "FAMILY not assignable" até `npx prisma generate` regenerar do schema real. Nada no repositório tinha FAMILY.
- Contêineres de TERCEIROS caídos por OOM do sistema (26/11, mensagem do harness): `wa-akg-db` (rede 172.17.0.1:5432) e `detect-objects` — não são dos testes das sessões; dono precisa religar/rever. `orquestrador-ia-*` seguem esperando `docker start` do dono.
- Push: `ls-remote` le (anonimo), mas `git push` seguiu sem credencial de escrita (`could not read Username`). Develop local (`e819fb7`) e tag `v1.27.0` ficam aguardando o push do dono, como nas fases anteriores.

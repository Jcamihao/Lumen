# Contrato 12.2: tarefas no bot

Data: 2026-11-25. Item 12 (bot v2), fase 12.2 do tracking (`2026-11-25-item-12-bot-v2-fases.md`): "Tarefas no bot: criar, listar, concluir, editar, apagar". Dono ausente; assim como na 11b-1b e no item 10, o contrato é decisão da própria sessão (Qwen) documentada, no padrão "aceitar as recomendações" que o dono aprovou nos contratos da 11b. Dono veta ao voltar.

## D1 — O que o bot faz com tarefas
Criar, listar (com filtros), concluir, editar e apagar. O alvo é o `Task` da tela (mesmo `TasksService`): título, data, prioridade, status, subtarefas, recorrência simples (`isRecurring` + `recurrenceRule`). **Fora (12.4/subtareas depois):** subtarefas por conversa, categorias de tarefa, recorrência custom, reabrir tarefa concluída, anexos, mover para meta.

## D2 — Vocabulário (gentimento, sem acento na hora de casar)
- Listar: "minhas tarefas", "tarefas", "tarefas de hoje", "o que tenho pra hoje", "tarefas atrasadas", "tarefas concluídas"/"tarefas feitas".
- Criar: "criar tarefa <título>", "nova tarefa <título>" — com data quando o parser de datas do motor já aceita (hoje, ontem, anteontem, dd/mm, dd/mm/aaaa — mesma regra do 3b1; "amanhã"/"sexta" só entram quando o parser global entrar): "criar tarefa pagar o boleto hoje".
- Concluir: verbo `concluir/conclui/concluí/terminei/completei/fiz` + "tarefa(s)" opcional + título: "concluir tarefa pagar o boleto", "terminei pagar o boleto". Sem "tarefa" na frase, só casa com título EXATO (normalizado) de uma tarefa pendente — sem a palavra, nada de fuzzy (segurança primeiro).
- Editar: "editar tarefa <título>" (a mudança vem depois, como no 8b).
- Apagar: "apagar tarefa <título>", "remover tarefa <título>".

## D3 — Criação (rascunho `TASK`)
Título é obrigatório (mín. 2, máx. 200 = DTO da tela); sem data = cria sem data (o bot NÃO persegue pergunta por data — tarefa sem data é estado normal, diferente de meta sem alvo). Um rascunho por vez como sempre. Previsão neutra (tarefas nunca têm tom alegre — D8). Grava pelo MESMO `TasksService.create` da tela (com o spawn de recorrência da tela preservado). Gate de plano: nenhum (tarefas são ilimitadas em todos os planos no catálogo atual).

## D4 — Listagem (leitura)
Pendentes + em andamento por padrão ("minhas tarefas"): atrasadas primeiro, depois por data (sem data por último), até 10 com "+N outras". "tarefas de hoje" = vencem hoje; "tarefas atrasadas" = vencidas e não concluídas; "concluídas" = DONE/CANCELLED por `completedAt` recente. Linha: `1) Pagar o boleto · hoje` / `· sem data` / `· atrasada (12/11)`.

## D5 — Concluir/editar/apagar (rascunho `TASK_CHANGE` na máquina do 8b)
- Candidatos por título (normalizado, substring) entre tarefas **não apagadas**; concluir só PENDING/IN_PROGRESS; mais de um = lista numerada (até 5, padrão 8a/8b); nenhum = "Não achei tarefa com isso."
- Concluir: previsão "Vou concluir \"Pagar o boleto\"." + aviso se for recorrente ("ela se repete: ao concluir, a próxima é criada"); grava pelo `TasksService.update` (status DONE + `completedAt` + spawn do mesmo caminho da tela). Conflito de `updatedAt` como no 8b.
- Editar: campos = título (`título <novo>`/`nome <novo>`), data (`data hoje`, `data 12/12`) e `sem data`. Nada de prioridade/categoria por conversa no v1. Prévia "antes → depois" por campo (padrão 8a §5.3).
- Apagar: semântica da tela (subtarefas somem junto — a previsão avisa: "As subtarefas vão junto."); exige a palavra `apagar`/flag `delete: true` literal no REST (mesma regra do 8a/8d contra strings) e confere `updatedAt`.

## D6 — Menu e ensino
O ramo "✅ Tarefas" sai da invisibilidade na árvore única (`menu.tree.ts`): Minhas tarefas, Tarefas de hoje (frases), Criar tarefa (frase "criar tarefa"), Concluir/Editar/Apagar (instruções com exemplo). Ensino/ajuda (12.0b §4) passam a citar "criar tarefa pagar o boleto" onde couber. Nenhum novo botão no Telegram além dos que a árvore já desenha.

## D7 — App
`DraftKind` do front ganha `TASK` e `TASK_CHANGE` com rótulo "Tarefa" (o cartão de rascunho já é guiado por dados: title/rows/changeAction). Karma nos rótulos como na 8b-2.

## D8 — Tom
Tarefa é sempre neutra: sem emoji, sem variante (o motor de tom da 12.0b não é chamado). Concluir é "feito", não "festa".

## D9 — Isolamento e segurança
`userId` sempre do token (motor já faz); testes A/B/C no padrão da casa: B não vê/não toca tarefa de A; rascunho de A não confirmável pelo B. Escrita continua NUNCA por inferência: tudo passa por rascunho + confirmação.

## D10 — Barra de verificação
Units do matcher/TaskChange/motor; isolamento A/B/C; mutantes ≥ 15; integração real descartável (bins PG/Redis + backend 3100): criar→banco 1 linha, data relativa, concluir tarefa recorrente gera a próxima, apagar leva subtarefas junto (cascade do schema), conflito de `updatedAt`, 100 confirmações = 1, lista com filtro, A/B; menu do Telegram com o ramo novo (spec da árvore); 3 fusos; suíte inteira; karma + ng build; merge `--no-ff`, tag `v1.26.0`.

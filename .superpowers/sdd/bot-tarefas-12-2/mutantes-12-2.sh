#!/bin/bash
# Mutantes 12.2: tarefas no bot — matcher, módulo puro e motor (contrato 12.2, D10).
# Cada mutante quebra uma decisão do contrato; a bateria detectora é toda a pasta conversation.
L=/home/caminhao/coding/codeStage/Lumen
B=/home/caminhao/tmp-lumen/mut-backup-12-2
mkdir -p $B

run_be() {
  local nome="$1" ar="$2" sed_expr="$3"
  cp "$L/backend/$ar" $B/be-$(basename $ar)
  sed -i "$sed_expr" "$L/backend/$ar"
  out=$(cd $L/backend && nice -n 19 npx jest --silent --maxWorkers=1 src/conversation 2>&1 | grep -E "^(Tests|Test Suites):" | tr '\n' ' ')
  cp $B/be-$(basename $ar) "$L/backend/$ar"
  if echo "$out" | grep -qE "[1-9][0-9]* failed"; then echo "MORTO: $nome ($out)"; else echo "SOBREVIVEU: $nome ($out)"; fi
}

TC=src/conversation/task-change.ts
IM=src/conversation/parsers/intent.matcher.ts
CS=src/conversation/conversation.service.ts

run_be "M1 busca strict aceita título maior (=== vira contém)" $TC 's/return normalize(title) === term;/return normalize(title).includes(term);/'
run_be "M2 busca com a palavra-tarefa vira exata (contém vira ===)" $TC 's/return normalize(title).includes(term);/return normalize(title) === term;/'
run_be "M3 linha perde o rótulo 'hoje'" $TC "s/if (dueDate === today) return 'hoje';/if (dueDate === today) return formatTaskDate(dueDate);/"
run_be "M4 sem data ganha traço no lugar do texto" $TC "s/return 'sem data';/return '-';/"
run_be "M5 'sem data' deixa de limpar a data na edição" $TC "s/if (phrase === 'sem data') return/if (false \&\& phrase === 'sem data') return/"
run_be "M6 nome de 1 letra passa na etapa de editar" $TC "s/if (rest.length < TASK_TITLE_MIN) return/if (false) return/"
run_be "M7 lista de leitura corta em 12 em vez de 10" $TC 's/export const TASK_LIST_MAX_ITEMS = 10;/export const TASK_LIST_MAX_ITEMS = 12;/'
run_be "M8 numeração da lista começa em 0" $TC 's/\${index + 1}) ${task.title}/\${index}) ${task.title}/'
run_be "M9 prévia da tarefa nova perde o rótulo" $TC 's/Criar tarefa: /Criar: /'
run_be "M10 matcher perde a busca strict do caminho sem 'tarefa'" $IM 's/, ...(nounSaid ? {} : { strict: true as const })//'
run_be "M11 corpo com número vira título ('fiz 50 no mercado')" $IM 's|if (!nounSaid \&\& /\\d/.test(body)) return null;|// mut|'
run_be "M12 'concluir' sozinho abre rascunho de tarefa" $IM "s/return nounSaid ? { intent: 'complete_task', body } : null;/return { intent: 'complete_task', body };/"
run_be "M13 qualquer verbo acha que disse 'tarefa'" $IM "s/const nounSaid = noun === 'tarefa' || noun === 'tarefas';/const nounSaid = true;/"
run_be "M14 verbo de editar olha a palavra errada (perde 'editar tarefa x')" $IM "s/TRANSACTION_EDIT_VERBS.includes(words\[0\])\$/TRANSACTION_EDIT_VERBS.includes(words[1])/"
run_be "M15 confirmação ignora conflito de updatedAt" $CS 's/if (task.updatedAt.toISOString() !== draft.targetUpdatedAt) {/if (false) {/'
run_be "M16 concluir grava direto no Prisma, fora do serviço da tela" $CS 's|await this.tasks.update(userId, task.id, { status: TaskStatus.DONE });|// mut|'
run_be "M17 apagar avisa mas não apaga" $CS 's|await this.tasks.remove(userId, task.id);|// mut|'
run_be "M18 escolha por número erra o alvo (off-by-one)" $CS '/private async answerTaskChange/,/private async taskChangeText/s/draft.candidateIds\[Number(value) - 1\]/draft.candidateIds[Number(value)]/'
run_be "M19 'minhas tarefas' deixa de ser leitura com rascunho aberto" $CS "s/^  'tasks',\$/  \/\/ mut/"
run_be "M20 concluir tarefa já concluída passa" $CS "s/if (draft.action === 'COMPLETE' \&\& row.status === TaskStatus.DONE) {/if (false) {/"
run_be "M21 prévia de concluir perde o rótulo" $CS 's/Concluir tarefa: /Concluir: /'

echo "== mutantes 12.2 encerrados"

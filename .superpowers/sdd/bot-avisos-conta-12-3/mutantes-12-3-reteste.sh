#!/bin/bash
# Reexecucao dos 4 mutantes da 12.3 que sobreviveram por erro de sed (expressao invalida, a mutacao
# nunca foi aplicada). Mesmo padrao do script principal.
L=/home/caminhao/coding/codeStage/Lumen
B=/home/caminhao/tmp-lumen/mut-backup-12-3
mkdir -p $B

run_be() {
  local nome="$1" ar="$2" sed_expr="$3"
  cp "$L/backend/$ar" $B/be-$(basename $ar)
  if ! sed -i "$sed_expr" "$L/backend/$ar"; then cp $B/be-$(basename $ar) "$L/backend/$ar"; echo "SED-FALHOU: $nome"; return; fi
  if cmp -s "$L/backend/$ar" $B/be-$(basename $ar); then cp $B/be-$(basename $ar) "$L/backend/$ar"; echo "SED-NAO-MUDOU: $nome"; return; fi
  out=$(cd $L/backend && nice -n 19 npx jest --silent --maxWorkers=1 src/conversation 2>&1 | grep -E "^(Tests|Test Suites):" | tr '\n' ' ')
  cp $B/be-$(basename $ar) "$L/backend/$ar"
  if echo "$out" | grep -qE "[1-9][0-9]* failed"; then echo "MORTO: $nome ($out)"; else echo "SOBREVIVEU: $nome ($out)"; fi
}

RC=src/conversation/reminder-change.ts
IM=src/conversation/parsers/intent.matcher.ts
CS=src/conversation/conversation.service.ts

run_be "M3 data passada passa na etapa de editar" $RC 's/if (date.ymd < today) return/if (false) return/'
run_be "M4 'sem data' deixa de ser recusa em lembrete" $RC "s/normalize(trimmed) === 'sem data'/normalize(trimmed) === 'sem-data-zz'/"
run_be "M8 editar lembrete aceita corpo sem a palavra (confisca o 8a)" $IM '/!REMINDER_NOUNS.has/d'
run_be "M11 marcar como lido vira no-op (nao chama o servico)" $CS 's/await this.notifications.markAsRead(userId, row.id);//'

echo "== reexecucao encerrada"

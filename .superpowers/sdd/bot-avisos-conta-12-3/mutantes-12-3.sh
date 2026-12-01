#!/bin/bash
# Mutantes 12.3: avisos e conta no bot — matcher, módulos puros e motor (contrato 12.3).
# Cada mutante quebra uma decisão do contrato; a bateria detectora é toda a pasta conversation.
L=/home/caminhao/coding/codeStage/Lumen
B=/home/caminhao/tmp-lumen/mut-backup-12-3
mkdir -p $B

run_be() {
  local nome="$1" ar="$2" sed_expr="$3"
  cp "$L/backend/$ar" $B/be-$(basename $ar)
  sed -i "$sed_expr" "$L/backend/$ar"
  out=$(cd $L/backend && nice -n 19 npx jest --silent --maxWorkers=1 src/conversation 2>&1 | grep -E "^(Tests|Test Suites):" | tr '\n' ' ')
  cp $B/be-$(basename $ar) "$L/backend/$ar"
  if echo "$out" | grep -qE "[1-9][0-9]* failed"; then echo "MORTO: $nome ($out)"; else echo "SOBREVIVEU: $nome ($out)"; fi
}

RC=src/conversation/reminder-change.ts
AM=src/conversation/alert-mark.ts
CT=src/conversation/conta-texts.ts
IM=src/conversation/parsers/intent.matcher.ts
CS=src/conversation/conversation.service.ts

run_be "M1 hora do lembrete ignora o fuso (wall-clock vira UTC puro)" $RC 's/return wall - (zonedAsUtc(new Date(firstGuess), timeZone) - firstGuess);/return wall;/'
run_be "M2 'amanhã' do motor vira depois-de-amanhã" $RC 's/+ 86_400_000/+ 172_800_000/'
run_be "M3 data passada passa na etapa de editar" $RC 's/if (date.ymd < today) return { ok: false, text: REMINDER_REPLIES.pastDate };// mut/'
run_be "M4 'sem data' deixa de ser recusa em lembrete" $RC "s/if (normalize(trimmed) === 'sem data') return { ok: false, text: REMINDER_REPLIES.noNoDate };// mut/"
run_be "M5 rótulo perde a palavra 'amanhã'" $RC "s/if (ymd === tomorrowYmd(today)) return 'amanhã às 09:00';//"
run_be "M6 sem data no criar vira HOJE (perde a D2 do amanhã)" $CS 's/ymd: ymd ?? tomorrowYmd(today),/ymd: ymd ?? today,/'
run_be "M7 hora gravada são 12 no fuso em vez das 09" $CS 's/utcMsForWallClock(draft.ymd, REMINDER_HOUR, REMINDER_MINUTE, timezone)/utcMsForWallClock(draft.ymd, 12, 0, timezone)/'
run_be "M8 editar lembrete aceita corpo sem a palavra (confisca o 8a)" $IM 's/if (rest.length === 0 || !REMINDER_NOUNS.has(normalizeWord(rest\[0\]))) return null;// mut/'
run_be "M9 'comentario' deixa de ser feedback" $IM "s/if (words\[0\] === 'feedback' || words\[0\] === 'comentario') {/if (words[0] === 'feedback') {/"
run_be "M10 'como lido' do fim da frase entra na busca" $IM "s/while (rest.length > 0 \&\& \['como', 'lido', 'lidos'\].includes/while (false \&\& ['como', 'lido', 'lidos'].includes/"
run_be "M11 marcar como lido vira no-op (não chama o serviço)" $CS 's/await this.notifications.markAsRead(userId, row.id);// mut/'
run_be "M12 apagar lembrete para no passo da escolha (pendingField preso)" $CS "/private async answerReminderChange/,/private async reminderChangeText/s/draft.pendingField = draft.action === 'EDIT' ? 'change' : null;/draft.pendingField = 'change';/"
run_be "M13 marcar todos abre rascunho mesmo sem nada não lido" $CS '/private async startAlertMark/,/private async searchAlerts/s/if (unread.length === 0) {/if (false) {/'
run_be "M14 bug report grava como FEEDBACK" $CS "s/type: draft.type,/type: 'FEEDBACK',/"
run_be "M15 plano mostra limites mesmo com billing desligado" $CT 's/if (!usage.enforced) {/if (false) {/'
run_be "M16 Selah sem limite ganha renovação (inverte o null)" $CT "s/const when = selah.limit === null ? '' :/const when = selah.limit !== null ? '' :/"
run_be "M17 lista de lembretes mostra também os enviados" $CS '/private async remindersReply/,/private async alertsReply/s/where: { userId, status: ReminderStatus.SCHEDULED },/where: { userId },/'
run_be "M18 editar lembrete com corpo para de buscar no corpo" $CS '/private async startReminderChange/,/private async searchReminders/s/if (body.length > 0) {/if (false) {/'
run_be "M19 cabeçalho conta não lidos mesmo com zero" $AM 's/const header = unread > 0/const header = unread >= 0/'
run_be "M20 criar deixa de recusar data passada" $CS '/private async startReminderDraft/,/private async answerReminder/s/if (ymd !== null \&\& ymd < today) {/if (false) {/'
run_be "M21 escolha por número erra o alvo (off-by-one)" $CS '/private async answerReminderChange/,/private async reminderChangeText/s/draft.candidateIds\[Number(value) - 1\]/draft.candidateIds[Number(value)]/'

echo "== mutantes 12.3 encerrados"

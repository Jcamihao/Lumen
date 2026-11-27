import { BadRequestException } from '@nestjs/common';
import { ConversationWriteRules } from '../../recurring-transactions/conversation-write.types';
import { utcDate } from '../../recurring-transactions/recurrence.util';
import { InstallmentFirstDueChangedError } from '../conversation-write.types';

/** '2026-10-05' ou '2026-10-05T...' -> meia-noite UTC daquele dia. */
export function parseDateOnly(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return utcDate(year, month - 1, day);
}

/** Data-so UTC como 'AAAA-MM-DD'. */
export function toYmd(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function assertFirstDueAllowed(firstDue: Date, today: Date, rules?: ConversationWriteRules) {
  if (rules?.notBefore === 'today' && firstDue < today) {
    throw new InstallmentFirstDueChangedError(toYmd(today));
  }
  assertWithinWindow(firstDue, today);
}

/** Mesmo limite das contas fixas: sem historico retroativo em massa, nem vencimento longe demais. */
function assertWithinWindow(firstDue: Date, today: Date) {
  const earliest = utcDate(today.getUTCFullYear(), today.getUTCMonth() - 1, 1);
  const latest = utcDate(today.getUTCFullYear() + 2, today.getUTCMonth(), today.getUTCDate());

  if (firstDue < earliest) {
    throw new BadRequestException('O vencimento da 1a parcela nao pode ser anterior ao mes passado.');
  }
  if (firstDue > latest) {
    throw new BadRequestException('O vencimento da 1a parcela esta longe demais (maximo 2 anos).');
  }
}

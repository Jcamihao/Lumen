import { BadRequestException } from '@nestjs/common';
import { utcDate } from '../recurrence.util';

const MAX_YEARS_AHEAD = 2;

/** Sem historico retroativo em massa: no maximo desde o mes passado; no maximo 2 anos a frente. */
export function assertScheduleWindow(firstDue: Date, endDate: Date | null, today: Date) {
  const earliest = utcDate(today.getUTCFullYear(), today.getUTCMonth() - 1, 1);
  const latest = utcDate(today.getUTCFullYear() + MAX_YEARS_AHEAD, today.getUTCMonth(), today.getUTCDate());

  if (firstDue < earliest) {
    throw new BadRequestException('O primeiro vencimento nao pode ser anterior ao mes passado.');
  }
  if (firstDue > latest) {
    throw new BadRequestException('O primeiro vencimento esta longe demais (maximo 2 anos).');
  }
  if (endDate && endDate < firstDue) {
    throw new BadRequestException('A data final nao pode ser anterior ao primeiro vencimento.');
  }
}

import { BadRequestException } from '@nestjs/common';
import { Prisma, RecurringTransaction } from '@prisma/client';

/** Ativar conta que já passou da data final é recusado; a edição sem ativar passa. */
export function assertEndDateNotPassed(
  data: Prisma.RecurringTransactionUncheckedUpdateInput,
  existing: RecurringTransaction,
  isActive: boolean | undefined,
) {
  const finalEndDate = data.endDate === undefined ? existing.endDate : (data.endDate as Date | null);
  const finalNext = (data.nextDueDate as Date | undefined) ?? existing.nextDueDate;

  if (finalEndDate && finalNext > finalEndDate && isActive === true) {
    throw new BadRequestException('A conta ja passou da data final; ajuste ou remova a data final.');
  }
}

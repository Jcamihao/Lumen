import { Prisma, RecurringTransaction } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { parseDateOnly } from '../date-only';
import { assertEndDateNotPassed } from './end-date-guard';
import { UpdateRecurringTransactionDto } from '../dto/update-recurring-transaction.dto';
import { todayFor } from '../persistence/user-today';
import { firstOccurrenceOnOrAfter } from '../recurrence.util';

/** Campos enviados, sem calendário: só o que o dono mandou muda. */
export function patchFields(dto: UpdateRecurringTransactionDto) {
  const data: Prisma.RecurringTransactionUncheckedUpdateInput = {};

  if (dto.description !== undefined) data.description = dto.description.trim();
  if (dto.amount !== undefined) data.amount = new Prisma.Decimal(dto.amount);
  if (dto.categoryId !== undefined) data.categoryId = dto.categoryId;
  if (dto.paymentMethod !== undefined) data.paymentMethod = dto.paymentMethod;
  if (dto.endDate !== undefined) {
    data.endDate = dto.endDate === null ? null : parseDateOnly(dto.endDate);
  }
  if (dto.isActive !== undefined) data.isActive = dto.isActive;

  return data;
}

/** Próximo vencimento que ainda vem a partir de hoje, no dia de referência da conta. */
export async function resumeDueDate(prisma: PrismaService, userId: string, existing: RecurringTransaction) {
  const today = await todayFor(prisma, userId);
  return firstOccurrenceOnOrAfter(existing.nextDueDate, today, existing.frequency, existing.anchorDay);
}

/** Monta o que muda numa edição: campos enviados, retomada e a regra da data final. */
export async function buildUpdateData(
  prisma: PrismaService,
  userId: string,
  existing: RecurringTransaction,
  dto: UpdateRecurringTransactionDto,
) {
  const data = patchFields(dto);
  if (dto.isActive && !existing.isActive) {
    data.nextDueDate = await resumeDueDate(prisma, userId, existing);
  }
  assertEndDateNotPassed(data, existing, dto.isActive);
  return data;
}

import { NotFoundException } from '@nestjs/common';
import { Prisma, RecurringTransaction } from '@prisma/client';
import { resolveCardForUpdate, withCardGuard } from '../../credit-cards/card-link';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateRecurringTransactionDto } from '../dto/update-recurring-transaction.dto';
import { RECURRING_NOT_FOUND } from '../read/find-owned';

/** Cartão: com cardId ou forma de pagamento o update roda sob o lock do User e relê o estado gravado. */
export async function writeUpdate(
  prisma: PrismaService,
  userId: string,
  id: string,
  existing: RecurringTransaction,
  dto: UpdateRecurringTransactionDto,
  data: Prisma.RecurringTransactionUncheckedUpdateInput,
) {
  const cardLock = dto.cardId !== undefined || dto.paymentMethod !== undefined;

  await withCardGuard(prisma, userId, cardLock, async (db) => {
    const current = cardLock
      ? await db.recurringTransaction.findFirst({
          where: { id, userId },
          select: { cardId: true, paymentMethod: true, type: true },
        })
      : existing;
    if (!current) {
      throw new NotFoundException(RECURRING_NOT_FOUND);
    }
    const cardPatch = await resolveCardForUpdate(db, userId, current, dto);
    await db.recurringTransaction.update({ where: { id }, data: { ...data, ...cardPatch } });
  });
}

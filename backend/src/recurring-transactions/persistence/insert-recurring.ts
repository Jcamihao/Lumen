import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { lockForCardLink, resolveCardForCreate } from '../../credit-cards/card-link';
import { CreateRecurringTransactionDto } from '../dto/create-recurring-transaction.dto';
import { transactionWithUncertainCommit } from './uncertain-write';

export interface RecurringPlan {
  description: string;
  firstDue: Date;
  endDate: Date | null;
}

/** Uma única escrita: cartão com lock do User antes de ler o cartão (mesma ordem do domínio de cartão). */
export function insertRecurring(
  prisma: PrismaService,
  userId: string,
  dto: CreateRecurringTransactionDto,
  plan: RecurringPlan,
) {
  return transactionWithUncertainCommit(prisma, async (tx) => {
    await lockForCardLink(tx, userId, dto.cardId);
    const cardId = await resolveCardForCreate(tx, userId, dto.cardId, dto.paymentMethod, dto.type);
    return tx.recurringTransaction.create({
      data: {
        userId,
        type: dto.type,
        description: plan.description,
        amount: new Prisma.Decimal(dto.amount),
        categoryId: dto.categoryId ?? null,
        paymentMethod: dto.paymentMethod ?? null,
        cardId,
        frequency: dto.frequency,
        anchorDay: plan.firstDue.getUTCDate(),
        nextDueDate: plan.firstDue,
        endDate: plan.endDate,
      },
    });
  });
}

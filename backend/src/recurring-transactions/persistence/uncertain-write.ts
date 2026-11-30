import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RecurringWriteUncertainError } from '../conversation-write.types';

/**
 * Roda o trabalho em transação. Se o trabalho concluiu e o commit falhou, o resultado é
 * desconhecido: não dá para afirmar que não gravou.
 */
export async function transactionWithUncertainCommit<T>(
  prisma: PrismaService,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let workFinished = false;
  try {
    return await prisma.$transaction(async (tx) => {
      const result = await work(tx);
      workFinished = true;
      return result;
    });
  } catch (error) {
    if (workFinished) {
      throw new RecurringWriteUncertainError();
    }
    throw error;
  }
}

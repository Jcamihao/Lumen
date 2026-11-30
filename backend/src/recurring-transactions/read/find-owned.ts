import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export const RECURRING_NOT_FOUND = 'Conta fixa nao encontrada.';

/** Conta do próprio usuário com categoria e nome do cartão; conta alheia ou inexistente = 404. */
export async function findOwned(prisma: PrismaService, userId: string, id: string) {
  const item = await prisma.recurringTransaction.findFirst({
    where: { id, userId },
    include: { category: true, card: { select: { name: true } } },
  });

  if (!item) {
    throw new NotFoundException(RECURRING_NOT_FOUND);
  }

  return item;
}

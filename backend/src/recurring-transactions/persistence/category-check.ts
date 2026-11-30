import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RecurringTransaction } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Categoria precisa ser do dono e do mesmo tipo da conta. Sem categoria, nada a conferir. */
export async function assertCategoryMatches(
  prisma: PrismaService,
  userId: string,
  categoryId: string | undefined | null,
  type: RecurringTransaction['type'],
) {
  if (!categoryId) {
    return;
  }

  const category = await prisma.financeCategory.findFirst({
    where: { id: categoryId, userId },
  });

  if (!category) {
    throw new NotFoundException('Categoria financeira invalida.');
  }
  if (category.type !== type) {
    throw new BadRequestException('A categoria nao corresponde ao tipo da conta.');
  }
}

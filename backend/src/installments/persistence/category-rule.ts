import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export async function assertExpenseCategory(prisma: PrismaService, userId: string, categoryId: string | undefined) {
  if (!categoryId) {
    return;
  }

  const category = await prisma.financeCategory.findFirst({
    where: { id: categoryId, userId },
  });

  if (!category) {
    throw new NotFoundException('Categoria financeira invalida.');
  }

  if (category.type !== 'EXPENSE') {
    throw new BadRequestException('Compra parcelada so aceita categoria de despesa.');
  }
}

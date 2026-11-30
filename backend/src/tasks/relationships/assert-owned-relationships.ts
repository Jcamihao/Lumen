import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export async function assertOwnedRelationships(
  prisma: PrismaService,
  userId: string,
  dto: { categoryId?: string | null; linkedGoalId?: string | null },
) {
  if (dto.categoryId) {
    await assertCategoryOwned(prisma, userId, dto.categoryId);
  }
  if (dto.linkedGoalId) {
    await assertGoalOwned(prisma, userId, dto.linkedGoalId);
  }
}

async function assertCategoryOwned(prisma: PrismaService, userId: string, categoryId: string) {
  const category = await prisma.taskCategory.findFirst({
    where: { id: categoryId, userId },
  });

  if (!category) {
    throw new NotFoundException('Categoria de tarefa invalida.');
  }
}

async function assertGoalOwned(prisma: PrismaService, userId: string, goalId: string) {
  const goal = await prisma.goal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    throw new NotFoundException('Meta vinculada nao encontrada.');
  }
}

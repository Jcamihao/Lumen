import { Prisma } from '@prisma/client';

export const TASK_INCLUDE = {
  category: true,
  subtasks: { orderBy: { sortOrder: 'asc' } },
} satisfies Prisma.TaskInclude;

import { Prisma, TaskStatus } from '@prisma/client';
import { UpdateTaskDto } from '../dto/update-task.dto';
import { buildSubtaskRows } from '../subtask-rows';
import { StreakFields } from './completion';

export function buildUpdateData(dto: UpdateTaskDto, streakFields: StreakFields) {
  return {
    title: dto.title,
    description: dto.description,
    dueDate: toDueDate(dto.dueDate),
    status: dto.status,
    priority: dto.priority,
    categoryId: dto.categoryId,
    isRecurring: dto.isRecurring,
    recurrenceRule: dto.recurrenceRule,
    ...streakFields,
    hasFinancialImpact: dto.hasFinancialImpact,
    estimatedAmount: toEstimatedAmount(dto.estimatedAmount),
    linkedGoalId: dto.linkedGoalId,
    completedAt: completedAtFor(dto.status),
    subtasks: dto.subtasks
      ? { deleteMany: {}, create: buildSubtaskRows(dto.subtasks) }
      : undefined,
  };
}

function toDueDate(dueDate: string | null | undefined) {
  if (dueDate === null) return null;
  return dueDate ? new Date(dueDate) : undefined;
}

function toEstimatedAmount(amount: number | null | undefined) {
  if (amount === null) return null;
  return amount !== undefined ? new Prisma.Decimal(amount) : undefined;
}

function completedAtFor(status: TaskStatus | undefined) {
  if (status === TaskStatus.DONE) return new Date();
  return status ? null : undefined;
}

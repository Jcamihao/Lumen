import { Prisma, TaskStatus } from '@prisma/client';
import { CreateTaskDto } from '../dto/create-task.dto';
import { buildSubtaskRows } from '../subtask-rows';

export function buildCreateTaskData(userId: string, dto: CreateTaskDto) {
  return {
    userId,
    title: dto.title,
    description: dto.description,
    dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
    status: dto.status ?? TaskStatus.PENDING,
    priority: dto.priority,
    categoryId: dto.categoryId,
    isRecurring: dto.isRecurring ?? false,
    recurrenceRule: dto.recurrenceRule,
    hasFinancialImpact: dto.hasFinancialImpact ?? false,
    estimatedAmount: estimatedAmountFor(dto.estimatedAmount),
    linkedGoalId: dto.linkedGoalId,
    completedAt: dto.status === TaskStatus.DONE ? new Date() : null,
    subtasks: subtasksFor(dto.subtasks),
  };
}

function estimatedAmountFor(amount: CreateTaskDto['estimatedAmount']) {
  return amount !== undefined ? new Prisma.Decimal(amount) : undefined;
}

function subtasksFor(subtasks: CreateTaskDto['subtasks']) {
  return subtasks?.length ? { create: buildSubtaskRows(subtasks) } : undefined;
}

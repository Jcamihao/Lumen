import { Task, TaskStatus } from '@prisma/client';
import { computeNextDueDate } from './next-due-date';

export function buildNextOccurrence(userId: string, completed: Task) {
  return {
    userId,
    title: completed.title,
    description: completed.description,
    status: TaskStatus.PENDING,
    priority: completed.priority,
    categoryId: completed.categoryId,
    isRecurring: true,
    recurrenceRule: completed.recurrenceRule,
    streakCount: completed.streakCount,
    longestStreak: completed.longestStreak,
    hasFinancialImpact: completed.hasFinancialImpact,
    estimatedAmount: completed.estimatedAmount,
    linkedGoalId: completed.linkedGoalId,
    dueDate: nextDueDateOf(completed),
  };
}

function nextDueDateOf(completed: Task) {
  if (!completed.dueDate || !completed.recurrenceRule) return null;
  return computeNextDueDate(completed.dueDate, completed.recurrenceRule);
}

import { Task, TaskStatus } from '@prisma/client';
import { UpdateTaskDto } from '../dto/update-task.dto';

export type StreakFields = { streakCount?: number; longestStreak?: number };

export function isCompletingNow(existing: Task, dto: UpdateTaskDto) {
  return dto.status === TaskStatus.DONE && existing.status !== TaskStatus.DONE;
}

export function habitStreakFields(existing: Task, dto: UpdateTaskDto): StreakFields {
  const isHabitCompletion =
    isCompletingNow(existing, dto) && existing.isRecurring && !!existing.recurrenceRule;
  if (!isHabitCompletion) return {};

  const completedAt = new Date();
  const onTime = !existing.dueDate || completedAt <= existing.dueDate;
  const streakCount = onTime ? existing.streakCount + 1 : 1;
  return { streakCount, longestStreak: Math.max(existing.longestStreak, streakCount) };
}

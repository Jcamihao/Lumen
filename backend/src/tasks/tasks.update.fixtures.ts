import { TasksService } from "./tasks.service";

export const INCLUDE = {
  include: { category: true, subtasks: { orderBy: { sortOrder: "asc" } } },
};

export const baseTask = {
  id: "task-1",
  userId: "user-1",
  title: "Pagar conta",
  description: null,
  status: "PENDING",
  priority: "MEDIUM",
  dueDate: null,
  categoryId: null,
  isRecurring: false,
  recurrenceRule: null,
  streakCount: 0,
  longestStreak: 0,
  hasFinancialImpact: false,
  estimatedAmount: null,
  linkedGoalId: null,
  completedAt: null,
  category: null,
  subtasks: [],
};

const defined = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

export const buildTasks = (task: any = baseTask, found: { category?: any; goal?: any } = {}) => {
  const prisma: any = {
    task: {
      findFirst: jest.fn().mockResolvedValue(task),
      update: jest.fn().mockImplementation(({ data }: any) =>
        Promise.resolve({ ...task, ...defined(data) }),
      ),
      create: jest.fn().mockResolvedValue({ id: "task-2" }),
    },
    taskCategory: { findFirst: jest.fn().mockResolvedValue(found.category ?? null) },
    goal: { findFirst: jest.fn().mockResolvedValue(found.goal ?? null) },
  };
  const lifeEngine = { touchUserData: jest.fn().mockResolvedValue(undefined) };
  return { service: new TasksService(prisma, lifeEngine as any), prisma, lifeEngine };
};

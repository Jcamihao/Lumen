import { baseTask, buildTasks as build } from "./tasks.update.fixtures";

const NOW = new Date("2026-01-15T12:00:00.000Z");

describe("TasksService.update: mutantes sobreviventes (habito e recorrencia)", () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it("tarefa com regra mas isRecurring=false: concluir nao mexe na sequencia nem gera proxima", async () => {
    const task = { ...baseTask, isRecurring: false, recurrenceRule: "daily", streakCount: 2, longestStreak: 2 };
    const { service, prisma } = build(task);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    const data = prisma.task.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("streakCount");
    expect(data).not.toHaveProperty("longestStreak");
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("concluir exatamente no prazo conta como em dia: sequencia sobe", async () => {
    const task = { ...baseTask, isRecurring: true, recurrenceRule: "daily", dueDate: NOW, streakCount: 2, longestStreak: 2 };
    const { service, prisma } = build(task);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.update.mock.calls[0][0].data).toMatchObject({ streakCount: 3, longestStreak: 3 });
  });

  it("recorrente sem regra: concluir nao gera proxima ocorrencia", async () => {
    const task = { ...baseTask, isRecurring: true, recurrenceRule: null };
    const { service, prisma } = build(task);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("regra em maiusculas (DAILY) vale como daily: +1 dia, nao o padrao semanal", async () => {
    const task = { ...baseTask, isRecurring: true, recurrenceRule: "DAILY", dueDate: NOW };
    const { service, prisma } = build(task);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create.mock.calls[0][0].data.dueDate.toISOString().slice(0, 10)).toBe("2026-01-16");
  });

  it("proxima ocorrencia nasce com o userId do dono", async () => {
    const task = { ...baseTask, isRecurring: true, recurrenceRule: "weekly" };
    const { service, prisma } = build(task);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create.mock.calls[0][0].data.userId).toBe("user-1");
  });
});

import { NotFoundException } from "@nestjs/common";
import { TasksService } from "./tasks.service";
import { INCLUDE, baseTask, buildTasks as build } from "./tasks.update.fixtures";

describe("TasksService.update (caracterizacao: relacoes, efeitos e recorrencia)", () => {
  it("categoria e meta validas: checa dono e grava os ids", async () => {
    const { service, prisma } = build(baseTask, { category: { id: "cat-1" }, goal: { id: "goal-1" } });

    await service.update("user-1", "task-1", { categoryId: "cat-1", linkedGoalId: "goal-1" } as any);

    expect(prisma.taskCategory.findFirst).toHaveBeenCalledWith({ where: { id: "cat-1", userId: "user-1" } });
    expect(prisma.goal.findFirst).toHaveBeenCalledWith({ where: { id: "goal-1", userId: "user-1" } });
    expect(prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { categoryId: "cat-1", linkedGoalId: "goal-1" } }),
    );
  });

  it("categoria alheia: 404 'Categoria de tarefa invalida.' e nada gravado", async () => {
    const { service, prisma } = build();

    await expect(
      service.update("user-1", "task-1", { categoryId: "cat-x" } as any),
    ).rejects.toThrow(new NotFoundException("Categoria de tarefa invalida."));
    expect(prisma.task.update).not.toHaveBeenCalled();
  });

  it("meta alheia: 404 'Meta vinculada nao encontrada.' e nada gravado", async () => {
    const { service, prisma } = build();

    await expect(
      service.update("user-1", "task-1", { linkedGoalId: "goal-x" } as any),
    ).rejects.toThrow(new NotFoundException("Meta vinculada nao encontrada."));
    expect(prisma.task.update).not.toHaveBeenCalled();
  });

  it("limpa categoria, meta, recorrencia e valor com null", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", {
      categoryId: null,
      linkedGoalId: null,
      recurrenceRule: null,
      estimatedAmount: null,
    } as any);

    expect(prisma.taskCategory.findFirst).not.toHaveBeenCalled();
    expect(prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { categoryId: null, linkedGoalId: null, recurrenceRule: null, estimatedAmount: null },
      }),
    );
  });

  it("touchUserData roda depois da gravacao; se falha, update rejeita e nao gera proxima", async () => {
    const recurring = { ...baseTask, isRecurring: true, recurrenceRule: "daily", dueDate: new Date("2026-01-15T12:00:00.000Z") };
    const { service, prisma, lifeEngine } = build(recurring);
    lifeEngine.touchUserData.mockRejectedValueOnce(new Error("db down"));

    await expect(service.update("user-1", "task-1", { status: "DONE" } as any)).rejects.toThrow("db down");

    expect(prisma.task.update.mock.invocationCallOrder[0]).toBeLessThan(lifeEngine.touchUserData.mock.invocationCallOrder[0]);
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("proxima ocorrencia copia os campos da tarefa concluida", async () => {
    const recurring = {
      ...baseTask,
      isRecurring: true,
      recurrenceRule: "weekly",
      priority: "HIGH",
      categoryId: "cat-1",
      streakCount: 2,
      longestStreak: 4,
      hasFinancialImpact: true,
    };
    const { service, prisma } = build(recurring, { category: { id: "cat-1" } });

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        title: "Pagar conta",
        description: null,
        status: "PENDING",
        priority: "HIGH",
        categoryId: "cat-1",
        isRecurring: true,
        recurrenceRule: "weekly",
        streakCount: 3,
        longestStreak: 4,
        hasFinancialImpact: true,
        estimatedAmount: null,
        linkedGoalId: null,
        dueDate: null,
      },
    });
  });

  it.each([
    ["daily", "2026-01-16"],
    ["weekly", "2026-01-22"],
    ["biweekly", "2026-01-29"],
    ["monthly", "2026-02-15"],
    ["quarterly", "2026-04-15"],
    ["yearly", "2027-01-15"],
    ["3d", "2026-01-18"],
    ["2w", "2026-01-29"],
    ["2m", "2026-03-15"],
    [" WEEKLY ", "2026-01-22"],
    ["sometimes", "2026-01-22"],
  ])("regra %j gera proximo prazo %s", async (rule, expected) => {
    const recurring = { ...baseTask, isRecurring: true, recurrenceRule: rule, dueDate: new Date("2026-01-15T12:00:00.000Z") };
    const { service, prisma } = build(recurring);

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create.mock.calls[0][0].data.dueDate.toISOString().slice(0, 10)).toBe(expected);
  });
});

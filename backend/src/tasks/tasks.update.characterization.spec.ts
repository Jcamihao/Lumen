import { Prisma } from "@prisma/client";
import { INCLUDE, buildTasks as build, baseTask } from "./tasks.update.fixtures";

describe("TasksService.update (caracterizacao: dados e validacao)", () => {
  it("conclui tarefa comum: grava DONE e completedAt, sem recorrencia", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.update).toHaveBeenCalledWith({
      where: { id: "task-1" },
      data: { status: "DONE", completedAt: expect.any(Date) },
      ...INCLUDE,
    });
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("reabre tarefa concluida: volta a PENDING e zera completedAt", async () => {
    const { service, prisma } = build({ ...baseTask, status: "DONE" });

    await service.update("user-1", "task-1", { status: "PENDING" } as any);

    expect(prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "PENDING", completedAt: null } }),
    );
  });

  it("sem status: nao mexe em status nem em completedAt", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", { title: "Nova" } as any);

    expect(prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { title: "Nova" } }),
    );
  });

  it("prazo em texto vira Date; prazo null limpa; ausente nao mexe", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", { dueDate: "2026-09-01" } as any);
    await service.update("user-1", "task-1", { dueDate: null } as any);
    await service.update("user-1", "task-1", { priority: "HIGH" } as any);

    const [setDate, clearDate, untouched] = prisma.task.update.mock.calls.map((c: any) => c[0].data);
    expect(setDate.dueDate).toEqual(new Date("2026-09-01"));
    expect(clearDate.dueDate).toBeNull();
    expect(untouched.dueDate).toBeUndefined();
  });

  it("valor estimado vira Decimal na gravacao e Number na resposta", async () => {
    const { service, prisma } = build();

    const result = await service.update("user-1", "task-1", { estimatedAmount: 12.5 } as any);

    expect(prisma.task.update.mock.calls[0][0].data.estimatedAmount).toEqual(new Prisma.Decimal(12.5));
    expect(result.estimatedAmount).toBe(12.5);
  });

  it("subtarefas: troca a lista inteira, com sortOrder pelo indice", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", {
      subtasks: [
        { title: "a" },
        { title: "b", isCompleted: true },
      ],
    } as any);

    expect(prisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          subtasks: {
            deleteMany: {},
            create: [
              { title: "a", isCompleted: false, completedAt: null, sortOrder: 0 },
              { title: "b", isCompleted: true, completedAt: expect.any(Date), sortOrder: 1 },
            ],
          },
        },
      }),
    );
  });

  it("subtarefas [] apaga todas; sem o campo, nao mexe nelas", async () => {
    const { service, prisma } = build();

    await service.update("user-1", "task-1", { subtasks: [] } as any);
    await service.update("user-1", "task-1", { title: "x" } as any);

    expect(prisma.task.update.mock.calls[0][0].data.subtasks).toEqual({ deleteMany: {}, create: [] });
    expect(prisma.task.update.mock.calls[1][0].data.subtasks).toBeUndefined();
  });

  it("tarefa nao recorrente com regra residual nao gera proxima ocorrencia", async () => {
    const { service, prisma } = build({ ...baseTask, isRecurring: false, recurrenceRule: "daily" });

    await service.update("user-1", "task-1", { status: "DONE" } as any);

    expect(prisma.task.create).not.toHaveBeenCalled();
  });
});

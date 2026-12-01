import { NotFoundException } from "@nestjs/common";
import { Prisma, TaskStatus } from "@prisma/client";
import { INCLUDE, buildTasks as build } from "./tasks.update.fixtures";

describe("TasksService.create (caracterizacao)", () => {
  const minimal = { title: "Pagar conta" } as any;

  it("grava os padroes: PENDING, sem recorrencia, sem impacto financeiro, sem concluido", async () => {
    const { service, prisma } = build();

    await service.create("user-1", minimal);

    expect(prisma.task.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        title: "Pagar conta",
        description: undefined,
        dueDate: undefined,
        status: TaskStatus.PENDING,
        priority: undefined,
        categoryId: undefined,
        isRecurring: false,
        recurrenceRule: undefined,
        hasFinancialImpact: false,
        estimatedAmount: undefined,
        linkedGoalId: undefined,
        completedAt: null,
        subtasks: undefined,
      },
      ...INCLUDE,
    });
  });

  it("criada como DONE: grava completedAt com a data de agora", async () => {
    const { service, prisma } = build();

    await service.create("user-1", { title: "Feita", status: TaskStatus.DONE } as any);

    expect(prisma.task.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: TaskStatus.DONE, completedAt: expect.any(Date) }),
      }),
    );
  });

  it("prazo em texto vira Date e valor estimado vira Decimal exato", async () => {
    const { service, prisma } = build();

    await service.create("user-1", {
      title: "Dentista",
      dueDate: "2026-12-05",
      estimatedAmount: 150.5,
      hasFinancialImpact: true,
    } as any);

    expect(prisma.task.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          dueDate: new Date("2026-12-05"),
          estimatedAmount: new Prisma.Decimal(150.5),
          hasFinancialImpact: true,
        }),
      }),
    );
  });

  it("subtarefas viram linhas com ordem e concluida conforme a entrada", async () => {
    const { service, prisma } = build();

    await service.create("user-1", {
      title: "Viagem",
      subtasks: [{ title: "Passagem" }, { title: "Hotel", isCompleted: true }],
    } as any);

    const { subtasks } = prisma.task.create.mock.calls[0][0].data;
    expect(subtasks.create).toEqual([
      { title: "Passagem", isCompleted: false, completedAt: null, sortOrder: 0 },
      { title: "Hotel", isCompleted: true, completedAt: expect.any(Date), sortOrder: 1 },
    ]);
  });

  it("lista de subtarefas vazia nao cria subtarefas", async () => {
    const { service, prisma } = build();

    await service.create("user-1", { title: "Sem subtarefas", subtasks: [] } as any);

    expect(prisma.task.create.mock.calls[0][0].data.subtasks).toBeUndefined();
  });

  it("categoria de outro usuario ou inexistente: 404 e nada gravado", async () => {
    const { service, prisma } = build();

    await expect(service.create("user-1", { title: "x", categoryId: "cat-alheia" } as any)).rejects.toThrow(
      new NotFoundException("Categoria de tarefa invalida."),
    );
    expect(prisma.taskCategory.findFirst).toHaveBeenCalledWith({ where: { id: "cat-alheia", userId: "user-1" } });
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("meta vinculada de outro usuario: 404 e nada gravado", async () => {
    const { service, prisma } = build();

    await expect(service.create("user-1", { title: "x", linkedGoalId: "goal-alheia" } as any)).rejects.toThrow(
      new NotFoundException("Meta vinculada nao encontrada."),
    );
    expect(prisma.goal.findFirst).toHaveBeenCalledWith({ where: { id: "goal-alheia", userId: "user-1" } });
    expect(prisma.task.create).not.toHaveBeenCalled();
  });

  it("categoria e meta do proprio usuario passam e a tarefa e gravada", async () => {
    const { service, prisma } = build({}, { category: { id: "cat-1" }, goal: { id: "goal-1" } });

    await service.create("user-1", { title: "x", categoryId: "cat-1", linkedGoalId: "goal-1" } as any);

    expect(prisma.task.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ categoryId: "cat-1", linkedGoalId: "goal-1" }) }),
    );
  });

  it("depois de gravar, atualiza os dados do usuario e devolve estimatedAmount como numero", async () => {
    const { service, lifeEngine, prisma } = build();
    prisma.task.create.mockResolvedValue({ id: "task-2", estimatedAmount: new Prisma.Decimal("20.10") });

    const result = await service.create("user-1", { title: "x", estimatedAmount: 20.1 } as any);

    expect(lifeEngine.touchUserData).toHaveBeenCalledWith("user-1");
    expect(result.estimatedAmount).toBe(20.1);
  });

  it("sem valor estimado, a resposta traz estimatedAmount null", async () => {
    const { service, prisma } = build();
    prisma.task.create.mockResolvedValue({ id: "task-2", estimatedAmount: null });

    const result = await service.create("user-1", minimal);

    expect(result.estimatedAmount).toBeNull();
  });
});

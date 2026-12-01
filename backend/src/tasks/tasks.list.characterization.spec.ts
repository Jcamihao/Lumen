import { ListTasksQueryDto } from "./dto/list-tasks-query.dto";
import { INCLUDE, buildTasks as build } from "./tasks.update.fixtures";

describe("TasksService.list (caracterizacao)", () => {
  const query = (overrides: Record<string, unknown> = {}) => overrides as unknown as ListTasksQueryDto;

  it("sem filtros: so o dono e a ordenacao por prazo e criacao", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([]);

    await service.list("user-1", query());

    expect(prisma.task.findMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        status: undefined,
        priority: undefined,
        categoryId: undefined,
        title: undefined,
        dueDate: undefined,
      },
      ...INCLUDE,
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    });
  });

  it("status, prioridade e categoria vao direto para o where", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([]);

    await service.list("user-1", query({ status: "DONE", priority: "HIGH", categoryId: "cat-1" }));

    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ userId: "user-1", status: "DONE", priority: "HIGH", categoryId: "cat-1" }),
    );
  });

  it("busca por titulo e case-insensitive", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([]);

    await service.list("user-1", query({ search: "conta" }));

    expect(prisma.task.findMany.mock.calls[0][0].where.title).toEqual({ contains: "conta", mode: "insensitive" });
  });

  it("intervalo de prazo: gte com dueFrom e lte com dueTo, ambos como Date", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([]);

    await service.list("user-1", query({ dueFrom: "2026-12-01", dueTo: "2026-12-31" }));

    expect(prisma.task.findMany.mock.calls[0][0].where.dueDate).toEqual({
      gte: new Date("2026-12-01"),
      lte: new Date("2026-12-31"),
    });
  });

  it("so dueTo: gte fica undefined e lte e Date", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([]);

    await service.list("user-1", query({ dueTo: "2026-12-31" }));

    expect(prisma.task.findMany.mock.calls[0][0].where.dueDate).toEqual({
      gte: undefined,
      lte: new Date("2026-12-31"),
    });
  });

  it("devolve cada tarefa com estimatedAmount numerico ou null", async () => {
    const { service, prisma } = build();
    prisma.task.findMany = jest.fn().mockResolvedValue([
      { id: "a", estimatedAmount: { toString: () => "12.5", valueOf: () => 12.5 } },
      { id: "b", estimatedAmount: null },
    ]);

    const result = await service.list("user-1", query());

    expect(result).toEqual([
      { id: "a", estimatedAmount: 12.5 },
      { id: "b", estimatedAmount: null },
    ]);
  });
});

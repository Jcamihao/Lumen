import { buildTasks as build } from "./tasks.update.fixtures";

describe("TasksService.create (recorrencia)", () => {
  it("grava isRecurring e recurrenceRule enviados no corpo", async () => {
    const { service, prisma } = build();

    await service.create("user-1", {
      title: "Aluguel",
      isRecurring: true,
      recurrenceRule: "MONTHLY",
    } as any);

    expect(prisma.task.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isRecurring: true, recurrenceRule: "MONTHLY" }),
      }),
    );
  });
});

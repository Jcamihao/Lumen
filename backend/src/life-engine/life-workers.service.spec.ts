import { GoalStatus, Prisma } from '@prisma/client';
import { LifeWorkersService } from './life-workers.service';

const decimal = (value: number) => new Prisma.Decimal(value);

const DUE_GOAL = {
  id: 'goal-1',
  title: 'Viagem',
  userId: 'user-1',
  status: GoalStatus.ACTIVE,
  currentAmount: decimal(500),
  targetAmount: decimal(1000),
  recurringAmount: decimal(100),
  recurringDay: 5,
};

const build = (fresh: unknown) => {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    goal: {
      findUnique: jest.fn().mockResolvedValue(fresh),
      update: jest.fn().mockResolvedValue({}),
    },
    transaction: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    goal: { findMany: jest.fn().mockResolvedValue([DUE_GOAL]) },
    $transaction: jest.fn((work: (client: unknown) => Promise<unknown>) => work(tx)),
  };
  const notifications = { createNotification: jest.fn().mockResolvedValue(undefined) };
  const unused = {} as any;
  const service = new LifeWorkersService(
    unused,
    prisma as any,
    unused,
    unused,
    notifications as any,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
  );
  jest.spyOn(service as any, 'localDayOfMonthFor').mockReturnValue(5);
  const run = () => (service as any).processRecurringGoalContributions('user-1', 'UTC', 'BRL');
  return { run, prisma, tx, notifications };
};

describe('LifeWorkersService: aporte automatico da meta', () => {
  it('trava a meta e so depois le o saldo atual', async () => {
    const { run, tx } = build({ ...DUE_GOAL });
    const order: string[] = [];
    tx.$queryRaw.mockImplementation(async () => order.push('lock'));
    tx.goal.findUnique.mockImplementation(async () => {
      order.push('read');
      return { ...DUE_GOAL };
    });

    await run();

    expect(order).toEqual(['lock', 'read']);
  });

  it('calcula o aporte sobre o saldo travado, nao o da busca (aporte manual concorrente nao se perde)', async () => {
    const { run, tx } = build({ ...DUE_GOAL, currentAmount: decimal(700) });

    await run();

    expect(Number(tx.goal.update.mock.calls[0][0].data.currentAmount)).toBe(800);
    expect(Number(tx.transaction.create.mock.calls[0][0].data.amount)).toBe(100);
  });

  it('marca concluida pelo saldo travado quando o aporte atinge o alvo', async () => {
    const { run, tx } = build({ ...DUE_GOAL, currentAmount: decimal(950) });

    await run();

    expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACHIEVED);
  });

  it('meta pausada depois do lock: nao grava, nao notifica e nao conta', async () => {
    const { run, tx, notifications, prisma } = build({ ...DUE_GOAL, status: GoalStatus.PAUSED });

    const applied = await run();

    expect(applied).toBe(0);
    expect(tx.goal.update).not.toHaveBeenCalled();
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(notifications.createNotification).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('meta que perdeu a recorrencia ou o dia depois do lock: pula sem gravar', async () => {
    const { run, tx } = build({ ...DUE_GOAL, recurringDay: 20 });

    expect(await run()).toBe(0);
    expect(tx.goal.update).not.toHaveBeenCalled();
  });

  it('aplicado com sucesso: conta 1 e notifica o dono', async () => {
    const { run, notifications } = build({ ...DUE_GOAL });

    expect(await run()).toBe(1);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      'user-1',
      expect.anything(),
      'Aporte automático realizado',
      expect.stringContaining('Viagem'),
    );
  });
});

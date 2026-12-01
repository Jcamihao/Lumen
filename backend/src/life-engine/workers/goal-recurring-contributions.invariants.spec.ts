import { GoalStatus, NotificationType, Prisma, TransactionType } from '@prisma/client';
import { GoalRecurringContributions } from './goal-recurring-contributions';
import { localDayOfMonthFor } from './local-time';

jest.mock('./local-time', () => ({ localDayOfMonthFor: jest.fn() }));

const dec = (value: number) => new Prisma.Decimal(value);
const GOAL = {
  id: 'goal-1', title: 'Viagem', userId: 'user-1', status: GoalStatus.ACTIVE,
  currentAmount: dec(500), targetAmount: dec(1000), recurringAmount: dec(100), recurringDay: 5,
};

const build = (fresh: (id: string) => unknown, due: unknown[] = [GOAL]) => {
  const events: string[] = [];
  const tx = {
    $queryRaw: jest.fn(async (_s: unknown, id: string) => void events.push('lock:' + id)),
    goal: { findUnique: jest.fn(async ({ where }: any) => fresh(where.id)), update: jest.fn().mockResolvedValue({}) },
    transaction: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    goal: { findMany: jest.fn().mockResolvedValue(due) },
    $transaction: jest.fn(async (work: any) => { const out = await work(tx); events.push('commit'); return out; }),
  };
  const notifications = { createNotification: jest.fn(async () => void events.push('notify')) };
  const service = new GoalRecurringContributions(prisma as any, notifications as any);
  const log = jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);
  return { run: () => service.contributeDue('user-1', 'UTC', 'BRL'), prisma, tx, notifications, events, log };
};
const updateData = (tx: any) => tx.goal.update.mock.calls[0][0].data;

describe('GoalRecurringContributions: invariantes de dinheiro', () => {
  beforeEach(() => (localDayOfMonthFor as jest.Mock).mockReturnValue(5));

  it('dia local 0 retorna 0 sem buscar metas', async () => {
    (localDayOfMonthFor as jest.Mock).mockReturnValue(0);
    const { run, prisma } = build(() => GOAL);
    expect(await run()).toBe(0);
    expect(prisma.goal.findMany).not.toHaveBeenCalled();
  });

  it('busca so metas ACTIVE do dono, com recorrencia no dia', async () => {
    const { run, prisma } = build(() => GOAL);
    await run();
    expect(prisma.goal.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', status: GoalStatus.ACTIVE, recurringAmount: { not: null }, recurringDay: 5 },
    });
  });

  it('trava a meta certa e grava transferencia do dono ligada a meta', async () => {
    const { run, tx, events } = build(() => GOAL);
    await run();
    expect(events[0]).toBe('lock:goal-1');
    expect(tx.goal.findUnique).toHaveBeenCalledWith({ where: { id: 'goal-1' } });
    expect(tx.goal.update.mock.calls[0][0].where).toEqual({ id: 'goal-1' });
    const data = tx.transaction.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: 'user-1', type: TransactionType.TRANSFER, linkedGoalId: 'goal-1',
      description: 'Aporte automático para a meta Viagem',
    });
    expect(Number(data.amount)).toBe(100);
    expect(Number(updateData(tx).currentAmount)).toBe(600);
    expect(updateData(tx).status).toBe(GoalStatus.ACTIVE);
  });

  it.each([
    ['saldo + aporte igual ao alvo conclui', 900, 1000, GoalStatus.ACHIEVED],
    ['um centavo abaixo do alvo segue ativa', 899.99, 1000, GoalStatus.ACTIVE],
    ['sem alvo nunca conclui', 999999, null, GoalStatus.ACTIVE],
  ])('%s', async (_n, current, target, expected) => {
    const { run, tx } = build(() => ({ ...GOAL, currentAmount: dec(current), targetAmount: target === null ? null : dec(target) }));
    await run();
    expect(updateData(tx).status).toBe(expected);
  });

  it.each([
    ['meta sumiu', () => null],
    ['sem valor recorrente', () => ({ ...GOAL, recurringAmount: null })],
    ['outro dia', () => ({ ...GOAL, recurringDay: 6 })],
    ['status ACHIEVED', () => ({ ...GOAL, status: GoalStatus.ACHIEVED })],
  ])('guarda apos lock (%s): nada gravado, notificado ou logado', async (_n, fresh) => {
    const { run, tx, notifications, log } = build(fresh);
    expect(await run()).toBe(0);
    expect(tx.goal.update).not.toHaveBeenCalled();
    expect(tx.transaction.create).not.toHaveBeenCalled();
    expect(notifications.createNotification).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('notifica e loga so apos o commit; retorna aplicadas, nao devidas', async () => {
    const second = { ...GOAL, id: 'goal-2' };
    const { run, events, notifications, log } = build((id) => (id === 'goal-2' ? { ...second, status: GoalStatus.PAUSED } : GOAL), [GOAL, second]);
    expect(await run()).toBe(1);
    expect(events).toEqual(['lock:goal-1', 'commit', 'notify', 'lock:goal-2', 'commit']);
    expect(notifications.createNotification).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('goalId=goal-1 userId=user-1 amount=100');
  });

  it('aporte que conclui a meta notifica como concluida', async () => {
    const { run, notifications } = build(() => ({ ...GOAL, currentAmount: dec(950) }));
    await run();
    expect((notifications.createNotification.mock.calls[0] as unknown[]).slice(0, 3)).toEqual([
      'user-1', NotificationType.SYSTEM, 'Meta concluída',
    ]);
  });
});

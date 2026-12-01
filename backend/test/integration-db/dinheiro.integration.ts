import { PrismaClient } from '@prisma/client';
import { GoalsService } from '../../src/goals/goals.service';
import { AccessScopeService } from '../../src/access-scope/access-scope.service';
import { GoalRecurringContributions } from '../../src/life-engine/workers/goal-recurring-contributions';
import { RecurringMaterializerService } from '../../src/recurring-transactions/recurring-materializer.service';
import { InstallmentMaterializerService } from '../../src/installments/installment-materializer.service';

// Exige DATABASE_URL de um Postgres DESCARTAVEL com as migrations aplicadas (ver test/integration-db/README.md).
const prisma = new PrismaClient();
const noop = { touchUserData: async () => undefined, createNotification: async () => ({}) } as any;
const entitlements = { resolvePlan: async () => 'FREE' } as any;
const accessScope = new AccessScopeService(prisma as any, entitlements);
const goals = new GoalsService(prisma as any, noop, noop, entitlements, accessScope);
const recurring = new GoalRecurringContributions(prisma as any, noop);
const recurringMaterializer = new RecurringMaterializerService(prisma as any);
const installmentMaterializer = new InstallmentMaterializerService(prisma as any);
const todayUtc = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');

async function createUser(tag: string) {
  return prisma.user.create({
    data: { name: 'Teste ' + tag, email: tag + '-' + Date.now() + '-' + Math.random() + '@teste.local', passwordHash: 'x', timezone: 'UTC' },
  });
}

afterAll(() => prisma.$disconnect());

describe('aporte de meta: manual e recorrente ao mesmo tempo (Postgres real)', () => {
  it('nenhum aporte se perde e cada um grava uma transferencia', async () => {
    const user = await createUser('meta');
    const day = new Date().getUTCDate();
    const goal = await prisma.goal.create({
      data: { userId: user.id, title: 'Viagem', currentAmount: 0, recurringAmount: 100, recurringDay: day },
    });

    const manual = Array.from({ length: 12 }, () => goals.contribute(user.id, goal.id, { amount: 50 }));
    const results = await Promise.all([...manual, recurring.contributeDue(user.id, 'UTC', 'BRL')]);

    const applied = results[results.length - 1];
    const fresh = await prisma.goal.findUniqueOrThrow({ where: { id: goal.id } });
    const transfers = await prisma.transaction.count({ where: { linkedGoalId: goal.id } });
    expect(applied).toBe(1);
    expect(Number(fresh.currentAmount)).toBe(12 * 50 + 100);
    expect(transfers).toBe(13);
  });

  it('meta pausada durante a corrida: o recorrente nao grava', async () => {
    const user = await createUser('pausada');
    const day = new Date().getUTCDate();
    const goal = await prisma.goal.create({
      data: { userId: user.id, title: 'Pausada', status: 'PAUSED', currentAmount: 10, recurringAmount: 100, recurringDay: day },
    });

    const applied = await recurring.contributeDue(user.id, 'UTC', 'BRL');

    expect(applied).toBe(0);
    expect(Number((await prisma.goal.findUniqueOrThrow({ where: { id: goal.id } })).currentAmount)).toBe(10);
    expect(await prisma.transaction.count({ where: { linkedGoalId: goal.id } })).toBe(0);
  });
});

describe('materializers em paralelo (Postgres real)', () => {
  it('conta fixa vencida gera exatamente 1 lancamento mesmo com 8 chamadas simultaneas', async () => {
    const user = await createUser('conta');
    const due = todayUtc();
    const template = await prisma.recurringTransaction.create({
      data: { userId: user.id, type: 'EXPENSE', description: 'Aluguel', amount: 1000, frequency: 'MONTHLY', anchorDay: due.getUTCDate(), nextDueDate: due },
    });

    const created = await Promise.all(Array.from({ length: 8 }, () => recurringMaterializer.materializeDue(user.id)));

    expect(created.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await prisma.transaction.count({ where: { recurringTransactionId: template.id } })).toBe(1);
    const after = await prisma.recurringTransaction.findUniqueOrThrow({ where: { id: template.id } });
    expect(after.nextDueDate.getTime()).toBeGreaterThan(due.getTime());
  });

  it('parcela vencida gera exatamente 1 lancamento mesmo com 8 chamadas simultaneas', async () => {
    const user = await createUser('parcela');
    const due = todayUtc();
    const plan = await prisma.installmentPurchase.create({
      data: { userId: user.id, description: 'TV', totalAmount: 300, installmentAmount: 100, installmentsTotal: 3, anchorDay: due.getUTCDate(), nextDueDate: due },
    });

    const created = await Promise.all(Array.from({ length: 8 }, () => installmentMaterializer.materializeDue(user.id)));

    expect(created.reduce((a, b) => a + b, 0)).toBe(1);
    const rows = await prisma.transaction.findMany({ where: { installmentPurchaseId: plan.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].installmentNumber).toBe(1);
    expect((await prisma.installmentPurchase.findUniqueOrThrow({ where: { id: plan.id } })).installmentsGenerated).toBe(1);
  });
});

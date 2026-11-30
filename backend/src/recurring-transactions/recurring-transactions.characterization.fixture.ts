import { RecurrenceFrequency, TransactionType } from '@prisma/client';
import { utcDate } from './recurrence.util';
import { RecurringTransactionsService } from './recurring-transactions.service';

// 15/11/2026 12:00 UTC: em UTC e em São Paulo ainda é 15/11.
export const NOW = new Date('2026-11-15T12:00:00.000Z');

export const stored = (overrides: Record<string, unknown> = {}) => ({
  id: 'rec-1',
  userId: 'user-1',
  type: TransactionType.EXPENSE,
  description: 'Aluguel',
  amount: 1200,
  categoryId: null,
  paymentMethod: null,
  cardId: null,
  frequency: RecurrenceFrequency.MONTHLY,
  anchorDay: 5,
  nextDueDate: utcDate(2026, 11, 5),
  endDate: null,
  isActive: true,
  category: null,
  card: null,
  ...overrides,
});

export const build = (existing: any = stored(), category: any = null) => {
  const prisma: any = {
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    $queryRaw: jest.fn().mockResolvedValue([]),
    recurringTransaction: {
      findFirst: jest.fn().mockResolvedValue(existing),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'rec-new', ...data })),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
    financeCategory: { findFirst: jest.fn().mockResolvedValue(category) },
    user: { findUnique: jest.fn().mockResolvedValue({ timezone: 'UTC' }) },
  };
  const materializer = { materializeDue: jest.fn().mockResolvedValue(0) };
  const lifeEngine = { touchUserData: jest.fn().mockResolvedValue(undefined) };
  const entitlements = { assertCanCreate: jest.fn().mockResolvedValue(undefined) };
  const service = new RecurringTransactionsService(prisma, materializer as any, lifeEngine as any, entitlements as any);
  return { service, prisma, materializer, lifeEngine };
};

export const createDto = (overrides: Record<string, unknown> = {}) => ({
  type: TransactionType.EXPENSE,
  description: '  Seguro  ',
  amount: 80.5,
  frequency: RecurrenceFrequency.MONTHLY,
  firstDueDate: '2026-12-31',
  ...overrides,
}) as any;

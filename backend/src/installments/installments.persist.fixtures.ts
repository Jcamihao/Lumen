import { Prisma } from '@prisma/client';
import { utcDate } from '../recurring-transactions/recurrence.util';
import { InstallmentsService } from './installments.service';

export const NOW = new Date('2026-11-15T12:00:00.000Z');
export const DESCRIPTION_RULE = 'Informe uma descrição de 2 a 120 caracteres.';
export const AMOUNT_RULE = 'Informe um valor total positivo com até duas casas decimais.';

const created = {
  id: 'plan-new',
  description: 'iPhone',
  totalAmount: new Prisma.Decimal(1000),
  installmentAmount: new Prisma.Decimal(100),
  installmentsTotal: 10,
  installmentsGenerated: 3,
  nextDueDate: utcDate(2026, 11, 5),
  anchorDay: 5,
  isActive: true,
  card: null,
  category: null,
};

export const build = (category: any = null) => {
  const prisma: any = {
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    installmentPurchase: {
      create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'plan-new', ...data })),
      findFirst: jest.fn().mockResolvedValue(created),
    },
    financeCategory: { findFirst: jest.fn().mockResolvedValue(category) },
    user: { findUnique: jest.fn().mockResolvedValue({ timezone: 'UTC' }) },
  };
  const materializer = { materializeDue: jest.fn().mockResolvedValue(0) };
  const lifeEngine = { touchUserData: jest.fn().mockResolvedValue(undefined) };
  const entitlements = { assertCanCreate: jest.fn().mockResolvedValue(undefined) };
  const service = new InstallmentsService(prisma, materializer as any, lifeEngine as any, entitlements as any);
  return { service, prisma, materializer, lifeEngine };
};

export const dto = (overrides: Record<string, unknown> = {}) =>
  ({
    description: 'iPhone',
    totalAmount: 1000,
    installmentsTotal: 10,
    firstDueDate: '2026-12-05',
    ...overrides,
  }) as any;

import { Prisma } from '@prisma/client';
import { build } from './installments.persist.fixtures';

const row = (overrides: Record<string, unknown>) => ({
  id: 'plan-1',
  description: 'TV',
  totalAmount: new Prisma.Decimal(100),
  installmentAmount: new Prisma.Decimal(33.33),
  installmentsTotal: 3,
  installmentsGenerated: 0,
  isActive: true,
  card: null,
  category: null,
  ...overrides,
});

async function listOne(overrides: Record<string, unknown>) {
  const { service, prisma } = build();
  prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([row(overrides)]);
  const [item] = await service.list('user-1');
  return item;
}

describe('InstallmentsService.list (progresso em dinheiro)', () => {
  it('compra quitada: pago e o total exato, nada a pagar', async () => {
    const item = await listOne({ installmentsGenerated: 3 });

    expect(item).toMatchObject({ paidAmount: 100, remainingAmount: 0, remainingInstallments: 0 });
  });

  it('parcelas restantes nunca ficam negativas', async () => {
    const item = await listOne({ installmentsGenerated: 4 });

    expect(item.remainingInstallments).toBe(0);
  });

  it('pago em andamento e arredondado ao centavo (sem ruido de ponto flutuante)', async () => {
    const item = await listOne({
      totalAmount: new Prisma.Decimal(1),
      installmentAmount: new Prisma.Decimal(0.1),
      installmentsTotal: 10,
      installmentsGenerated: 3,
    });

    expect(item.paidAmount).toBe(0.3);
    expect(item.remainingAmount).toBe(0.7);
  });
});

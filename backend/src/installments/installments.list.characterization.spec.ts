import { build } from './installments.persist.fixtures';
import { Prisma } from '@prisma/client';
import { utcDate } from '../recurring-transactions/recurrence.util';

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'plan-1',
  description: 'iPhone',
  totalAmount: new Prisma.Decimal(1000),
  installmentAmount: new Prisma.Decimal(100),
  installmentsTotal: 10,
  installmentsGenerated: 0,
  nextDueDate: utcDate(2026, 11, 5),
  isActive: true,
  card: null,
  category: null,
  ...overrides,
});

describe('InstallmentsService.list (caracterizacao da consulta)', () => {
  it('consulta do dono com categoria e cartao (so o nome), ordenada por ativa e vencimento', async () => {
    const { service, prisma } = build();
    prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([]);

    await service.list('user-1');

    expect(prisma.installmentPurchase.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      include: { category: true, card: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { nextDueDate: 'asc' }],
    });
  });

  it('cartao vinculado vira cardName e o objeto card nao volta na resposta', async () => {
    const { service, prisma } = build();
    prisma.installmentPurchase.findMany = jest
      .fn()
      .mockResolvedValue([row({ card: { name: 'Nubank' } })]);

    const [item] = await service.list('user-1');

    expect(item.cardName).toBe('Nubank');
    expect(item).not.toHaveProperty('card');
  });

  it('sem cartao, cardName e null', async () => {
    const { service, prisma } = build();
    prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([row()]);

    const [item] = await service.list('user-1');

    expect(item.cardName).toBeNull();
  });

  it('nada gerado agora: nao atualiza os dados derivados', async () => {
    const { service, prisma, lifeEngine, materializer } = build();
    prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([]);

    await service.list('user-1');

    expect(materializer.materializeDue).toHaveBeenCalledWith('user-1');
    expect(lifeEngine.touchUserData).not.toHaveBeenCalled();
  });

  it('materializa antes de consultar a lista', async () => {
    const { service, prisma, materializer } = build();
    prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([]);

    await service.list('user-1');

    expect(materializer.materializeDue.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.installmentPurchase.findMany.mock.invocationCallOrder[0],
    );
  });

  it('parcelas geradas agora: atualiza os dados derivados do dono', async () => {
    const { service, prisma, lifeEngine, materializer } = build();
    prisma.installmentPurchase.findMany = jest.fn().mockResolvedValue([]);
    materializer.materializeDue.mockResolvedValue(2);

    await service.list('user-1');

    expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
  });

  it('falha ao materializar na listagem derruba a listagem (sem engolir erro)', async () => {
    const { service, materializer } = build();
    materializer.materializeDue.mockRejectedValue(new Error('boom'));

    await expect(service.list('user-1')).rejects.toThrow('boom');
  });
});

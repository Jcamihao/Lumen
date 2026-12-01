import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { utcDate } from '../recurring-transactions/recurrence.util';
import { AMOUNT_RULE, NOW, build, dto } from './installments.persist.fixtures';

describe('InstallmentsService.create: mutantes sobreviventes (valor, fuso, dono)', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it('0,07 em 3 vezes: parcela 0,02 (7 centavos, nao 8 por ruido de ponto flutuante)', async () => {
    const { service, prisma } = build();

    await service.create('user-1', dto({ totalAmount: 0.07, installmentsTotal: 3 }));

    const data = prisma.installmentPurchase.create.mock.calls[0][0].data;
    expect(Number(data.installmentAmount)).toBe(0.02);
    expect(data.totalAmount).toEqual(new Prisma.Decimal(0.07));
  });

  it('total 0,01 passa na regra do valor e cai na regra da parcela abaixo de R$ 0,01', async () => {
    const { service } = build();

    const promise = service.create('user-1', dto({ totalAmount: 0.01, installmentsTotal: 2 }));

    await expect(promise).rejects.toThrow(/abaixo de R\$ 0,01/);
    await expect(promise).rejects.not.toThrow(new BadRequestException(AMOUNT_RULE));
  });

  it('grava userId do dono na compra', async () => {
    const { service, prisma } = build();

    await service.create('user-9', dto());

    expect(prisma.installmentPurchase.create.mock.calls[0][0].data.userId).toBe('user-9');
  });

  it('sem vencimento informado, "hoje" vem do fuso do usuario (Toquio ja e dia 16)', async () => {
    jest.setSystemTime(new Date('2026-11-15T20:00:00.000Z'));
    const { service, prisma } = build();
    prisma.user.findUnique.mockResolvedValue({ timezone: 'Asia/Tokyo' });

    await service.create('user-1', dto({ firstDueDate: undefined }));

    const data = prisma.installmentPurchase.create.mock.calls[0][0].data;
    expect(data.nextDueDate).toEqual(utcDate(2026, 10, 16));
    expect(data.anchorDay).toBe(16);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: 'user-1' }, select: { timezone: true } });
  });

  it('categoria de outro usuario: busca filtra pelo dono e responde 404', async () => {
    const { service, prisma } = build(null);

    await expect(service.create('user-1', dto({ categoryId: 'cat-x' }))).rejects.toThrow('Categoria financeira invalida.');
    expect(prisma.financeCategory.findFirst).toHaveBeenCalledWith({ where: { id: 'cat-x', userId: 'user-1' } });
  });
});

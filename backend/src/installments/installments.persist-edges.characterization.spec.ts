import { BadRequestException } from '@nestjs/common';
import { AMOUNT_RULE, NOW, build, dto } from './installments.persist.fixtures';

describe('InstallmentsService.create: valor e janela do vencimento (caracterizacao)', () => {
  it.each([0, 0.001, 10.001, Number.NaN])('valor %p recusado com 400 e nada gravado', async (totalAmount) => {
    const { service, prisma } = build();

    await expect(service.create('user-1', dto({ totalAmount }))).rejects.toThrow(new BadRequestException(AMOUNT_RULE));
    expect(prisma.installmentPurchase.create).not.toHaveBeenCalled();
  });

  it('centavos com ponto flutuante: 1,15 em 2 vezes fecha em 115 centavos (parcela 0,58)', async () => {
    const { service, prisma } = build();

    await service.create('user-1', dto({ totalAmount: 1.15, installmentsTotal: 2 }));

    const data = prisma.installmentPurchase.create.mock.calls[0][0].data;
    expect(Number(data.installmentAmount)).toBe(0.58);
  });

  describe('janela do primeiro vencimento (mes passado ate 2 anos)', () => {
    beforeEach(() => jest.useFakeTimers({ now: NOW }));
    afterEach(() => jest.useRealTimers());

    it.each([
      ['2026-10-01', true],
      ['2026-09-30', false],
      ['2028-11-15', true],
      ['2028-11-16', false],
    ])('vencimento %s aceito=%p', async (firstDueDate, accepted) => {
      const { service, prisma } = build();
      const attempt = service.create('user-1', dto({ firstDueDate }));

      if (accepted) {
        await attempt;
        expect(prisma.installmentPurchase.create).toHaveBeenCalledTimes(1);
      } else {
        await expect(attempt).rejects.toThrow(BadRequestException);
        expect(prisma.installmentPurchase.create).not.toHaveBeenCalled();
      }
    });
  });
});

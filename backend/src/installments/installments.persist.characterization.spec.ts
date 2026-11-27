import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { utcDate } from '../recurring-transactions/recurrence.util';
import { DESCRIPTION_RULE, build, dto } from './installments.persist.fixtures';

describe('InstallmentsService.create (caracterizacao da gravacao da tela)', () => {
  it('grava os campos exatos: categoria, forma de pagamento, dia e parcela', async () => {
    const { service, prisma } = build({ id: 'cat-1', type: 'EXPENSE' });

    await service.create('user-1', dto({ categoryId: 'cat-1', paymentMethod: 'PIX' }));

    expect(prisma.installmentPurchase.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        description: 'iPhone',
        totalAmount: new Prisma.Decimal(1000),
        installmentAmount: new Prisma.Decimal(100),
        installmentsTotal: 10,
        categoryId: 'cat-1',
        paymentMethod: 'PIX',
        cardId: undefined,
        anchorDay: 5,
        nextDueDate: utcDate(2026, 11, 5),
      },
    });
  });

  it('resposta sai da leitura pos-gravacao, com progresso calculado', async () => {
    const { service, prisma } = build();

    const result = await service.create('user-1', dto());

    expect(prisma.installmentPurchase.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'plan-new', userId: 'user-1' } }),
    );
    expect(result).toMatchObject({
      paidAmount: 300,
      remainingAmount: 700,
      remainingInstallments: 7,
      cardName: null,
    });
  });

  it('ordem: transacao, depois materializacao, depois atualizacao dos dados', async () => {
    const { service, prisma, materializer, lifeEngine } = build();

    await service.create('user-1', dto());

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
      materializer.materializeDue.mock.invocationCallOrder[0],
    );
    expect(materializer.materializeDue.mock.invocationCallOrder[0]).toBeLessThan(
      lifeEngine.touchUserData.mock.invocationCallOrder[0],
    );
  });

  it('falha generica na gravacao propaga o erro e nao roda os efeitos', async () => {
    const { service, prisma, materializer, lifeEngine } = build();
    prisma.installmentPurchase.create.mockRejectedValueOnce(new Error('disk full'));

    await expect(service.create('user-1', dto())).rejects.toThrow('disk full');

    expect(materializer.materializeDue).not.toHaveBeenCalled();
    expect(lifeEngine.touchUserData).not.toHaveBeenCalled();
  });

  it('descricao: 2 a 120 caracteres depois do trim; fora disso 400 com a mensagem da tela', async () => {
    const { service, prisma } = build();

    await service.create('user-1', dto({ description: `  ${'x'.repeat(120)}  ` }));
    expect(prisma.installmentPurchase.create).toHaveBeenCalledTimes(1);

    for (const description of ['a', '  a  ', 'x'.repeat(121), 42]) {
      await expect(service.create('user-1', dto({ description }))).rejects.toThrow(
        new BadRequestException(DESCRIPTION_RULE),
      );
    }
    expect(prisma.installmentPurchase.create).toHaveBeenCalledTimes(1);
  });
});

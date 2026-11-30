import { NotFoundException } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { utcDate } from './recurrence.util';
import { RecurringTransactionsService } from './recurring-transactions.service';
import { NOW, build, createDto, stored } from './recurring-transactions.characterization.fixtures';

describe('RecurringTransactionsService (caracterização: create e update)', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  describe('create', () => {
    it('dia 31 vira anchorDay 31; descrição trimada; data final ausente grava null', async () => {
      const { service, prisma } = build();

      await service.create('user-1', createDto());

      const data = prisma.recurringTransaction.create.mock.calls[0][0].data;
      expect(data).toEqual(expect.objectContaining({
        userId: 'user-1',
        description: 'Seguro',
        anchorDay: 31,
        nextDueDate: utcDate(2026, 11, 31),
        endDate: null,
        categoryId: null,
        paymentMethod: null,
        cardId: undefined,
      }));
      expect(Number(data.amount)).toBe(80.5);
    });

    it('data final vira meia-noite UTC do dia informado', async () => {
      const { service, prisma } = build();

      await service.create('user-1', createDto({ endDate: '2027-03-10T23:00:00' }));

      expect(prisma.recurringTransaction.create.mock.calls[0][0].data.endDate).toEqual(utcDate(2027, 2, 10));
    });

    it('devolve amount numérico, cardName null e sem o objeto card', async () => {
      const { service } = build();

      const result: any = await service.create('user-1', createDto());

      expect(result.amount).toBe(1200);
      expect(result.cardName).toBeNull();
      expect(result).not.toHaveProperty('card');
    });

    it('categoria de outro usuário = 404 com mensagem exata e nada gravado', async () => {
      const { service, prisma } = build(stored(), null);

      const attempt = service.create('user-1', createDto({ categoryId: 'cat-alheia' }));

      await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
      await expect(attempt).rejects.toThrow('Categoria financeira invalida.');
      expect(prisma.recurringTransaction.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('trima a descrição e só manda para o banco os campos enviados', async () => {
      const { service, prisma } = build();

      await service.update('user-1', 'rec-1', { description: '  Luz  ' } as any);

      expect(prisma.recurringTransaction.update.mock.calls[0][0]).toEqual({
        where: { id: 'rec-1' },
        data: { description: 'Luz' },
      });
    });
  });
});

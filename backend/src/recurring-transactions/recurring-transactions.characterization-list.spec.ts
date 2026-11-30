import { BadRequestException, NotFoundException } from '@nestjs/common';
import { NOW, build, stored } from './recurring-transactions.characterization.fixture';
import { RecurrenceFrequency, TransactionType } from '@prisma/client';
import { utcDate } from './recurrence.util';
import { RecurringTransactionsService, toRecurringResponse } from './recurring-transactions.service';

describe('RecurringTransactionsService (caracterização: update tail, list, remove, resposta)', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  describe('update (retomada)', () => {
    it('retomar depois de vencimento clampado (30/09 de conta dia 31) volta ao dia 31 da ancora', async () => {
      jest.setSystemTime(new Date('2026-12-15T12:00:00.000Z'));
      const paused = stored({ anchorDay: 31, nextDueDate: utcDate(2026, 8, 30), isActive: false });
      const { service, prisma } = build(paused);

      await service.update('user-1', 'rec-1', { isActive: true } as any);

      expect(prisma.recurringTransaction.update.mock.calls[0][0].data.nextDueDate).toEqual(utcDate(2026, 11, 31));
    });

    it('retomar conta pausada de dia 31 clampa no último dia do mês (30/11)', async () => {
      const paused = stored({ anchorDay: 31, nextDueDate: utcDate(2026, 7, 31), isActive: false });
      const { service, prisma, materializer } = build(paused);

      await service.update('user-1', 'rec-1', { isActive: true } as any);

      expect(prisma.recurringTransaction.update.mock.calls[0][0].data).toEqual(expect.objectContaining({
        isActive: true,
        nextDueDate: utcDate(2026, 10, 30),
      }));
      expect(materializer.materializeDue).toHaveBeenCalledTimes(1);
    });

    it('ordem: grava, depois atualiza os dados derivados, depois materializa na retomada', async () => {
      const paused = stored({ isActive: false, nextDueDate: utcDate(2026, 7, 5) });
      const { service, prisma, materializer, lifeEngine } = build(paused);

      await service.update('user-1', 'rec-1', { isActive: true } as any);

      const update = prisma.recurringTransaction.update.mock.invocationCallOrder[0];
      const touch = lifeEngine.touchUserData.mock.invocationCallOrder[0];
      const materialize = materializer.materializeDue.mock.invocationCallOrder[0];
      expect(update).toBeLessThan(touch);
      expect(touch).toBeLessThan(materialize);
    });

    it('editar sem retomar não materializa, mas sempre atualiza os dados derivados', async () => {
      const { service, materializer, lifeEngine } = build();

      await service.update('user-1', 'rec-1', { amount: 10 } as any);

      expect(materializer.materializeDue).not.toHaveBeenCalled();
      expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
    });

    it('data final null limpa; data string vira meia-noite UTC', async () => {
      const cleared = build(stored({ endDate: utcDate(2027, 0, 1) }));
      await cleared.service.update('user-1', 'rec-1', { endDate: null } as any);
      expect(cleared.prisma.recurringTransaction.update.mock.calls[0][0].data.endDate).toBeNull();

      const set = build();
      await set.service.update('user-1', 'rec-1', { endDate: '2027-06-30' } as any);
      expect(set.prisma.recurringTransaction.update.mock.calls[0][0].data.endDate).toEqual(utcDate(2027, 5, 30));
    });

    it('categoria de outro usuário na edição = 404 e nada gravado', async () => {
      const { service, prisma } = build(stored(), null);

      const attempt = service.update('user-1', 'rec-1', { categoryId: 'cat-alheia' } as any);

      await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
      await expect(attempt).rejects.toThrow('Categoria financeira invalida.');
      expect(prisma.recurringTransaction.update).not.toHaveBeenCalled();
    });

    it('categoria de outro tipo na edição = 400 com mensagem exata', async () => {
      const { service, prisma } = build(stored(), { type: TransactionType.INCOME });

      await expect(service.update('user-1', 'rec-1', { categoryId: 'cat-receita' } as any))
        .rejects.toThrow(new BadRequestException('A categoria nao corresponde ao tipo da conta.'));
      expect(prisma.recurringTransaction.update).not.toHaveBeenCalled();
    });
  });
});

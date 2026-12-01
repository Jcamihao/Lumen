import { InstallmentsService } from './installments.service';
import { lockForCardLink, resolveCardForCreate } from '../credit-cards/card-link';
import { dto } from './installments.persist.fixtures';

jest.mock('../credit-cards/card-link', () => ({
  lockForCardLink: jest.fn().mockResolvedValue(undefined),
  resolveCardForCreate: jest.fn().mockResolvedValue('card-1'),
}));

describe('InstallmentsService.create: escrita so pelo tx da transacao', () => {
  it('lock, cartao e cadastro usam o tx; o prisma fora da transacao nao grava', async () => {
    const tx: any = { installmentPurchase: { create: jest.fn().mockResolvedValue({ id: 'p1' }) } };
    const prisma: any = {
      $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
      installmentPurchase: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(null) },
      user: { findUnique: jest.fn().mockResolvedValue({ timezone: 'UTC' }) },
    };
    const none = { materializeDue: jest.fn().mockResolvedValue(0), touchUserData: jest.fn(), assertCanCreate: jest.fn() };
    const service = new InstallmentsService(prisma, none as any, none as any, none as any);

    await service.create('user-1', dto({ cardId: 'card-1', paymentMethod: 'CREDIT', firstDueDate: undefined })).catch(() => undefined);

    expect(lockForCardLink).toHaveBeenCalledWith(tx, 'user-1', 'card-1');
    expect(resolveCardForCreate).toHaveBeenCalledWith(tx, 'user-1', 'card-1', 'CREDIT');
    expect(tx.installmentPurchase.create).toHaveBeenCalledTimes(1);
    expect(tx.installmentPurchase.create.mock.calls[0][0].data.cardId).toBe('card-1');
    expect(prisma.installmentPurchase.create).not.toHaveBeenCalled();
  });
});

import { Logger } from '@nestjs/common';
import { build, dto } from './installments.persist.fixtures';

describe('InstallmentsService (recibo em centavos e nomes de log)', () => {
  const rules = { notBefore: 'today' as const };
  afterEach(() => jest.restoreAllMocks());

  it('recibo arredonda centavos sem perder um por ponto flutuante', async () => {
    const { service } = build();

    const receipt = await service.createForConversation(
      'user-1',
      dto({ totalAmount: 1.15, installmentsTotal: 2 }),
      rules as any,
    );

    expect(receipt).toMatchObject({ totalCents: 115, installmentCents: 58, lastInstallmentCents: 57 });
  });

  it('falhas pos-commit do bot logam as operacoes materialize e refresh', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service, materializer, lifeEngine } = build();
    materializer.materializeDue.mockRejectedValue(new Error('x'));
    lifeEngine.touchUserData.mockRejectedValue(new Error('y'));

    await service.createForConversation('user-1', dto(), rules as any);

    expect(warn).toHaveBeenCalledWith({ operation: 'installment.conversation.materialize', errorName: 'Error' });
    expect(warn).toHaveBeenCalledWith({ operation: 'installment.conversation.refresh', errorName: 'Error' });
  });
});

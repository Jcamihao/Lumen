import { build, dto } from './installments.persist.fixtures';

describe('InstallmentsService.createForConversation (caracterizacao das etapas pos-commit)', () => {
  const botDto = () => dto({ firstDueDate: '2026-12-05' });
  const rules = { notBefore: 'today' as const };

  it('materializa antes de atualizar os dados derivados, ambos depois do commit', async () => {
    const { service, prisma, materializer, lifeEngine } = build();

    await service.createForConversation('user-1', botDto(), rules as any);

    const commit = prisma.$transaction.mock.invocationCallOrder[0];
    expect(commit).toBeLessThan(materializer.materializeDue.mock.invocationCallOrder[0]);
    expect(materializer.materializeDue.mock.invocationCallOrder[0]).toBeLessThan(
      lifeEngine.touchUserData.mock.invocationCallOrder[0],
    );
  });

  it('sucesso nas etapas pos-commit: as duas flags voltam false', async () => {
    const { service } = build();

    const receipt = await service.createForConversation('user-1', botDto(), rules as any);

    expect(receipt).toMatchObject({ materializationPending: false, refreshPending: false });
  });

  it('falha na materializacao nao impede a atualizacao dos dados derivados', async () => {
    const { service, materializer, lifeEngine } = build();
    materializer.materializeDue.mockRejectedValue(new Error('x'));

    const receipt = await service.createForConversation('user-1', botDto(), rules as any);

    expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
    expect(receipt).toMatchObject({ materializationPending: true, refreshPending: false });
  });

  it('falha na atualizacao nao impede a materializacao (ja feita antes)', async () => {
    const { service, materializer, lifeEngine } = build();
    lifeEngine.touchUserData.mockRejectedValue(new Error('x'));

    const receipt = await service.createForConversation('user-1', botDto(), rules as any);

    expect(materializer.materializeDue).toHaveBeenCalledWith('user-1');
    expect(receipt).toMatchObject({ materializationPending: false, refreshPending: true });
  });

  it('o recibo usa o dia do primeiro vencimento em AAAA-MM-DD', async () => {
    const { service } = build();

    const receipt = await service.createForConversation('user-1', botDto(), rules as any);

    expect(receipt.firstDueDate).toBe('2026-12-05');
  });
});

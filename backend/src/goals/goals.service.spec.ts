import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GoalStatus, NotificationType, TransactionType } from '@prisma/client';
import { GoalsService } from './goals.service';
import { UpdateGoalSharingDto } from './dto/update-goal-sharing.dto';

const decimal = (value: number) => ({ toString: () => String(value), valueOf: () => value });

const GROUP = { groupOwnerId: 'user-1', memberIds: ['user-1', 'user-2', 'user-3'] };
const NO_FAMILY = { groupOwnerId: null, memberIds: [] };
const NAMES: Record<string, string> = { 'user-1': 'Ana', 'user-2': 'Bruno', 'user-3': 'Carla', 'user-9': 'Zoe' };
const RECIPIENT_SHARE = { id: 'share-1', goalId: 'goal-1', memberUserId: 'user-2' };

interface BuildOptions {
  family?: { groupOwnerId: string | null; memberIds: string[] };
  share?: unknown;
}

const dto = (memberUserIds: string[]) =>
  Object.assign(new UpdateGoalSharingDto(), { memberUserIds });

const touchedIds = (lifeEngine: { touchUserData: jest.Mock }) =>
  [...new Set(lifeEngine.touchUserData.mock.calls.map((call) => call[0]))].sort();

describe('GoalsService', () => {
  const stored = (overrides: Record<string, unknown> = {}) => ({
    id: 'goal-1',
    userId: 'user-1',
    title: 'Viagem',
    targetAmount: decimal(3000),
    currentAmount: decimal(800),
    status: GoalStatus.ACTIVE,
    recurringAmount: null,
    recurringDay: null,
    ...overrides,
  });

  const makeDb = (existing: unknown, options: BuildOptions) => ({
      goal: {
        findUnique: jest.fn().mockResolvedValue(existing),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({ id: 'goal-new', ...data }),
        ),
        update: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({ ...(existing as object), ...data }),
        ),
        delete: jest.fn().mockResolvedValue({}),
      },
      goalShare: {
        findUnique: jest.fn().mockResolvedValue(options.share ?? null),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      transaction: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      task: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      $queryRaw: jest.fn().mockResolvedValue([]),
  });

  const build = (existing: unknown = stored(), options: BuildOptions = {}) => {
    const prisma = { ...makeDb(existing, options), $transaction: jest.fn() };
    // tx distinto do prisma: prova que as leituras e escritas dentro da transacao passam por tx.
    const tx = makeDb(existing, options);
    prisma.$transaction.mockImplementation((work: (client: unknown) => Promise<unknown>) => work(tx));
    const lifeEngine = { touchUserData: jest.fn().mockResolvedValue(undefined) };
    const notifications = { createNotification: jest.fn().mockResolvedValue(undefined) };
    const entitlements = { assertCanCreate: jest.fn().mockResolvedValue(undefined) };
    const accessScope = {
      resolveFamily: jest.fn().mockResolvedValue(options.family ?? GROUP),
      firstNamesById: jest.fn(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id] ?? null]))),
    };
    const service = new GoalsService(
      prisma as any,
      lifeEngine as any,
      notifications as any,
      entitlements as any,
      accessScope as any,
    );

    return { service, prisma, tx, lifeEngine, entitlements, notifications, accessScope };
  };

  const failureOf = async (work: Promise<unknown>): Promise<any> => {
    try {
      await work;
    } catch (error) {
      return error;
    }
    throw new Error('esperava erro e nada foi lancado');
  };
  describe('create', () => {
    it('falha no cache após criar não transforma sucesso em erro para o chamador', async () => {
      const { service, prisma, lifeEngine } = build();
      lifeEngine.touchUserData.mockRejectedValue(new Error('cache failure'));
      await expect(service.create('user-1', { title: 'Viagem' })).resolves.toMatchObject({
        id: 'goal-new',
      });
      expect(prisma.goal.create).toHaveBeenCalledTimes(1);
    });
    it('sem targetAmount, cria a meta como "cofrinho" sem valor-alvo (nao vira 0)', async () => {
      const { service, prisma } = build();

      await service.create('user-1', { title: 'Reserva de emergência' } as any);

      expect(prisma.goal.create.mock.calls[0][0].data.targetAmount).toBeUndefined();
    });

    it('targetAmount null explicito (nao so ausente) tambem cria sem valor-alvo, sem quebrar', async () => {
      const { service, prisma } = build();

      await service.create('user-1', { title: 'Reserva', targetAmount: null } as any);

      expect(prisma.goal.create.mock.calls[0][0].data.targetAmount).toBeUndefined();
    });

    it('com targetAmount, grava o Decimal normalmente', async () => {
      const { service, prisma } = build();

      await service.create('user-1', { title: 'Viagem', targetAmount: 5000 } as any);

      expect(Number(prisma.goal.create.mock.calls[0][0].data.targetAmount)).toBe(5000);
    });

    it('meta sem alvo criada volta com targetAmount null na resposta (nao 0)', async () => {
      const { service } = build();

      const result = await service.create('user-1', { title: 'Reserva' } as any);

      expect(result.targetAmount).toBeNull();
    });
  });

  describe('limite do plano ao criar', () => {
    it('meta ativa: checa o limite ANTES de gravar', async () => {
      const { service, prisma, entitlements } = build();
      const order: string[] = [];
      entitlements.assertCanCreate.mockImplementation(async () => {
        order.push('assert');
      });
      prisma.goal.create.mockImplementation(async ({ data }: any) => {
        order.push('create');
        return { id: 'goal-new', ...data };
      });

      await service.create('user-1', { title: 'Viagem' } as any);

      expect(entitlements.assertCanCreate).toHaveBeenCalledWith('user-1', 'goals');
      expect(order).toEqual(['assert', 'create']);
    });

    it('status ACTIVE explicito tambem checa', async () => {
      const { service, entitlements } = build();

      await service.create('user-1', { title: 'Viagem', status: GoalStatus.ACTIVE } as any);

      expect(entitlements.assertCanCreate).toHaveBeenCalledWith('user-1', 'goals');
    });

    it('limite estourado: rejeita e nao grava', async () => {
      const { service, prisma, entitlements } = build();
      entitlements.assertCanCreate.mockRejectedValue(new Error('PLAN_LIMIT'));

      await expect(service.create('user-1', { title: 'Viagem' } as any)).rejects.toThrow('PLAN_LIMIT');
      expect(prisma.goal.create).not.toHaveBeenCalled();
    });

    it.each([GoalStatus.PAUSED, GoalStatus.PLANNED, GoalStatus.ACHIEVED])(
      'criar com status %s nao consome vaga: nao checa o limite',
      async (status) => {
        const { service, prisma, entitlements } = build();

        await service.create('user-1', { title: 'Viagem', status } as any);

        expect(entitlements.assertCanCreate).not.toHaveBeenCalled();
        expect(prisma.goal.create).toHaveBeenCalled();
      },
    );
  });

  describe('limite do plano ao reativar', () => {
    it.each([GoalStatus.PAUSED, GoalStatus.PLANNED, GoalStatus.ACHIEVED])(
      '%s -> ACTIVE checa o limite antes de gravar',
      async (from) => {
        const { service, prisma, entitlements, tx } = build(stored({ status: from }));
        const order: string[] = [];
        entitlements.assertCanCreate.mockImplementation(async () => {
          order.push('assert');
        });
        tx.goal.update.mockImplementation(async ({ data }: any) => {
          order.push('update');
          return stored(data);
        });

        await service.update('user-1', 'goal-1', { status: GoalStatus.ACTIVE } as any);

        expect(entitlements.assertCanCreate).toHaveBeenCalledWith('user-1', 'goals');
        expect(order).toEqual(['assert', 'update']);
      },
    );

    it('limite estourado ao reativar: rejeita e nao grava', async () => {
      const { service, prisma, entitlements, tx } = build(stored({ status: GoalStatus.PAUSED }));
      entitlements.assertCanCreate.mockRejectedValue(new Error('PLAN_LIMIT'));

      await expect(
        service.update('user-1', 'goal-1', { status: GoalStatus.ACTIVE } as any),
      ).rejects.toThrow('PLAN_LIMIT');
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('editar meta que ja esta ativa nao checa o limite', async () => {
      const { service, entitlements } = build(stored({ status: GoalStatus.ACTIVE }));

      await service.update('user-1', 'goal-1', { title: 'Viagem 2' } as any);
      await service.update('user-1', 'goal-1', { status: GoalStatus.ACTIVE } as any);

      expect(entitlements.assertCanCreate).not.toHaveBeenCalled();
    });

    it('pausar ou concluir nao checa o limite', async () => {
      const { service, entitlements } = build(stored({ status: GoalStatus.ACTIVE }));

      await service.update('user-1', 'goal-1', { status: GoalStatus.PAUSED } as any);

      expect(entitlements.assertCanCreate).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('null limpa o valor-alvo (meta vira cofrinho sem proposito)', async () => {
      const { service, tx } = build();

      await service.update('user-1', 'goal-1', { targetAmount: null } as any);

      expect(tx.goal.update.mock.calls[0][0].data.targetAmount).toBeNull();
    });

    it('nao informado, nao mexe no valor-alvo existente', async () => {
      const { service, tx } = build();

      await service.update('user-1', 'goal-1', { title: 'Viagem 2' } as any);

      expect(tx.goal.update.mock.calls[0][0].data.targetAmount).toBeUndefined();
    });
  });

  describe('acesso (dono, destinatario, estranho)', () => {
    it('dono aporta na propria meta sem consultar compartilhamento', async () => {
      const { service, prisma, tx } = build();

      await service.contribute('user-1', 'goal-1', { amount: 100 });

      expect(tx.goalShare.findUnique).not.toHaveBeenCalled();
      expect(tx.transaction.create.mock.calls[0][0].data.userId).toBe('user-1');
    });

    it('destinatario com linha de compartilhamento e plano FAMILY no mesmo grupo aporta', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      await service.contribute('user-2', 'goal-1', { amount: 100 });

      expect(tx.goalShare.findUnique).toHaveBeenCalledWith({
        where: { goalId_memberUserId: { goalId: 'goal-1', memberUserId: 'user-2' } },
      });
      expect(tx.transaction.create.mock.calls[0][0].data).toMatchObject({
        userId: 'user-2',
        linkedGoalId: 'goal-1',
        type: TransactionType.TRANSFER,
      });
    });

    it('estranho sem linha de compartilhamento recebe 404 em todas as leituras e escritas', async () => {
      const { service, prisma, tx } = build();
      const calls = [
        service.contribute('user-9', 'goal-1', { amount: 100 }),
        service.update('user-9', 'goal-1', { title: 'x' } as any),
        service.withdraw('user-9', 'goal-1', { amount: 1 } as any),
        service.remove('user-9', 'goal-1'),
        service.listContributions('user-9', 'goal-1'),
        service.setSharing('user-9', 'goal-1', { memberUserIds: [] } as any),
      ];
      for (const call of calls) {
        expect(await failureOf(call)).toBeInstanceOf(NotFoundException);
      }
      expect(tx.goal.update).not.toHaveBeenCalled();
      expect(tx.transaction.create).not.toHaveBeenCalled();
      expect(prisma.goal.delete).not.toHaveBeenCalled();
    });

    it('linha de compartilhamento de meta de outro grupo nao da acesso (404)', async () => {
      const { service } = build(stored(), {
        share: RECIPIENT_SHARE,
        family: { groupOwnerId: 'user-2', memberIds: ['user-2', 'user-3'] },
      });

      expect(await failureOf(service.contribute('user-2', 'goal-1', { amount: 1 }))).toBeInstanceOf(
        NotFoundException,
      );
    });

    it('destinatario com plano caido (sem FAMILY) perde o acesso mesmo com a linha (404)', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE, family: NO_FAMILY });

      expect(await failureOf(service.contribute('user-2', 'goal-1', { amount: 1 }))).toBeInstanceOf(
        NotFoundException,
      );
      expect(tx.transaction.create).not.toHaveBeenCalled();
    });

    it('criador com plano caido perde o compartilhamento: destinatario recebe 404', async () => {
      const { service } = build(stored(), {
        share: RECIPIENT_SHARE,
        family: { groupOwnerId: 'user-2', memberIds: ['user-2'] },
      });

      expect(await failureOf(service.contribute('user-2', 'goal-1', { amount: 1 }))).toBeInstanceOf(
        NotFoundException,
      );
    });

    it('dono sem FAMILY continua vendo e aportando na propria meta', async () => {
      const { service, prisma, tx } = build(stored(), { family: NO_FAMILY });

      await service.contribute('user-1', 'goal-1', { amount: 100 });

      expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('contribute', () => {
    it('saldo e transferencia na mesma transacao: trava por id antes de ler e conferir o acesso', async () => {
      const { service, prisma, tx } = build();
      const order: string[] = [];
      const locks: unknown[] = [];
      tx.$queryRaw.mockImplementation(async (...args: unknown[]) => {
        order.push('lock');
        locks.push(args[1]);
      });
      tx.goal.findUnique.mockImplementation(async ({ where }: any) => {
        order.push('read');
        expect(where).toEqual({ id: 'goal-1' });
        return stored();
      });
      await service.contribute('user-1', 'goal-1', { amount: 200 });
      expect(locks).toEqual(['goal-1', 'user-1']);
      expect(order).toEqual(['lock', 'lock', 'read']);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    });

    it('soma o aporte de quem recebeu ao saldo da meta', async () => {
      const { service, prisma, tx } = build(stored({ currentAmount: decimal(800) }), { share: RECIPIENT_SHARE });

      await service.contribute('user-2', 'goal-1', { amount: 200 });

      expect(Number(tx.goal.update.mock.calls[0][0].data.currentAmount)).toBe(1000);
    });

    it('erro na transferencia aborta o bloco financeiro antes dos efeitos auxiliares', async () => {
      const { service, prisma, lifeEngine, notifications, tx } = build();
      tx.transaction.create.mockRejectedValue(new Error('synthetic transfer failure'));
      await expect(service.contribute('user-1', 'goal-1', { amount: 200 })).rejects.toThrow(
        'synthetic transfer failure',
      );
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(lifeEngine.touchUserData).not.toHaveBeenCalled();
      expect(notifications.createNotification).not.toHaveBeenCalled();
    });

    it('cache ou notificacao falhando apos commit nao devolvem erro financeiro', async () => {
      const { service, prisma, lifeEngine, notifications, tx } = build(
        stored({ currentAmount: decimal(2900) }),
      );
      lifeEngine.touchUserData.mockRejectedValue(new Error('cache with sensitive data'));
      notifications.createNotification.mockRejectedValue(
        new Error('notification with sensitive data'),
      );
      const result = await service.contribute('user-1', 'goal-1', {
        amount: 200,
      });
      expect(result.currentAmount).toBe(3100);
      expect(result.status).toBe(GoalStatus.ACHIEVED);
      expect(tx.transaction.create).toHaveBeenCalledTimes(1);
    });

    it('meta com alvo: aporte que atinge o valor marca ACHIEVED', async () => {
      const { service, prisma, tx } = build(stored({ currentAmount: decimal(2900) }));

      await service.contribute('user-1', 'goal-1', { amount: 200 } as any);

      expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACHIEVED);
    });

    it('meta SEM alvo: aporte grande nao marca ACHIEVED sozinho', async () => {
      const { service, prisma, notifications, tx } = build(
        stored({ targetAmount: null, currentAmount: decimal(0) }),
      );

      await service.contribute('user-1', 'goal-1', { amount: 999999 } as any);

      expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACTIVE);
      expect(notifications.createNotification).not.toHaveBeenCalled();
    });

    it('conclusao feita por quem recebeu notifica criador e quem aportou', async () => {
      const { service, notifications } = build(stored({ currentAmount: decimal(2900) }), {
        share: RECIPIENT_SHARE,
      });

      await service.contribute('user-2', 'goal-1', { amount: 200 });

      expect(notifications.createNotification).toHaveBeenCalledTimes(2);
      expect(notifications.createNotification).toHaveBeenCalledWith(
        'user-2',
        NotificationType.SYSTEM,
        'Meta concluída',
        expect.stringContaining('Parabéns'),
      );
      expect(notifications.createNotification).toHaveBeenCalledWith(
        'user-1',
        NotificationType.SYSTEM,
        'Meta concluída',
        expect.stringContaining('foi concluída'),
      );
    });

    it('conclusao feita pelo proprio criador notifica so uma vez', async () => {
      const { service, notifications } = build(stored({ currentAmount: decimal(2900) }));

      await service.contribute('user-1', 'goal-1', { amount: 200 });

      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(notifications.createNotification.mock.calls[0][0]).toBe('user-1');
    });

    it('meta ja concluida nao notifica de novo', async () => {
      const { service, notifications } = build(
        stored({ currentAmount: decimal(3100), status: GoalStatus.ACHIEVED }),
      );

      await service.contribute('user-1', 'goal-1', { amount: 50 });

      expect(notifications.createNotification).not.toHaveBeenCalled();
    });

    it('atualiza o cache dos dois: quem aportou e o criador', async () => {
      const { service, lifeEngine } = build(stored(), { share: RECIPIENT_SHARE });

      await service.contribute('user-2', 'goal-1', { amount: 100 });

      expect(lifeEngine.touchUserData.mock.calls.map((call) => call[0]).sort()).toEqual([
        'user-1',
        'user-2',
      ]);
    });

    it('meta alheia ou inexistente nao grava nada dentro da transacao', async () => {
      const { service, prisma, tx } = build(null);
      await expect(service.contribute('user-1', 'foreign-goal', { amount: 200 })).rejects.toThrow(
        NotFoundException,
      );
      expect(tx.goal.update).not.toHaveBeenCalled();
      expect(tx.transaction.create).not.toHaveBeenCalled();
    });
  });

  describe('update por quem recebeu', () => {
    it('edita titulo, descricao, valor-alvo, data e status', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      await service.update('user-2', 'goal-1', {
        title: 'Viagem 2',
        description: 'Europa',
        targetAmount: null,
        targetDate: '2027-01-01',
        status: GoalStatus.PAUSED,
      } as any);

      expect(tx.goal.update).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['currentAmount', { currentAmount: 10 }],
      ['recurringAmount', { recurringAmount: 50 }],
      ['recurringAmount null', { recurringAmount: null }],
      ['recurringDay', { recurringDay: 5 }],
    ])('altera %s: 403 com mensagem clara e nada gravado', async (_campo, dto) => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      const error = await failureOf(service.update('user-2', 'goal-1', dto as any));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.message).toBe('Quem recebeu a meta nao pode mexer no saldo nem no aporte automatico.');
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('reativar conta a vaga do CRIADOR, nao a de quem recebeu', async () => {
      const { service, entitlements } = build(stored({ status: GoalStatus.PAUSED }), {
        share: RECIPIENT_SHARE,
      });

      await service.update('user-2', 'goal-1', { status: GoalStatus.ACTIVE } as any);

      expect(entitlements.assertCanCreate).toHaveBeenCalledWith('user-1', 'goals');
    });

    it('criador continua podendo mexer em saldo e aporte automatico', async () => {
      const { service, prisma, tx } = build();

      await service.update('user-1', 'goal-1', { currentAmount: 10, recurringDay: 5 } as any);

      expect(tx.goal.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('list', () => {
    it('meta sem alvo lista com targetAmount null (nao 0)', async () => {
      const { service, prisma } = build();
      prisma.goal.findMany.mockResolvedValue([stored({ targetAmount: null })]);

      const [result] = await service.list('user-1');

      expect(result.targetAmount).toBeNull();
    });

    it('meta propria: access OWNER, sem nome de dono e com quem recebeu (nomes)', async () => {
      const { service, prisma } = build();
      prisma.goal.findMany.mockResolvedValue([stored()]);
      prisma.goalShare.findMany.mockResolvedValue([{ goalId: 'goal-1', memberUserId: 'user-2' }]);

      const [item] = await service.list('user-1');

      expect(item).toMatchObject({
        access: 'OWNER',
        ownerFirstName: null,
        sharedWith: [{ userId: 'user-2', firstName: 'Bruno' }],
      });
    });

    it('meta de outra pessoa: access SHARED, primeiro nome do dono e sharedWith vazio', async () => {
      const { service, prisma } = build(stored(), { share: RECIPIENT_SHARE });
      prisma.goal.findMany.mockResolvedValue([stored()]);

      const [item] = await service.list('user-2');

      expect(item).toMatchObject({ access: 'SHARED', ownerFirstName: 'Ana', sharedWith: [] });
    });

    it('busca metas de outros so entre os membros FAMILY do grupo que tem linha para quem le', async () => {
      const { service, prisma } = build(stored(), { share: RECIPIENT_SHARE });

      await service.list('user-2');

      const where = prisma.goal.findMany.mock.calls[0][0].where;
      expect(where.OR[0]).toEqual({ userId: 'user-2' });
      expect(where.OR[1]).toEqual({
        userId: { in: ['user-1', 'user-3'] },
        shares: { some: { memberUserId: 'user-2' } },
      });
    });

    it('quem recebeu linha de plano caido nao ve o compartilhamento (filtra por membros FAMILY ativos)', async () => {
      const { service, prisma } = build();
      prisma.goal.findMany.mockResolvedValue([stored()]);

      await service.list('user-1');

      expect(prisma.goalShare.findMany.mock.calls[0][0].where).toMatchObject({
        memberUserId: { in: GROUP.memberIds },
      });
    });

    it('sem plano FAMILY: nada de outros e nenhum sharedWith', async () => {
      const { service, prisma } = build(stored(), { family: NO_FAMILY });
      prisma.goal.findMany.mockResolvedValue([stored()]);

      const [item] = await service.list('user-1');

      expect(prisma.goal.findMany.mock.calls[0][0].where.OR[1].userId).toEqual({ in: [] });
      expect(item.sharedWith).toEqual([]);
    });
  });

  describe('listContributions (quem colocou quanto)', () => {
    const rows = () => [
      { id: 't1', userId: 'user-1', description: 'Aporte', amount: decimal(500), date: new Date(), type: TransactionType.TRANSFER },
      { id: 't2', userId: 'user-2', description: 'Aporte 2', amount: decimal(300), date: new Date(), type: TransactionType.TRANSFER },
    ];

    it('lista lancamentos de qualquer pessoa ligados a meta, com primeiro nome e mine', async () => {
      const { service, prisma } = build(stored(), { share: RECIPIENT_SHARE });
      prisma.transaction.findMany.mockResolvedValue(rows());

      const result = await service.listContributions('user-2', 'goal-1');

      expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual({ linkedGoalId: 'goal-1' });
      expect(result).toMatchObject([
        { id: 't1', amount: 500, contributorFirstName: 'Ana', mine: false },
        { id: 't2', amount: 300, contributorFirstName: 'Bruno', mine: true },
      ]);
      expect(result[0]).not.toHaveProperty('userId');
    });

    it('dono ve a mesma lista (mine marca os proprios)', async () => {
      const { service, prisma } = build();
      prisma.transaction.findMany.mockResolvedValue(rows());

      const result = await service.listContributions('user-1', 'goal-1');

      expect(result.map((r) => r.mine)).toEqual([true, false]);
    });
  });

  describe('saque e remocao so do criador', () => {
    it('quem recebeu nao saca: 403 e nada gravado', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      const error = await failureOf(service.withdraw('user-2', 'goal-1', { amount: 100 } as any));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.goal.update).not.toHaveBeenCalled();
      expect(tx.transaction.create).not.toHaveBeenCalled();
    });

    it('quem recebeu nao apaga: 403 e meta mantida', async () => {
      const { service, prisma } = build(stored(), { share: RECIPIENT_SHARE });

      expect(await failureOf(service.remove('user-2', 'goal-1'))).toBeInstanceOf(ForbiddenException);
      expect(prisma.goal.delete).not.toHaveBeenCalled();
    });

    it('criador apaga a propria meta', async () => {
      const { service, prisma } = build();

      await service.remove('user-1', 'goal-1');

      expect(prisma.goal.delete).toHaveBeenCalledWith({ where: { id: 'goal-1' } });
    });
  });

  describe('share-candidates', () => {
    it('pessoas do grupo FAMILY com primeiro nome, exceto eu', async () => {
      const { service } = build();

      expect(await service.shareCandidates('user-1')).toEqual([
        { userId: 'user-2', firstName: 'Bruno' },
        { userId: 'user-3', firstName: 'Carla' },
      ]);
    });

    it('sem plano FAMILY: lista vazia', async () => {
      const { service } = build(stored(), { family: NO_FAMILY });

      expect(await service.shareCandidates('user-1')).toEqual([]);
    });
  });

  describe('setSharing (so o criador, plano FAMILY, ids do grupo)', () => {
    it('substitui o conjunto numa transacao, com lock antes das gravacoes, e devolve os nomes', async () => {
      const { service, prisma, tx } = build();

      const result = await service.setSharing('user-1', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: ['user-2', 'user-3'] }));

      expect(tx.goalShare.deleteMany).toHaveBeenCalledWith({
        where: { goalId: 'goal-1', memberUserId: { notIn: ['user-2', 'user-3'] } },
      });
      expect(tx.goalShare.createMany).toHaveBeenCalledWith({
        data: [
          { goalId: 'goal-1', memberUserId: 'user-2' },
          { goalId: 'goal-1', memberUserId: 'user-3' },
        ],
        skipDuplicates: true,
      });
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.goalShare.deleteMany.mock.invocationCallOrder[0],
      );
      expect(result).toEqual({
        sharedWith: [
          { userId: 'user-2', firstName: 'Bruno' },
          { userId: 'user-3', firstName: 'Carla' },
        ],
      });
    });

    it('lista vazia limpa o compartilhamento e nao cria linhas', async () => {
      const { service, prisma, tx } = build();

      const result = await service.setSharing('user-1', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: [] }));

      expect(tx.goalShare.deleteMany).toHaveBeenCalledWith({
        where: { goalId: 'goal-1', memberUserId: { notIn: [] } },
      });
      expect(tx.goalShare.createMany).not.toHaveBeenCalled();
      expect(result).toEqual({ sharedWith: [] });
    });

    it('criador sem plano FAMILY: 403 com code FAMILY_ONLY e mensagem, sem gravar', async () => {
      const { service, prisma, tx } = build(stored(), { family: NO_FAMILY });

      const error = await failureOf(service.setSharing('user-1', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: ['user-2'] })));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse()).toMatchObject({
        code: 'FAMILY_ONLY',
        message: 'Metas compartilhadas são do plano Família. Veja os planos em Plano.',
      });
      expect(tx.goalShare.deleteMany).not.toHaveBeenCalled();
      expect(tx.goalShare.createMany).not.toHaveBeenCalled();
    });

    it('quem recebeu nao muda a lista: 403 de criador, sem gravar', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      const error = await failureOf(service.setSharing('user-2', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: ['user-3'] })));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.message).toBe('So quem criou a meta pode fazer isso.');
      expect(tx.goalShare.deleteMany).not.toHaveBeenCalled();
    });

    it('id fora do grupo (ou de quem nao e FAMILY) vira 400, sem gravar', async () => {
      const { service, prisma, tx } = build();

      expect(
        await failureOf(service.setSharing('user-1', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: ['user-9'] }))),
      ).toBeInstanceOf(BadRequestException);
      expect(tx.goalShare.deleteMany).not.toHaveBeenCalled();
    });

    it('o proprio criador nao entra na lista: 400', async () => {
      const { service } = build();

      expect(
        await failureOf(service.setSharing('user-1', 'goal-1', Object.assign(new UpdateGoalSharingDto(), { memberUserIds: ['user-1'] }))),
      ).toBeInstanceOf(BadRequestException);
    });

    it('sem plano FAMILY, lista vazia descompartilha sem 403 (so apaga as linhas da propria meta)', async () => {
      const { service, tx } = build(stored(), { family: NO_FAMILY });

      const result = await service.setSharing('user-1', 'goal-1', dto([]));

      expect(tx.goalShare.deleteMany).toHaveBeenCalledWith({
        where: { goalId: 'goal-1', memberUserId: { notIn: [] } },
      });
      expect(tx.goalShare.createMany).not.toHaveBeenCalled();
      expect(result).toEqual({ sharedWith: [] });
    });

    it('lista vazia de quem nao e dono: 404 e nada apagado', async () => {
      const { service, tx } = build(stored(), { family: NO_FAMILY });

      expect(await failureOf(service.setSharing('user-9', 'goal-1', dto([])))).toBeInstanceOf(NotFoundException);
      expect(tx.goalShare.deleteMany).not.toHaveBeenCalled();
    });

    it('criador nunca trava duas vezes: lista com o proprio id da 400 depois de um lock so', async () => {
      const { service, tx } = build();

      expect(await failureOf(service.setSharing('user-1', 'goal-1', dto(['user-1'])))).toBeInstanceOf(BadRequestException);
      expect(tx.$queryRaw.mock.calls.map((call) => call[1])).toEqual(['goal-1', 'user-1']);
    });
  });

  describe('withdraw', () => {
    it('diminui o saldo guardado e gera uma transacao INCOME (o dinheiro volta pro livre)', async () => {
      const { service, prisma, tx } = build();

      await service.withdraw('user-1', 'goal-1', { amount: 300 } as any);

      expect(Number(tx.goal.update.mock.calls[0][0].data.currentAmount)).toBe(500);
      expect(tx.transaction.create.mock.calls[0][0].data).toMatchObject({
        type: TransactionType.INCOME,
        userId: 'user-1',
        linkedGoalId: 'goal-1',
      });
      expect(Number(tx.transaction.create.mock.calls[0][0].data.amount)).toBe(300);
    });

    it('recusa sacar mais do que tem guardado', async () => {
      const { service, prisma, tx } = build(stored({ currentAmount: decimal(100) }));

      await expect(service.withdraw('user-1', 'goal-1', { amount: 300 } as any)).rejects.toThrow(
        BadRequestException,
      );
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('sacar exatamente o saldo todo e permitido (zera, nao fica negativo)', async () => {
      const { service, prisma, tx } = build(stored({ currentAmount: decimal(300) }));

      await service.withdraw('user-1', 'goal-1', { amount: 300 } as any);

      expect(Number(tx.goal.update.mock.calls[0][0].data.currentAmount)).toBe(0);
    });

    it('sacar de uma meta ja concluida que cai abaixo do alvo volta para ATIVA', async () => {
      const { service, prisma, tx } = build(
        stored({ currentAmount: decimal(3000), status: GoalStatus.ACHIEVED }),
      );

      await service.withdraw('user-1', 'goal-1', { amount: 500 } as any);

      expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACTIVE);
    });

    it('sacar um pouco de uma meta concluida sem cair abaixo do alvo continua concluida', async () => {
      // Alvo 3000, guardado 3500 (acima do alvo); sacar 200 ainda deixa 3300 >= 3000.
      const { service, prisma, tx } = build(
        stored({ currentAmount: decimal(3500), status: GoalStatus.ACHIEVED }),
      );

      await service.withdraw('user-1', 'goal-1', { amount: 200 } as any);

      expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACHIEVED);
    });

    it('createTransaction:false nao cria a transacao, so ajusta o saldo', async () => {
      const { service, prisma, tx } = build();

      await service.withdraw('user-1', 'goal-1', { amount: 300, createTransaction: false } as any);

      expect(tx.transaction.create).not.toHaveBeenCalled();
    });

    it('usa a descricao informada, ou uma padrao com o titulo da meta', async () => {
      const { service, prisma, tx } = build();

      await service.withdraw('user-1', 'goal-1', { amount: 100 } as any);
      expect(tx.transaction.create.mock.calls[0][0].data.description).toBe('Saque da meta Viagem');

      const { service: service2, tx: tx2 } = build();
      await service2.withdraw('user-1', 'goal-1', { amount: 100, description: 'Comprei a passagem' } as any);
      expect(tx2.transaction.create.mock.calls[0][0].data.description).toBe('Comprei a passagem');
    });

    it('recalcula os insights apos o saque', async () => {
      const { service, lifeEngine } = build();

      await service.withdraw('user-1', 'goal-1', { amount: 100 } as any);

      expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
    });

    it('nao mexe em meta de outro usuario', async () => {
      const { service, prisma, tx } = build(null);

      await expect(service.withdraw('user-1', 'goal-alheia', { amount: 10 } as any)).rejects.toThrow(
        NotFoundException,
      );
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('sacar de meta sem alvo funciona normalmente (sem crashar no calculo do status)', async () => {
      const { service, prisma, tx } = build(
        stored({ targetAmount: null, currentAmount: decimal(500) }),
      );

      await service.withdraw('user-1', 'goal-1', { amount: 200 } as any);

      expect(Number(tx.goal.update.mock.calls[0][0].data.currentAmount)).toBe(300);
      expect(tx.goal.update.mock.calls[0][0].data.status).toBe(GoalStatus.ACTIVE);
    });
  });

  describe('travas e ordem dentro da transacao', () => {
    it('withdraw: trava, le e grava tudo pelo tx (INCOME na mesma transacao)', async () => {
      const { service, prisma, tx } = build();
      const order: string[] = [];
      tx.$queryRaw.mockImplementation(async () => order.push('lock'));
      tx.goal.findUnique.mockImplementation(async () => {
        order.push('read');
        return stored();
      });
      tx.goal.update.mockImplementation(async () => {
        order.push('update');
        return stored({ currentAmount: decimal(500) });
      });
      tx.transaction.create.mockImplementation(async () => order.push('income'));

      await service.withdraw('user-1', 'goal-1', { amount: 300 } as any);

      expect(order).toEqual(['lock', 'read', 'update', 'income']);
      expect(prisma.goal.findUnique).not.toHaveBeenCalled();
      expect(prisma.goal.update).not.toHaveBeenCalled();
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('withdraw de quem recebeu: 403 depois do lock, sem leitura fora da transacao', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });

      await expect(service.withdraw('user-2', 'goal-1', { amount: 1 } as any)).rejects.toThrow(
        ForbiddenException,
      );
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.goal.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.goal.findUnique).not.toHaveBeenCalled();
    });

    it('update: trava, confere acesso e grava pelo tx, nunca lendo a meta fora da transacao', async () => {
      const { service, prisma, tx } = build(stored(), { share: RECIPIENT_SHARE });
      const order: string[] = [];
      tx.$queryRaw.mockImplementation(async () => order.push('lock'));
      tx.goal.findUnique.mockImplementation(async () => {
        order.push('read');
        return stored();
      });
      tx.goal.update.mockImplementation(async ({ data }: any) => {
        order.push('update');
        return stored(data);
      });

      await service.update('user-2', 'goal-1', { title: 'Viagem 2' } as any);

      expect(order).toEqual(['lock', 'read', 'update']);
      expect(prisma.goal.findUnique).not.toHaveBeenCalled();
      expect(prisma.goal.update).not.toHaveBeenCalled();
    });

    it('update de quem recebeu com campo proibido: falha dentro da transacao e nada grava', async () => {
      const { service, tx } = build(stored(), { share: RECIPIENT_SHARE });

      await expect(
        service.update('user-2', 'goal-1', { currentAmount: 1 } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('update reativando: limite conta o CRIADOR mesmo quando quem edita e destinatario', async () => {
      const { service, tx, entitlements } = build(stored({ status: GoalStatus.PAUSED }), {
        share: RECIPIENT_SHARE,
      });

      await service.update('user-2', 'goal-1', { status: GoalStatus.ACTIVE } as any);

      expect(entitlements.assertCanCreate).toHaveBeenCalledWith('user-1', 'goals');
      expect(tx.goal.update).toHaveBeenCalledTimes(1);
    });

    it('contribute: trava a meta, depois o usuario, e so depois confere o grupo', async () => {
      const { service, tx, accessScope } = build(stored(), { share: RECIPIENT_SHARE });

      await service.contribute('user-2', 'goal-1', { amount: 1 });

      expect(tx.$queryRaw.mock.calls.map((call) => call[1])).toEqual(['goal-1', 'user-2']);
      expect(accessScope.resolveFamily.mock.invocationCallOrder[0]).toBeGreaterThan(
        tx.$queryRaw.mock.invocationCallOrder[1],
      );
    });

    it('contribute de ex-membro (sem vinculo com o criador) recebe 404 e nada e gravado', async () => {
      const { service, tx, lifeEngine } = build(stored(), {
        share: RECIPIENT_SHARE,
        family: { groupOwnerId: 'user-2', memberIds: ['user-2'] },
      });

      expect(await failureOf(service.contribute('user-2', 'goal-1', { amount: 1 }))).toBeInstanceOf(
        NotFoundException,
      );
      expect(tx.transaction.create).not.toHaveBeenCalled();
      expect(tx.goal.update).not.toHaveBeenCalled();
      expect(lifeEngine.touchUserData).not.toHaveBeenCalled();
    });

    it('contribute de ex-membro sem linha de compartilhamento: 404', async () => {
      const { service, tx } = build(stored(), {
        share: null,
        family: { groupOwnerId: 'user-2', memberIds: ['user-2'] },
      });

      expect(await failureOf(service.contribute('user-2', 'goal-1', { amount: 1 }))).toBeInstanceOf(
        NotFoundException,
      );
      expect(tx.goal.update).not.toHaveBeenCalled();
    });

    it('setSharing: trava a meta, depois criador e destinatarios em ordem de id, e so depois reconfere o grupo', async () => {
      const { service, tx, accessScope } = build();

      await service.setSharing('user-1', 'goal-1', dto(['user-3', 'user-2']));

      expect(tx.$queryRaw.mock.calls.map((call) => call[1])).toEqual(['goal-1', 'user-1', 'user-2', 'user-3']);
      expect(accessScope.resolveFamily.mock.invocationCallOrder[0]).toBeGreaterThan(
        tx.$queryRaw.mock.invocationCallOrder[3],
      );
    });

    it('setSharing: destinatario que saiu do grupo entre a leitura e o lock vira 400, sem gravar', async () => {
      const { service, tx } = build(stored(), {
        family: { groupOwnerId: 'user-1', memberIds: ['user-1', 'user-3'] },
      });

      expect(await failureOf(service.setSharing('user-1', 'goal-1', dto(['user-2'])))).toBeInstanceOf(
        BadRequestException,
      );
      expect(tx.goalShare.deleteMany).not.toHaveBeenCalled();
      expect(tx.goalShare.createMany).not.toHaveBeenCalled();
    });

    it('setSharing: reentrada com a mesma lista regrava sem duplicar (skipDuplicates) e devolve o mesmo resultado', async () => {
      const { service, tx } = build();

      const first = await service.setSharing('user-1', 'goal-1', dto(['user-2']));
      const second = await service.setSharing('user-1', 'goal-1', dto(['user-2']));

      expect(tx.goalShare.createMany).toHaveBeenCalledTimes(2);
      expect(tx.goalShare.createMany.mock.calls[1][0].skipDuplicates).toBe(true);
      expect(second).toEqual(first);
    });
  });

  describe('cache (touchUserData)', () => {
    it('setSharing: avisa criador, destinatarios novos e destinatarios removidos', async () => {
      const { service, tx, lifeEngine } = build();
      tx.goalShare.findMany.mockResolvedValue([{ memberUserId: 'user-2' }]);

      await service.setSharing('user-1', 'goal-1', dto(['user-3']));

      expect(touchedIds(lifeEngine)).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('update de quem recebeu: avisa criador, quem editou e todos os destinatarios atuais', async () => {
      const { service, tx, lifeEngine } = build(stored(), { share: RECIPIENT_SHARE });
      tx.goalShare.findMany.mockResolvedValue([{ memberUserId: 'user-2' }, { memberUserId: 'user-3' }]);

      await service.update('user-2', 'goal-1', { title: 'Viagem 2' } as any);

      expect(touchedIds(lifeEngine)).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('contribute: avisa criador, quem aportou e todos os destinatarios atuais', async () => {
      const { service, tx, lifeEngine } = build(stored(), { share: RECIPIENT_SHARE });
      tx.goalShare.findMany.mockResolvedValue([{ memberUserId: 'user-2' }, { memberUserId: 'user-3' }]);

      await service.contribute('user-2', 'goal-1', { amount: 10 });

      expect(touchedIds(lifeEngine)).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('withdraw: avisa criador e todos os destinatarios atuais', async () => {
      const { service, tx, lifeEngine } = build();
      tx.goalShare.findMany.mockResolvedValue([{ memberUserId: 'user-3' }]);

      await service.withdraw('user-1', 'goal-1', { amount: 10 } as any);

      expect(touchedIds(lifeEngine)).toEqual(['user-1', 'user-3']);
    });
  });

  describe('privacidade na visao de quem recebeu (SHARED)', () => {
    const recurringGoal = () => stored({ recurringAmount: decimal(50), recurringDay: 5 });

    it('aporte de quem recebeu nao devolve userId, recurringAmount nem recurringDay', async () => {
      const { service } = build(recurringGoal(), { share: RECIPIENT_SHARE });

      const result = await service.contribute('user-2', 'goal-1', { amount: 1 });

      expect(result).not.toHaveProperty('userId');
      expect(result.recurringAmount).toBeNull();
      expect(result.recurringDay).toBeNull();
      expect(result).toMatchObject({ id: 'goal-1', title: 'Viagem' });
    });

    it('update de quem recebeu nao devolve userId nem recorrencia', async () => {
      const { service } = build(recurringGoal(), { share: RECIPIENT_SHARE });

      const result = await service.update('user-2', 'goal-1', { title: 'Viagem 2' } as any);

      expect(result).not.toHaveProperty('userId');
      expect(result.recurringAmount).toBeNull();
      expect(result.recurringDay).toBeNull();
    });

    it('dono continua recebendo userId e a recorrencia na propria meta', async () => {
      const { service } = build(recurringGoal());

      const result = await service.contribute('user-1', 'goal-1', { amount: 1 });

      expect(result).toMatchObject({ userId: 'user-1', recurringAmount: 50, recurringDay: 5 });
    });

    it('list: meta compartilhada chega sem userId nem recorrencia', async () => {
      const { service, prisma } = build(recurringGoal(), { share: RECIPIENT_SHARE });
      prisma.goal.findMany.mockResolvedValue([recurringGoal()]);

      const [item] = await service.list('user-2');

      expect(item).toMatchObject({ access: 'SHARED', recurringAmount: null, recurringDay: null });
      expect(item).not.toHaveProperty('userId');
    });
  });

  describe('list com OWNER e SHARED na mesma lista', () => {
    it('cada item sai com o access, o dono e os destinatarios certos', async () => {
      const { service, prisma } = build(stored(), { share: RECIPIENT_SHARE });
      prisma.goal.findMany.mockResolvedValue([
        stored({ id: 'goal-own', userId: 'user-2' }),
        stored({ id: 'goal-1', userId: 'user-1' }),
      ]);
      prisma.goalShare.findMany.mockResolvedValue([{ goalId: 'goal-own', memberUserId: 'user-3' }]);

      const [own, shared] = await service.list('user-2');

      expect(own).toMatchObject({
        id: 'goal-own',
        access: 'OWNER',
        ownerFirstName: null,
        sharedWith: [{ userId: 'user-3', firstName: 'Carla' }],
      });
      expect(shared).toMatchObject({
        id: 'goal-1',
        access: 'SHARED',
        ownerFirstName: 'Ana',
        sharedWith: [],
      });
      expect(shared).not.toHaveProperty('userId');
    });
  });

  describe('list: dono sem FAMILY nao aparece', () => {
    it('a consulta so pega metas de membros FAMILY do grupo; dono fora dele fica de fora', async () => {
      const { service, prisma } = build(stored(), {
        family: { groupOwnerId: 'user-1', memberIds: ['user-1', 'user-3'] },
      });

      await service.list('user-3');

      const where = prisma.goal.findMany.mock.calls[0][0].where;
      expect(where.OR[1].userId).toEqual({ in: ['user-1'] });
      expect(where.OR[1].userId.in).not.toContain('user-2');
    });
  });
});

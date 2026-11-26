import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { TransactionsService } from "./transactions.service";

const buildAccess = () =>
  ({
    canSeeItem: jest.fn(async (reader: string, item: { userId: string }) => item.userId === reader),
    scopeWhere: jest.fn(async (userId: string) => ({ userId })),
    firstNamesById: jest.fn(async () => new Map()),
    requireActiveGroupForSharing: jest.fn(async () => 'payer-1'),
    resolveFamily: jest.fn(async () => ({ groupOwnerId: null, memberIds: [] })),
  }) as any;

/** Acesso FAMILY com o criador 'user-9' e 'user-1' (quem gasta) no mesmo grupo. */
const familyAccess = () => ({
  ...buildAccess(),
  resolveFamily: jest.fn(async () => ({ groupOwnerId: 'user-9', memberIds: ['user-9', 'user-1'] })),
});

describe("TransactionsService", () => {
  const buildPrisma = (overrides: Partial<Record<string, any>> = {}) => {
    const prisma: any = ({
      transaction: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({ id: "tx-new", ...data }),
        ),
        update: jest.fn().mockImplementation(({ data }: any) =>
          Promise.resolve({ id: "tx-1", ...data }),
        ),
        delete: jest.fn().mockResolvedValue({}),
      },
      financeCategory: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      task: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      goal: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      envelope: {
        findUnique: jest.fn().mockResolvedValue({ id: "env-1", userId: "user-1" }),
      },
      envelopeShare: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      ...overrides,
    }) as any;
    // Troca de forma de pagamento pega o lock do User (transacao + FOR NO KEY UPDATE).
    // Defaults so valem quando o teste nao passou o proprio mock (o override do item 8a tem que valer).
    prisma.$transaction = overrides.$transaction ?? jest.fn(async (cb: any) => cb(prisma));
    prisma.$queryRaw = overrides.$queryRaw ?? jest.fn().mockResolvedValue([]);
    return prisma;
  };

  const buildMaterializer = (created = 0) =>
    ({
      materializeDue: jest.fn().mockResolvedValue(created),
    }) as any;

  const buildLifeEngine = () =>
    ({
      touchUserData: jest.fn().mockResolvedValue(undefined),
    }) as any;

  describe('item excluido por outra requisicao entre a leitura e a escrita (P2025)', () => {
    const gone = () => Object.assign(new Error('Record to update not found'), { code: 'P2025' });
    const build = () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1', sharedGroupOwnerId: null, updatedAt: new Date() }),
          update: jest.fn().mockRejectedValue(gone()),
          create: jest.fn(),
          delete: jest.fn().mockRejectedValue(gone()),
        },
      });
      return new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());
    };

    it('marcar compartilhado devolve 404, nao 500', async () => {
      await expect(build().setSharing('user-1', 'tx-1', true)).rejects.toThrow(NotFoundException);
    });

    it('editar devolve 404, nao 500', async () => {
      await expect(build().update('user-1', 'tx-1', { description: 'novo nome' } as any)).rejects.toThrow(NotFoundException);
    });

    it('excluir duas vezes ao mesmo tempo devolve 404, nao 500', async () => {
      await expect(build().remove('user-1', 'tx-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('conflito de data em lancamento de conta fixa', () => {
    it('devolve 400 quando o indice unico (conta fixa + data) recusa a edicao', async () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest
            .fn()
            .mockRejectedValue(Object.assign(new Error('Unique'), { code: 'P2002' })),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.update('user-1', 'tx-1', { date: '2026-10-05' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('outros erros do banco continuam subindo', async () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn().mockRejectedValue(new Error('conexao caiu')),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(service.update('user-1', 'tx-1', { description: 'x' } as any)).rejects.toThrow(
        'conexao caiu',
      );
    });
  });

  describe('forma de pagamento', () => {
    it('grava a forma de pagamento informada na criacao', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.create('user-1', {
        type: 'EXPENSE',
        description: 'Mercado',
        amount: 50,
        date: '2026-09-10',
        paymentMethod: 'PIX',
      } as any);

      expect(prisma.transaction.create.mock.calls[0][0].data.paymentMethod).toBe('PIX');
    });

    it('sem informar, nao grava nada (fica "nao informado")', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.create('user-1', {
        type: 'INCOME',
        description: 'Salario',
        amount: 5000,
        date: '2026-09-05',
      } as any);

      expect(prisma.transaction.create.mock.calls[0][0].data.paymentMethod).toBeUndefined();
    });

    const buildForUpdate = () =>
      buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn().mockResolvedValue({ id: 'tx-1', amount: 10 }),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });

    it('altera a forma de pagamento numa edicao', async () => {
      const prisma = buildForUpdate();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.update('user-1', 'tx-1', { paymentMethod: 'CREDIT' } as any);

      expect(prisma.transaction.update.mock.calls[0][0].data.paymentMethod).toBe('CREDIT');
    });

    it('null limpa a forma de pagamento; ausente nao mexe', async () => {
      const cleared = buildForUpdate();
      await new TransactionsService(cleared, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess()).update(
        'user-1',
        'tx-1',
        { paymentMethod: null } as any,
      );
      expect(cleared.transaction.update.mock.calls[0][0].data.paymentMethod).toBeNull();

      const untouched = buildForUpdate();
      await new TransactionsService(untouched, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess()).update(
        'user-1',
        'tx-1',
        { description: 'so a descricao' } as any,
      );
      expect(untouched.transaction.update.mock.calls[0][0].data.paymentMethod).toBeUndefined();
    });

    it('filtra a lista pela forma de pagamento', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list('user-1', { paymentMethod: 'DEBIT' } as any);

      expect(prisma.transaction.findMany.mock.calls[0][0].where.paymentMethod).toBe('DEBIT');
    });

    it('sem filtro, nao restringe (traz todas, inclusive as sem forma de pagamento)', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list('user-1', {} as any);

      expect(prisma.transaction.findMany.mock.calls[0][0].where.paymentMethod).toBeUndefined();
    });
  });

  describe('envelope (marcar transacao como parte de um envelope)', () => {
    it('grava o envelope informado na criacao', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.create('user-1', {
        type: 'EXPENSE',
        description: 'Posto Ipiranga',
        amount: 150,
        date: '2026-09-10',
        envelopeId: 'env-1',
      } as any);

      expect(prisma.transaction.create.mock.calls[0][0].data.envelopeId).toBe('env-1');
    });

    it('recusa envelope de outro usuario na criacao (nao grava nada)', async () => {
      const prisma = buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue(null) },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.create('user-1', {
          type: 'EXPENSE',
          description: 'Posto',
          amount: 150,
          date: '2026-09-10',
          envelopeId: 'env-do-vizinho',
        } as any),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.envelope.findUnique).toHaveBeenCalledWith({ where: { id: 'env-do-vizinho' } });
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('aceita reserva compartilhada com quem gasta (linha de EnvelopeShare + plano FAMILY no mesmo grupo)', async () => {
      const prisma = buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue({ id: 'env-1', userId: 'user-9' }) },
        envelopeShare: { findUnique: jest.fn().mockResolvedValue({ id: 'share-1' }) },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), familyAccess());

      await service.create('user-1', {
        type: 'EXPENSE',
        description: 'Posto',
        amount: 150,
        date: '2026-09-10',
        envelopeId: 'env-1',
      } as any);

      expect(prisma.transaction.create.mock.calls[0][0].data).toMatchObject({ userId: 'user-1', envelopeId: 'env-1' });
      expect(prisma.envelopeShare.findUnique).toHaveBeenCalledWith({
        where: { envelopeId_memberUserId: { envelopeId: 'env-1', memberUserId: 'user-1' } },
      });
    });

    it('recusa reserva de outro dono sem linha de compartilhamento para quem gasta, mesmo no mesmo grupo', async () => {
      const prisma = buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue({ id: 'env-1', userId: 'user-9' }) },
        envelopeShare: { findUnique: jest.fn().mockResolvedValue(null) },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), familyAccess());

      await expect(
        service.create('user-1', { type: 'EXPENSE', description: 'Posto', amount: 150, date: '2026-09-10', envelopeId: 'env-1' } as any),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('recusa reserva compartilhada quando quem gasta nao esta no grupo FAMILY do dono (plano caido ou outro grupo)', async () => {
      const prisma = buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue({ id: 'env-1', userId: 'user-9' }) },
        envelopeShare: { findUnique: jest.fn().mockResolvedValue({ id: 'share-1' }) },
      });
      const access = { ...buildAccess(), resolveFamily: jest.fn(async () => ({ groupOwnerId: null, memberIds: [] })) };
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), access);

      await expect(
        service.create('user-1', { type: 'EXPENSE', description: 'Posto', amount: 150, date: '2026-09-10', envelopeId: 'env-1' } as any),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });

    it('criar com reserva trava a reserva, depois o usuario, e confere a reserva dentro da mesma transacao', async () => {
      const calls: string[] = [];
      const prisma = buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue({ id: 'env-1', userId: 'user-1' }) },
        $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
          calls.push(strings.join('?'));
          return [];
        }),
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.create('user-1', { type: 'EXPENSE', description: 'Posto', amount: 150, date: '2026-09-10', envelopeId: 'env-1' } as any);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(calls).toEqual([expect.stringContaining('"Envelope"'), expect.stringContaining('"User"')]);
    });

    it('edicao com controle de versao confere a reserva dentro da transacao (cliente da tx, nao o global)', async () => {
      const updatedAt = new Date('2026-09-01T00:00:00Z');
      const txTransaction = {
        findMany: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1', updatedAt }),
        update: jest.fn().mockResolvedValue({ id: 'tx-1' }),
        create: jest.fn(),
        delete: jest.fn(),
      };
      const tx = buildPrisma({
        transaction: txTransaction,
        $queryRaw: jest.fn().mockResolvedValue([{ updatedAt }]),
        envelope: { findUnique: jest.fn().mockResolvedValue({ id: 'env-1', userId: 'user-1' }) },
      });
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1', updatedAt }),
          update: jest.fn(),
          create: jest.fn(),
          delete: jest.fn(),
        },
        envelope: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.update('user-1', 'tx-1', { envelopeId: 'env-1' } as any, updatedAt);

      expect(tx.envelope.findUnique).toHaveBeenCalledWith({ where: { id: 'env-1' } });
      expect(prisma.envelope.findUnique).not.toHaveBeenCalled();
      expect(txTransaction.update).toHaveBeenCalledTimes(1);
    });

    it('recusa envelope de outro usuario na edicao (nao atualiza)', async () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn(),
          create: jest.fn(),
          delete: jest.fn(),
        },
        envelope: { findUnique: jest.fn().mockResolvedValue(null) },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.update('user-1', 'tx-1', { envelopeId: 'env-do-vizinho' } as any),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('limpar o envelope (null) nao consulta o banco de envelopes', async () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn().mockResolvedValue({ id: 'tx-1' }),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.update('user-1', 'tx-1', { envelopeId: null } as any);

      expect(prisma.envelope.findUnique).not.toHaveBeenCalled();
    });

    it('null limpa o envelope numa edicao; ausente nao mexe', async () => {
      const cleared = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn().mockResolvedValue({ id: 'tx-1' }),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });
      await new TransactionsService(cleared, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess()).update(
        'user-1',
        'tx-1',
        { envelopeId: null } as any,
      );
      expect(cleared.transaction.update.mock.calls[0][0].data.envelopeId).toBeNull();

      const untouched = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: 'tx-1', userId: 'user-1' }),
          update: jest.fn().mockResolvedValue({ id: 'tx-1' }),
          create: jest.fn(),
          delete: jest.fn(),
        },
      });
      await new TransactionsService(untouched, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess()).update(
        'user-1',
        'tx-1',
        { description: 'so a descricao' } as any,
      );
      expect(untouched.transaction.update.mock.calls[0][0].data.envelopeId).toBeUndefined();
    });

    it('filtra a lista pelo envelope', async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list('user-1', { envelopeId: 'env-1' } as any);

      expect(prisma.transaction.findMany.mock.calls[0][0].where.envelopeId).toBe('env-1');
    });
  });

  describe('contas fixas vencidas', () => {
    it('gera os lancamentos vencidos antes de listar e recalcula os insights', async () => {
      const prisma = buildPrisma();
      const materializer = buildMaterializer(2);
      const lifeEngine = buildLifeEngine();
      const service = new TransactionsService(prisma, lifeEngine, materializer, buildMaterializer(0), buildAccess());

      await service.list('user-1', {} as any);

      expect(materializer.materializeDue).toHaveBeenCalledWith('user-1');
      expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
      // A geracao vem ANTES da consulta, senao a lista sairia sem elas.
      expect(materializer.materializeDue.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.transaction.findMany.mock.invocationCallOrder[0],
      );
    });

    it('nao mexe nos insights quando nada venceu', async () => {
      const lifeEngine = buildLifeEngine();
      const service = new TransactionsService(
        buildPrisma(),
        lifeEngine,
        buildMaterializer(0),
        buildMaterializer(0),
        buildAccess(),
      );

      await service.list('user-1', {} as any);

      expect(lifeEngine.touchUserData).not.toHaveBeenCalled();
    });
  });

  describe('parcelas vencidas', () => {
    it('gerar parcelas tambem recalcula os insights (independente das contas fixas)', async () => {
      const prisma = buildPrisma();
      const installmentMaterializer = buildMaterializer(1);
      const lifeEngine = buildLifeEngine();
      const service = new TransactionsService(
        prisma,
        lifeEngine,
        buildMaterializer(0),
        installmentMaterializer,
        buildAccess(),
      );

      await service.list('user-1', {} as any);

      expect(installmentMaterializer.materializeDue).toHaveBeenCalledWith('user-1');
      expect(lifeEngine.touchUserData).toHaveBeenCalledWith('user-1');
    });
  });

  describe("list", () => {
    it("always scopes the query by the requesting user's id", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list("user-1", {} as any);

      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: "user-1" }),
        }),
      );
    });
  });

  describe("create", () => {
    it("stores the amount as a positive value regardless of the sign received", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.create("user-1", {
        type: "EXPENSE",
        description: "Conta de luz",
        amount: -220,
        date: "2026-08-01T00:00:00.000Z",
      } as any);

      const createCall = prisma.transaction.create.mock.calls[0][0];
      expect(createCall.data.userId).toBe("user-1");
      expect(createCall.data.amount.toNumber()).toBe(220);
    });

    it("rejects a category that does not belong to the requesting user", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.create("user-1", {
          type: "EXPENSE",
          description: "Conta de luz",
          amount: 220,
          date: "2026-08-01T00:00:00.000Z",
          categoryId: "category-of-another-user",
        } as any),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.financeCategory.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "category-of-another-user", userId: "user-1" },
        }),
      );
      expect(prisma.transaction.create).not.toHaveBeenCalled();
    });
  });

  describe("list — month filter", () => {
    it("uses UTC month boundaries so a 1st-of-month entry stays in its own month", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list("user-1", { month: 9, year: 2026 } as any);

      const { gte, lte } = prisma.transaction.findMany.mock.calls[0][0].where.date;
      expect(gte.toISOString()).toBe("2026-09-01T00:00:00.000Z");
      expect(lte.toISOString()).toBe("2026-09-30T23:59:59.999Z");
    });

    it("rolls December over to the end of the year correctly", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await service.list("user-1", { month: 12, year: 2026 } as any);

      const { gte, lte } = prisma.transaction.findMany.mock.calls[0][0].where.date;
      expect(gte.toISOString()).toBe("2026-12-01T00:00:00.000Z");
      expect(lte.toISOString()).toBe("2026-12-31T23:59:59.999Z");
    });
  });

  describe("update / remove — multi-tenancy", () => {
    it("update() never touches a transaction owned by another user", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.update("user-1", "tx-owned-by-someone-else", {
          description: "tentativa de editar transacao alheia",
        } as any),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: "tx-owned-by-someone-else", OR: [{ userId: "user-1" }, { sharedGroupOwnerId: { not: null } }] },
      });
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it("remove() never deletes a transaction owned by another user", async () => {
      const prisma = buildPrisma();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      await expect(
        service.remove("user-1", "tx-owned-by-someone-else"),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: "tx-owned-by-someone-else", OR: [{ userId: "user-1" }, { sharedGroupOwnerId: { not: null } }] },
      });
      expect(prisma.transaction.delete).not.toHaveBeenCalled();
    });

    it("update() succeeds when the transaction belongs to the requesting user", async () => {
      const prisma = buildPrisma({
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue({ id: "tx-1", userId: "user-1" }),
          update: jest.fn().mockImplementation(({ data }: any) =>
            Promise.resolve({ id: "tx-1", ...data }),
          ),
          delete: jest.fn(),
          create: jest.fn(),
        },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());

      const result = await service.update("user-1", "tx-1", {
        description: "Conta de luz atualizada",
      } as any);

      expect(prisma.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "tx-1" } }),
      );
      expect(result.description).toBe("Conta de luz atualizada");
    });
  });

  describe('update com updatedAt esperado (item 8a): trava de linha', () => {
    const T1 = new Date('2026-11-10T10:00:00.000Z');
    const build = (lockRows: Array<{ updatedAt: Date }>) => {
      const prisma = buildPrisma({
        $queryRaw: jest.fn().mockResolvedValue(lockRows),
      });
      prisma.transaction.findFirst.mockResolvedValue({ id: 'tx-1', userId: 'user-1' });
      prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
      const life = buildLifeEngine();
      return { prisma, life, service: new TransactionsService(prisma, life, buildMaterializer(), buildMaterializer(), buildAccess()) };
    };

    it('mesmo updatedAt: bloqueia a linha com id + userId, grava e avisa o motor', async () => {
      const { prisma, life, service } = build([{ updatedAt: T1 }]);
      await service.update('user-1', 'tx-1', { description: 'Novo' } as any, T1);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      const [strings, ...values] = prisma.$queryRaw.mock.calls[0];
      expect(strings.join('?')).toContain('FOR NO KEY UPDATE');
      expect(values).toEqual(['tx-1', 'user-1']);
      expect(prisma.transaction.update).toHaveBeenCalledTimes(1);
      expect(life.touchUserData).toHaveBeenCalledWith('user-1');
    });

    it('updatedAt diferente: 409 e nada gravado', async () => {
      const { prisma, life, service } = build([{ updatedAt: new Date('2026-11-11T00:00:00.000Z') }]);
      await expect(service.update('user-1', 'tx-1', { description: 'Novo' } as any, T1)).rejects.toThrow(ConflictException);
      expect(prisma.transaction.update).not.toHaveBeenCalled();
      expect(life.touchUserData).not.toHaveBeenCalled();
    });

    it('linha inexistente ou de outra conta: 404 e nada gravado', async () => {
      const { prisma, service } = build([]);
      await expect(service.update('user-1', 'tx-1', { description: 'Novo' } as any, T1)).rejects.toThrow(NotFoundException);
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });

    it('sem updatedAt esperado: sem transacao nem trava (comportamento da tela)', async () => {
      const { prisma, service } = build([{ updatedAt: T1 }]);
      prisma.transaction.findFirst.mockResolvedValue({ id: 'tx-1', userId: 'user-1' });
      await service.update('user-1', 'tx-1', { description: 'Novo' } as any);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('reserva na resposta: so id, nome, cor e icone (sem dados do criador)', () => {
    const ENVELOPE_ROW = {
      id: 'env-1',
      userId: 'user-9',
      name: 'Gasolina',
      color: '#f18f01',
      icon: 'local_gas_station',
      monthlyAmount: { toString: () => '700' },
      isActive: true,
      createdAt: new Date('2026-07-01T00:00:00Z'),
    };
    /** Aplica o include do Prisma a reserva: `envelope: true` devolve a linha toda, `select` so as colunas pedidas. */
    const envelopeFor = (include: any) => {
      const spec = include?.envelope;
      if (!spec) return null;
      if (spec === true) return { ...ENVELOPE_ROW };
      const keep = Object.keys(spec.select);
      return Object.fromEntries(Object.entries(ENVELOPE_ROW).filter(([key]) => keep.includes(key)));
    };
    const rowFrom = (data: any, include: any) => ({ id: 'tx-1', userId: 'user-1', ...data, category: null, card: null, envelope: envelopeFor(include) });
    const sharedEnvelopePrisma = (transaction: any) =>
      buildPrisma({
        envelope: { findUnique: jest.fn().mockResolvedValue(ENVELOPE_ROW) },
        envelopeShare: { findUnique: jest.fn().mockResolvedValue({ envelopeId: 'env-1', memberUserId: 'user-1' }) },
        transaction,
      });

    it('create nao devolve userId nem monthlyAmount da reserva de quem criou', async () => {
      const prisma = sharedEnvelopePrisma({
        create: jest.fn(async ({ data, include }: any) => rowFrom(data, include)),
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), familyAccess());

      const response: any = await service.create('user-1', { type: 'EXPENSE', description: 'Posto', amount: 150, date: '2026-09-10', envelopeId: 'env-1' } as any);

      expect(response.envelope).toEqual({ id: 'env-1', name: 'Gasolina', color: '#f18f01', icon: 'local_gas_station' });
      expect(JSON.stringify(response)).not.toContain('user-9');
    });

    it('list nao devolve userId nem monthlyAmount da reserva de quem criou', async () => {
      const prisma = sharedEnvelopePrisma({
        findMany: jest.fn(async ({ include }: any) => [rowFrom({ id: 'tx-1', envelopeId: 'env-1' }, include)]),
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), familyAccess());

      const [response]: any[] = await service.list('user-1', {} as any);

      expect(Object.keys(response.envelope).sort()).toEqual(['color', 'icon', 'id', 'name']);
      expect(JSON.stringify(response)).not.toContain('user-9');
    });
  });

  describe('edicao com reserva e cartao (item 3): travas na ordem reserva, depois usuario', () => {
    const txRow = { id: 'tx-1', userId: 'user-1', envelopeId: null, type: 'EXPENSE', paymentMethod: 'CREDIT', cardId: 'card-1' };
    const buildOrdered = (order: string[]) => {
      const prisma = buildPrisma({
        $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
          order.push(strings.join('?').includes('"Envelope"') ? 'envelope-lock' : 'user-lock');
          return [];
        }),
        transaction: {
          findMany: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(txRow),
          create: jest.fn(),
          update: jest.fn(async ({ data }: any) => {
            order.push('write');
            return { id: 'tx-1', ...data };
          }),
          delete: jest.fn(),
        },
        creditCard: {
          findFirst: jest.fn(async () => ({ id: 'card-2', userId: 'user-1', name: 'Nubank', archivedAt: null, sharedGroupOwnerId: null, isDefault: false })),
        },
        envelope: {
          findUnique: jest.fn(async () => {
            order.push('envelope-read');
            return { id: 'env-1', userId: 'user-1' };
          }),
        },
      });
      return new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), buildAccess());
    };

    it('envelopeId + cardId: trava reserva, depois usuario, relê a reserva e so depois grava', async () => {
      const order: string[] = [];
      await buildOrdered(order).update('user-1', 'tx-1', { envelopeId: 'env-1', cardId: 'card-2' } as any);

      expect(order).toEqual(['envelope-lock', 'user-lock', 'envelope-read', 'write']);
    });

    it('envelopeId + troca para PIX (sai do cartao): mesma ordem de travas', async () => {
      const order: string[] = [];
      await buildOrdered(order).update('user-1', 'tx-1', { envelopeId: 'env-1', paymentMethod: 'PIX' } as any);

      expect(order).toEqual(['envelope-lock', 'user-lock', 'envelope-read', 'write']);
    });
  });

  describe('reedicao com a mesma reserva (item 4)', () => {
    const txRow = { id: 'tx-1', userId: 'user-1', envelopeId: 'env-1', type: 'EXPENSE', paymentMethod: null, cardId: null };

    it('mesmo envelopeId ja gravado: sem erro e sem revalidar o acesso a reserva', async () => {
      const prisma = buildPrisma({
        transaction: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(txRow), create: jest.fn(), update: jest.fn().mockResolvedValue({ id: 'tx-1' }), delete: jest.fn() },
        envelope: { findUnique: jest.fn().mockResolvedValue(null) }, // quem gastou ja nao tem acesso
      });
      const access = familyAccess();
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), access);

      await expect(service.update('user-1', 'tx-1', { envelopeId: 'env-1', description: 'Novo' } as any)).resolves.toBeDefined();

      expect(prisma.envelope.findUnique).not.toHaveBeenCalled();
      expect(access.resolveFamily).not.toHaveBeenCalled();
      expect(prisma.transaction.update).toHaveBeenCalledTimes(1);
    });

    it('id diferente sem acesso: 404 e nada gravado', async () => {
      const prisma = buildPrisma({
        transaction: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue(txRow), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
        envelope: { findUnique: jest.fn().mockResolvedValue(null) },
      });
      const service = new TransactionsService(prisma, buildLifeEngine(), buildMaterializer(), buildMaterializer(), familyAccess());

      await expect(service.update('user-1', 'tx-1', { envelopeId: 'env-2' } as any)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.transaction.update).not.toHaveBeenCalled();
    });
  });
});

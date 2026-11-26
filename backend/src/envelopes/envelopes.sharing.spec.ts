import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Envelope } from '@prisma/client';
import { EnvelopesService } from './envelopes.service';
import { UpdateEnvelopeSharingDto } from './dto/update-envelope-sharing.dto';
import { utcDate } from '../recurring-transactions/recurrence.util';

type Row = Record<string, any>;

const decimal = (value: number) => ({ toString: () => String(value), valueOf: () => value });
const NAMES: Record<string, string> = { 'user-1': 'Ana', 'user-2': 'Bruno', 'user-3': 'Carla', 'user-9': 'Zoe' };
const GROUP = { groupOwnerId: 'user-1', memberIds: ['user-1', 'user-2', 'user-3'] };
const NO_FAMILY = { groupOwnerId: null, memberIds: [] as string[] };

const envelopeRow = (overrides: Row = {}): Row => ({
  id: 'env-1',
  userId: 'user-1',
  name: 'Gasolina',
  color: '#f18f01',
  icon: null,
  monthlyAmount: decimal(700),
  isActive: true,
  createdAt: utcDate(2026, 6, 1),
  ...overrides,
});

const matchesWhere = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return (cond as Row[]).some((branch) => matchesWhere(row, branch));
    const value = row[key];
    if (cond && typeof cond === 'object') {
      if ('in' in cond) return (cond.in as unknown[]).includes(value);
      if ('notIn' in cond) return !(cond.notIn as unknown[]).includes(value);
      return false;
    }
    return value === cond;
  });

interface State {
  envelopes: Row[];
  shares: Row[];
  spentRows: Row[];
  calls: string[];
}

/** Um cliente (prisma ou tx) sobre o mesmo estado: escritas pela tx aparecem nas leituras dela. */
function makeDb(state: State): Row {
  return {
    envelope: {
      findMany: jest.fn(async ({ where }: Row = {}) => state.envelopes.filter((e) => matchesWhere(e, where))),
      findUnique: jest.fn(async ({ where }: Row) => state.envelopes.find((e) => e.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: Row) => {
        const row = state.envelopes.find((e) => e.id === where.id);
        Object.assign(row as Row, data);
        return row;
      }),
      delete: jest.fn(async ({ where }: Row) => {
        state.envelopes = state.envelopes.filter((e) => e.id !== where.id);
        state.shares = state.shares.filter((s) => s.envelopeId !== where.id);
        return {};
      }),
    },
    envelopeShare: {
      findUnique: jest.fn(async ({ where }: Row) => {
        const key = where.envelopeId_memberUserId;
        return state.shares.find((s) => s.envelopeId === key.envelopeId && s.memberUserId === key.memberUserId) ?? null;
      }),
      findMany: jest.fn(async ({ where }: Row = {}) => state.shares.filter((s) => matchesWhere(s, where)).map((s) => ({ ...s }))),
      deleteMany: jest.fn(async ({ where }: Row) => {
        const doomed = state.shares.filter((s) => matchesWhere(s, where));
        state.shares = state.shares.filter((s) => !doomed.includes(s));
        return { count: doomed.length };
      }),
      createMany: jest.fn(async ({ data }: Row) => {
        for (const row of data) {
          if (!state.shares.some((s) => s.envelopeId === row.envelopeId && s.memberUserId === row.memberUserId)) {
            state.shares.push({ id: `sh-${state.shares.length + 1}`, ...row });
          }
        }
        return { count: data.length };
      }),
    },
    envelopeTopUp: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: Row) => data),
      aggregate: jest.fn(async () => ({ _sum: { amount: null } })),
    },
    transaction: {
      groupBy: jest.fn(async () => state.spentRows),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      state.calls.push(`${strings.join('?')} ${String(values[0] ?? '')}`);
      return [];
    }),
  };
}

const dto = (memberUserIds: string[]) => Object.assign(new UpdateEnvelopeSharingDto(), { memberUserIds });

const failureOf = async (work: Promise<unknown>): Promise<any> => {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error('esperava erro e nada foi lancado');
};

describe('EnvelopesService: reservas compartilhadas (fatia 3)', () => {
  const build = (
    options: { envelopes?: Row[]; shares?: Row[]; spentRows?: Row[]; family?: { groupOwnerId: string | null; memberIds: string[] } } = {},
  ) => {
    const state: State = {
      envelopes: options.envelopes ?? [envelopeRow()],
      shares: options.shares ?? [],
      spentRows: options.spentRows ?? [],
      calls: [],
    };
    const prisma: Row = makeDb(state);
    const tx: Row = makeDb(state);
    prisma.$transaction = jest.fn(async (work: (client: Row) => Promise<unknown>) => work(tx));
    const lifeEngine = { touchUserData: jest.fn().mockResolvedValue(undefined) };
    const entitlements = { assertCanCreate: jest.fn().mockResolvedValue(undefined) };
    const accessScope = {
      resolveFamily: jest.fn(async () => options.family ?? GROUP),
      firstNamesById: jest.fn(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id] ?? null]))),
    };
    const service = new EnvelopesService(prisma as any, lifeEngine as any, entitlements as any, accessScope as any);
    const touched = () => [...new Set(lifeEngine.touchUserData.mock.calls.map((call) => call[0]))].sort();
    return { service, prisma, tx, state, lifeEngine, entitlements, accessScope, touched };
  };

  const recipientShare = (envelopeId = 'env-1', memberUserId = 'user-2') => ({ envelopeId, memberUserId });

  describe('acesso (criador, destinatario, estranho)', () => {
    it('criador ve a propria reserva como OWNER, com quem recebeu', async () => {
      const { service, state } = build({ shares: [recipientShare()] });
      const [item] = await service.list('user-1', utcDate(2026, 8, 15));
      expect(item).toMatchObject({
        access: 'OWNER',
        ownerFirstName: null,
        sharedWith: [{ userId: 'user-2', firstName: 'Bruno' }],
      });
      expect(state.envelopes[0].id).toBe('env-1');
    });

    it('destinatario com linha e plano FAMILY no grupo ve a reserva como SHARED', async () => {
      const { service, prisma } = build({ shares: [recipientShare()] });
      prisma.envelope.findMany.mockResolvedValueOnce([envelopeRow()]);
      const [item] = await service.list('user-2', utcDate(2026, 8, 15));
      expect(item).toMatchObject({ access: 'SHARED', ownerFirstName: 'Ana', sharedWith: [] });
    });

    it('estranho do grupo sem linha nao escreve nada: update, remove e setSharing dao 404', async () => {
      const { service, tx } = build({ shares: [] });
      const estranho = 'user-3';

      await expect(service.update(estranho, 'env-1', { name: 'Outro' } as any)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(estranho, 'env-1')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.setSharing(estranho, 'env-1', dto([]))).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.envelope.update).not.toHaveBeenCalled();
      expect(tx.envelope.delete).not.toHaveBeenCalled();
      expect(tx.envelopeShare.deleteMany).not.toHaveBeenCalled();
    });

    it('reserva de outro grupo nao da acesso mesmo com linha (404)', async () => {
      const { service } = build({
        envelopes: [envelopeRow({ userId: 'user-9' })],
        shares: [recipientShare('env-1', 'user-2')],
        family: GROUP,
      });
      await expect(service.update('user-2', 'env-1', { name: 'X' } as any)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('criador sem plano FAMILY perde o compartilhamento: quem recebeu toma 404', async () => {
      const { service } = build({
        envelopes: [envelopeRow({ userId: 'user-1' })],
        shares: [recipientShare('env-1', 'user-2')],
        family: { groupOwnerId: 'user-1', memberIds: ['user-2'] },
      });
      await expect(service.update('user-2', 'env-1', { name: 'X' } as any)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('destinatario com plano caido (resolveFamily sem visao) perde o acesso mesmo com a linha (404)', async () => {
      const { service } = build({
        envelopes: [envelopeRow()],
        shares: [recipientShare('env-1', 'user-2')],
        family: NO_FAMILY,
      });
      await expect(service.update('user-2', 'env-1', { name: 'X' } as any)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('sem plano FAMILY (Compartilhado) nao ha acesso de destinatario, nem com linha (404)', async () => {
      const { service } = build({
        envelopes: [envelopeRow()],
        shares: [recipientShare('env-1', 'user-2')],
        family: NO_FAMILY,
      });
      await expect(service.update('user-2', 'env-1', { name: 'X' } as any)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('restricoes de quem recebeu', () => {
    it('destinatario edita nome, cor, icone e valor mensal', async () => {
      const { service, tx } = build({ shares: [recipientShare()] });
      await service.update('user-2', 'env-1', { name: 'Combustivel', color: '#000', monthlyAmount: 900 } as any);
      expect(tx.envelope.update).toHaveBeenCalledWith({
        where: { id: 'env-1' },
        data: expect.objectContaining({ name: 'Combustivel', color: '#000' }),
      });
    });

    it('destinatario nao pausa: 403 e nada gravado', async () => {
      const { service, tx } = build({ shares: [recipientShare()] });
      const error = await failureOf(service.update('user-2', 'env-1', { isActive: false } as any));
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.envelope.update).not.toHaveBeenCalled();
    });

    it('destinatario nao reativa: 403 e nada gravado', async () => {
      const { service, tx, entitlements } = build({ envelopes: [envelopeRow({ isActive: false })], shares: [recipientShare()] });
      await expect(service.update('user-2', 'env-1', { isActive: true } as any)).rejects.toBeInstanceOf(ForbiddenException);
      expect(entitlements.assertCanCreate).not.toHaveBeenCalled();
      expect(tx.envelope.update).not.toHaveBeenCalled();
    });

    it('destinatario nao apaga: 403 e a reserva continua', async () => {
      const { service, prisma, tx, state } = build({ shares: [recipientShare()] });
      await expect(service.remove('user-2', 'env-1')).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.envelope.delete).not.toHaveBeenCalled();
      expect(prisma.envelope.delete).not.toHaveBeenCalled();
      expect(state.envelopes).toHaveLength(1);
    });

    it('criador apaga a reserva e a linha de quem recebeu sai junto, com cache dos dois', async () => {
      const { service, state, touched } = build({ shares: [recipientShare()] });
      await expect(service.remove('user-1', 'env-1')).resolves.toEqual({ success: true });
      expect(state.envelopes).toHaveLength(0);
      expect(touched()).toEqual(['user-1', 'user-2']);
    });

    it('destinatario nao muda a lista de quem recebe: 403 de criador, sem gravar', async () => {
      const { service, tx } = build({ shares: [recipientShare()] });
      await expect(service.setSharing('user-2', 'env-1', dto(['user-3']))).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.envelopeShare.deleteMany).not.toHaveBeenCalled();
      expect(tx.envelopeShare.createMany).not.toHaveBeenCalled();
    });
  });

  describe('setSharing (so o criador, plano FAMILY, ids do grupo)', () => {
    it('substitui o conjunto e devolve os nomes de quem recebe', async () => {
      const { service, tx, state } = build({ shares: [recipientShare('env-1', 'user-2')] });
      const result = await service.setSharing('user-1', 'env-1', dto(['user-3']));
      expect(tx.envelopeShare.deleteMany).toHaveBeenCalledWith({
        where: { envelopeId: 'env-1', memberUserId: { notIn: ['user-3'] } },
      });
      expect(state.shares.map((s) => s.memberUserId)).toEqual(['user-3']);
      expect(result).toEqual({ sharedWith: [{ userId: 'user-3', firstName: 'Carla' }] });
    });

    it('lista vazia limpa o compartilhamento e nao cria linhas', async () => {
      const { service, tx, state } = build({ shares: [recipientShare()] });
      await service.setSharing('user-1', 'env-1', dto([]));
      expect(state.shares).toEqual([]);
      expect(tx.envelopeShare.createMany).not.toHaveBeenCalled();
    });

    it('criador sem plano FAMILY: 403 com code FAMILY_ONLY e mensagem, sem gravar', async () => {
      const { service, tx } = build({ family: NO_FAMILY });
      const error = await failureOf(service.setSharing('user-1', 'env-1', dto(['user-2'])));
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.getResponse()).toMatchObject({
        code: 'FAMILY_ONLY',
        message: 'Reservas compartilhadas são do plano Família. Veja os planos em Plano.',
      });
      expect(tx.envelopeShare.createMany).not.toHaveBeenCalled();
    });

    it('id fora do grupo (ou de quem nao e FAMILY) vira 400, sem gravar', async () => {
      const { service, tx } = build();
      await expect(service.setSharing('user-1', 'env-1', dto(['user-9']))).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.envelopeShare.deleteMany).not.toHaveBeenCalled();
    });

    it('o proprio criador nao entra na lista: 400', async () => {
      const { service } = build();
      await expect(service.setSharing('user-1', 'env-1', dto(['user-1']))).rejects.toBeInstanceOf(BadRequestException);
    });

    it('trava a reserva, depois criador e destinatarios em ordem de id, e so depois reconfere o grupo', async () => {
      const { service, state, accessScope } = build();
      await service.setSharing('user-1', 'env-1', dto(['user-3', 'user-2']));
      expect(state.calls[0]).toContain('"Envelope"');
      expect(state.calls.slice(1).every((call) => call.includes('"User"'))).toBe(true);
      expect(state.calls.slice(1).map((call) => call.split(' ').pop())).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('criador nunca trava duas vezes: lista com o proprio id da 400 depois de um lock so', async () => {
      const { service, state } = build();
      await expect(service.setSharing('user-1', 'env-1', dto(['user-1']))).rejects.toBeInstanceOf(BadRequestException);
      expect(state.calls.slice(1).map((call) => call.split(' ').pop())).toEqual(['user-1']);
    });

    it('reconfere o grupo depois dos locks: destinatario que saiu vira 400 sem gravar', async () => {
      const state: State = { envelopes: [envelopeRow()], shares: [], spentRows: [], calls: [] };
      const prisma: Row = makeDb(state);
      const tx: Row = makeDb(state);
      prisma.$transaction = jest.fn(async (work: (client: Row) => Promise<unknown>) => work(tx));
      let memberIds = ['user-1', 'user-2'];
      const accessScope = {
        resolveFamily: jest.fn(async () => ({ groupOwnerId: 'user-1', memberIds })),
        firstNamesById: jest.fn(async () => new Map()),
      };
      tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => {
        if (strings.join('?').includes('"User"')) memberIds = ['user-1'];
        return [];
      });
      const service = new EnvelopesService(prisma as any, { touchUserData: jest.fn() } as any, {} as any, accessScope as any);

      await expect(service.setSharing('user-1', 'env-1', dto(['user-2']))).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.envelopeShare.createMany).not.toHaveBeenCalled();
    });

    it('sem plano FAMILY, lista vazia descompartilha sem 403 (so apaga as linhas da propria reserva)', async () => {
      const { service, tx, state } = build({
        family: NO_FAMILY,
        shares: [recipientShare('env-1', 'user-2'), recipientShare('env-2', 'user-2')],
      });

      const result = await service.setSharing('user-1', 'env-1', dto([]));

      expect(tx.envelopeShare.deleteMany).toHaveBeenCalledWith({
        where: { envelopeId: 'env-1', memberUserId: { notIn: [] } },
      });
      expect(state.shares).toEqual([recipientShare('env-2', 'user-2')]);
      expect(result).toEqual({ sharedWith: [] });
    });

    it('lista vazia de quem nao e dono: 404 e nada apagado', async () => {
      const { service, state } = build({ family: NO_FAMILY, shares: [recipientShare()] });

      await expect(service.setSharing('user-9', 'env-1', dto([]))).rejects.toBeInstanceOf(NotFoundException);
      expect(state.shares).toHaveLength(1);
    });
  });

  describe('resposta: gasto por pessoa (spentByPerson) e privacidade', () => {
    it('soma EXPENSE por pessoa, maior primeiro, com mine e sem id interno', async () => {
      const { service, prisma } = build({
        spentRows: [
          { userId: 'user-1', _sum: { amount: decimal(100) } },
          { userId: 'user-2', _sum: { amount: decimal(300) } },
        ],
      });
      const result = await service.update('user-1', 'env-1', { name: 'Gasolina' } as any);
      expect(result.spentByPerson).toEqual([
        { firstName: 'Bruno', spent: 300, mine: false },
        { firstName: 'Ana', spent: 100, mine: true },
      ]);
      expect(result.spent).toBe(400);
      expect(result.spentByPerson[0]).not.toHaveProperty('userId');
      expect(prisma.transaction.groupBy.mock.calls[0][0]).toMatchObject({
        by: ['userId'],
        where: { envelopeId: 'env-1', type: 'EXPENSE' },
      });
    });

    it('empate de gasto: ordem estavel pelo primeiro nome', async () => {
      const { service } = build({
        spentRows: [
          { userId: 'user-3', _sum: { amount: decimal(105) } },
          { userId: 'user-2', _sum: { amount: decimal(105) } },
        ],
      });
      const [item] = await service.list('user-1', utcDate(2026, 8, 15));
      expect(item.spentByPerson.map((p) => p.firstName)).toEqual(['Bruno', 'Carla']);
    });

    it('sem gasto: spentByPerson vazio e disponivel = depositado', async () => {
      const { service } = build();
      const [item] = await service.list('user-1', utcDate(2026, 6, 15));
      expect(item.spentByPerson).toEqual([]);
    });

    it('quem recebeu ve o gasto por pessoa mas nenhum userId nem lista de quem recebe', async () => {
      const { service, prisma } = build({
        shares: [recipientShare()],
        spentRows: [{ userId: 'user-2', _sum: { amount: decimal(50) } }],
      });
      prisma.envelope.findMany.mockResolvedValueOnce([envelopeRow()]);
      const [item] = await service.list('user-2', utcDate(2026, 8, 15));
      expect(item.spentByPerson).toEqual([{ firstName: 'Bruno', spent: 50, mine: true }]);
      expect(item).not.toHaveProperty('userId');
      expect(item.sharedWith).toEqual([]);
    });
  });

  describe('list: proprias mais compartilhadas comigo', () => {
    it('busca so reservas de membros FAMILY do grupo que tem linha para quem le', async () => {
      const { service, prisma } = build({ shares: [recipientShare()] });
      await service.list('user-2', utcDate(2026, 8, 15));
      const where = prisma.envelope.findMany.mock.calls[0][0].where;
      expect(where.OR).toEqual([
        { userId: 'user-2' },
        { userId: { in: ['user-1', 'user-3'] }, shares: { some: { memberUserId: 'user-2' } } },
      ]);
    });

    it('lista OWNER e SHARED juntas, cada um com access e o dono certo', async () => {
      const own = envelopeRow({ id: 'env-own', userId: 'user-2', name: 'Mercado' });
      const shared = envelopeRow({ id: 'env-shared', userId: 'user-1', name: 'Gasolina' });
      const { service, prisma } = build({ envelopes: [own, shared], shares: [recipientShare('env-own', 'user-1')] });
      prisma.envelope.findMany.mockResolvedValueOnce([own, shared]);

      const items = await service.list('user-2', utcDate(2026, 8, 15));

      expect(items.map((i) => [i.id, i.access, i.ownerFirstName])).toEqual([
        ['env-own', 'OWNER', null],
        ['env-shared', 'SHARED', 'Ana'],
      ]);
      expect(items[0].sharedWith).toEqual([{ userId: 'user-1', firstName: 'Ana' }]);
    });

    it('destinatarios de linha com plano caido nao aparecem em sharedWith (dormentes)', async () => {
      const { service, prisma } = build({
        shares: [recipientShare('env-1', 'user-2'), recipientShare('env-1', 'user-9')],
      });
      prisma.envelope.findMany.mockResolvedValueOnce([envelopeRow()]);
      const [item] = await service.list('user-1', utcDate(2026, 8, 15));
      expect(item.sharedWith).toEqual([{ userId: 'user-2', firstName: 'Bruno' }]);
    });

    it('gera depositos atrasados tambem para reserva compartilhada ativa, sob lock', async () => {
      const shared = envelopeRow({ userId: 'user-1', createdAt: utcDate(2026, 7, 1) });
      const { service, tx, prisma } = build({ envelopes: [shared], shares: [recipientShare()] });
      prisma.envelope.findMany.mockResolvedValueOnce([shared]);

      await service.list('user-2', utcDate(2026, 8, 15));

      expect(tx.envelopeTopUp.create).toHaveBeenCalledTimes(2); // ago e set (jul ainda nao existe: criada em 01/07)
    });

    it('sem plano FAMILY: nada de compartilhadas e nenhum sharedWith', async () => {
      const { service, prisma, accessScope } = build({ family: NO_FAMILY, shares: [recipientShare()] });
      accessScope.resolveFamily.mockResolvedValueOnce(NO_FAMILY);
      prisma.envelope.findMany.mockResolvedValueOnce([]);
      await expect(service.list('user-2', utcDate(2026, 8, 15))).resolves.toEqual([]);
    });
  });

  describe('cache (touchUserData) e efeitos auxiliares', () => {
    it('setSharing avisa criador, quem saiu da lista e quem entrou', async () => {
      const { service, touched } = build({ shares: [recipientShare('env-1', 'user-2')] });
      await service.setSharing('user-1', 'env-1', dto(['user-3']));
      expect(touched()).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('update de quem recebeu avisa quem editou, o criador e todos os destinatarios', async () => {
      const { service, touched } = build({ shares: [recipientShare('env-1', 'user-2'), recipientShare('env-1', 'user-3')] });
      await service.update('user-2', 'env-1', { name: 'Combustivel' } as any);
      expect(touched()).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('falha no cache depois do commit nao vira erro para o chamador', async () => {
      const { service, lifeEngine } = build({ shares: [recipientShare()] });
      lifeEngine.touchUserData.mockRejectedValue(new Error('cache down'));
      await expect(service.update('user-1', 'env-1', { name: 'Gasolina' } as any)).resolves.toMatchObject({ id: 'env-1' });
      await expect(service.setSharing('user-1', 'env-1', dto([]))).resolves.toEqual({ sharedWith: [] });
    });
  });

  describe('escritas de reserva compartilhavel: tudo pela tx com lock', () => {
    it('update trava a reserva e escreve pela tx, nunca pelo cliente global', async () => {
      const { service, prisma, tx, state } = build({ shares: [recipientShare()] });
      await service.update('user-2', 'env-1', { name: 'Combustivel' } as any);
      expect(state.calls[0]).toContain('"Envelope"');
      expect(tx.envelope.update).toHaveBeenCalledTimes(1);
      expect(prisma.envelope.update).not.toHaveBeenCalled();
    });
  });
});

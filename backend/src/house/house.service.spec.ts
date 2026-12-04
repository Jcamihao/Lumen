import { ForbiddenException } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { HouseService, houseMonthWindow } from './house.service';
import { utcDate } from '../recurring-transactions/recurrence.util';

/**
 * Visao "Casa" (contrato 2026-12-04, D1-D8): so Familia, so compartilhado, saldo com a regra
 * assinada do app, mes do espectador em datas puras, divisao por pessoa sem id na resposta.
 */
describe('Visao Casa (item 13, fatia 4)', () => {
  const SHARED_WHERE = { sharedGroupOwnerId: 'user-1', userId: { in: ['user-1', 'user-2', 'user-3'] } };
  const NAMES: Record<string, string | null> = { 'user-1': 'Ana', 'user-2': 'Bruno', 'user-3': null };

  const build = (options: {
    family?: { groupOwnerId: string | null; memberIds: string[] } | null;
    timezone?: string | null;
    balanceRows?: Array<{ type: TransactionType; _sum: { amount: number | null } }>;
    monthRows?: Array<{ userId: string; type: TransactionType; _sum: { amount: number | null } }>;
    now?: string;
  } = {}) => {
    const groupBy = jest.fn(async (args: { by?: string[] }) =>
      args.by?.includes('userId') ? (options.monthRows ?? []) : (options.balanceRows ?? []),
    );
    const prisma = {
      user: { findUnique: jest.fn(async () => (options.timezone === null ? null : { timezone: options.timezone ?? 'America/Sao_Paulo' })) },
      transaction: { groupBy },
    };
    const accessScope = {
      resolveFamily: jest.fn(async () => options.family ?? { groupOwnerId: 'user-1', memberIds: ['user-1', 'user-2', 'user-3'] }),
      scopeWhere: jest.fn(async () => SHARED_WHERE),
      firstNamesById: jest.fn(async (ids: string[]) => new Map(ids.map((id) => [id, NAMES[id] ?? null]))),
    };
    if (options.now) jest.useFakeTimers({ now: new Date(options.now) });
    const service = new HouseService(prisma as never, accessScope as never);
    return { service, prisma, accessScope };
  };

  afterEach(() => jest.useRealTimers());

  it('sem grupo Familia ativo (SHARED, Individual, sem grupo, plano caido): 403 FAMILY_ONLY e nada consulta', async () => {
    const { service, prisma } = build({ family: { groupOwnerId: null, memberIds: [] } });

    await expect(service.getHouse('user-1')).rejects.toMatchObject({
      status: 403,
      response: { code: 'FAMILY_ONLY' },
    });
    await expect(service.getHouse('user-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.transaction.groupBy).not.toHaveBeenCalled();
  });

  it('agrega so o compartilhado, com o month no saldo (historico todo) e o userId no mes', async () => {
    const { service, prisma, accessScope } = build({ now: '2026-12-15T12:00:00Z' });

    await service.getHouse('user-1');

    const calls = prisma.transaction.groupBy.mock.calls.map((call) => call[0] as Record<string, unknown>);
    const balance = calls.find((call) => JSON.stringify(call.by) === JSON.stringify(['type']));
    const month = calls.find((call) => JSON.stringify(call.by) === JSON.stringify(['userId', 'type']));
    expect(balance).toMatchObject({ where: SHARED_WHERE, _sum: { amount: true } });
    expect(month).toMatchObject({ where: { ...SHARED_WHERE, date: { gte: utcDate(2026, 11, 1), lt: utcDate(2027, 0, 1) } }, _sum: { amount: true } });
    expect(accessScope.scopeWhere).toHaveBeenCalledWith('user-1', 'shared');  });

  it('saldo = entradas menos saidas e transferencias (mesma regra do app); mes e divisao por pessoa', async () => {
    const { service } = build({
      now: '2026-12-15T12:00:00Z',
      balanceRows: [
        { type: TransactionType.INCOME, _sum: { amount: 1000 } },
        { type: TransactionType.EXPENSE, _sum: { amount: 300 } },
        { type: TransactionType.TRANSFER, _sum: { amount: 50 } },
      ],
      monthRows: [
        { userId: 'user-2', type: TransactionType.EXPENSE, _sum: { amount: 200 } },
        { userId: 'user-1', type: TransactionType.EXPENSE, _sum: { amount: 100 } },
        { userId: 'user-1', type: TransactionType.INCOME, _sum: { amount: 500 } },
      ],
    });

    const house = await service.getHouse('user-1');

    expect(house).toMatchObject({ month: '2026-12', balance: 650, monthIncome: 500, monthExpense: 300 });
    expect(house.spentByPerson).toEqual([
      { firstName: 'Bruno', spent: 200, mine: false },
      { firstName: 'Ana', spent: 100, mine: true },
    ]);
    expect(house.spentByPerson[0]).not.toHaveProperty('userId');
  });

  it('empate de gasto ordena pelo primeiro nome; membro sem nome (saida) vem com firstName null', async () => {
    const { service } = build({
      now: '2026-12-15T12:00:00Z',
      monthRows: [
        { userId: 'user-3', type: TransactionType.EXPENSE, _sum: { amount: 100 } },
        { userId: 'user-2', type: TransactionType.EXPENSE, _sum: { amount: 100 } },
        { userId: 'user-1', type: TransactionType.EXPENSE, _sum: { amount: 100 } },
      ],
    });

    const house = await service.getHouse('user-1');

    expect(house.spentByPerson.map((person) => person.firstName)).toEqual([null, 'Ana', 'Bruno']);
  });

  it('o mes e do fuso do espectador: 02:00 UTC de 01/12 e novembro em Sao Paulo e dezembro em Toquio', async () => {
    const saoPaulo = build({ now: '2026-12-01T02:00:00Z', timezone: 'America/Sao_Paulo' });
    const toquio = build({ now: '2026-12-01T02:00:00Z', timezone: 'Asia/Tokyo' });

    const casaSp = await saoPaulo.service.getHouse('user-1');
    const casaTk = await toquio.service.getHouse('user-1');

    expect(casaSp.month).toBe('2026-11');
    expect(casaTk.month).toBe('2026-12');
    const monthWhere = (prismaMock: { transaction: { groupBy: jest.Mock } }) =>
      (prismaMock.transaction.groupBy.mock.calls
        .map((call) => (call[0] as { where: Record<string, unknown> }).where)
        .find((where) => where.date) ?? {});
    expect(monthWhere(saoPaulo.prisma)).toMatchObject({ date: { gte: utcDate(2026, 10, 1), lt: utcDate(2026, 11, 1) } });
    expect(monthWhere(toquio.prisma)).toMatchObject({ date: { gte: utcDate(2026, 11, 1), lt: utcDate(2027, 0, 1) } });
  });

  it('usuario sem timezone registrada cai em Sao Paulo; janela em data pura nunca perde o dia 1', async () => {
    const window = houseMonthWindow(new Date('2026-12-01T02:00:00Z'), 'America/Sao_Paulo');
    expect(window).toEqual({ start: utcDate(2026, 10, 1), end: utcDate(2026, 11, 1), month: '2026-11' });

    // 01/12 02:00 UTC ainda e novembro em Sao Paulo (e dezembro em Toquio/UTC): o fallback e SP.
    const semTimezone = build({ now: '2026-12-01T02:00:00Z', timezone: null });
    const house = await semTimezone.service.getHouse('user-1');
    expect(house.month).toBe('2026-11');
  });

  it('casa sem nada compartilhado: zeros e lista vazia, mas o mes vem mesmo assim', async () => {
    const { service } = build({ now: '2026-12-15T12:00:00Z', balanceRows: [], monthRows: [] });

    const house = await service.getHouse('user-1');

    expect(house).toEqual({ month: '2026-12', balance: 0, monthIncome: 0, monthExpense: 0, spentByPerson: [] });
  });
});

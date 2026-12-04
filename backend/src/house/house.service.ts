import { ForbiddenException, Injectable } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { AccessScopeService } from '../access-scope/access-scope.service';
import { signedBalance } from '../dashboard/summary/signed-balance';
import { PrismaService } from '../prisma/prisma.service';
import { localToday, utcDate } from '../recurring-transactions/recurrence.util';

const FAMILY_ONLY_CODE = 'FAMILY_ONLY';
const FAMILY_ONLY_MESSAGE = 'A Visao Casa é do plano Familia. Veja os planos em Plano.';
const FALLBACK_TIMEZONE = 'America/Sao_Paulo';

/**
 * Janela do mês CORRENTE do espectador em datas puras UTC (o padrao das transacoes, que sao
 * gravadas a meia-noite UTC): [dia 1 local, dia 1 do proximo mes). NUNCA currentMonthWindow —
 * ele desloca o dia 1 em 3 horas e deixaria o primeiro dia do mes de fora.
 */
export function houseMonthWindow(now: Date, timeZone: string) {
  const today = localToday(now, timeZone);
  const start = utcDate(today.getUTCFullYear(), today.getUTCMonth(), 1);
  const end = utcDate(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
  const month = `${String(start.getUTCFullYear()).padStart(4, '0')}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
  return { start, end, month };
}

/**
 * Visao "Casa" (item 13, fatia 4): saldo e gastos do grupo no mes, divisao por pessoa, SO o que
 * cada um marcou como compartilhado (11b). So Familia (D2, como metas/reservas das fatias 2/3);
 * saldo com a mesma regra assinada do app/bot (signedBalance); nenhum userId na resposta.
 */
@Injectable()
export class HouseService {
  constructor(private readonly prisma: PrismaService, private readonly accessScope: AccessScopeService) {}

  async getHouse(userId: string) {
    const familyView = await this.accessScope.resolveFamily(userId);
    if (familyView.groupOwnerId === null) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: FAMILY_ONLY_CODE,
        message: FAMILY_ONLY_MESSAGE,
      });
    }

    const viewer = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    const { start, end, month } = houseMonthWindow(new Date(), viewer?.timezone ?? FALLBACK_TIMEZONE);
    // NAO e o scopeWhere('shared') da 11b (la "shared" sao so os itens dos OUTROS): a Casa soma
    // o marcado de TODOS os membros, incluido o proprio leitor — itens nunca marcados ficam fora.
    const shared = { sharedGroupOwnerId: familyView.groupOwnerId, userId: { in: familyView.memberIds } };

    const [balanceRows, monthRows] = await Promise.all([
      this.prisma.transaction.groupBy({ by: ['type'], _sum: { amount: true }, where: shared }),
      this.prisma.transaction.groupBy({
        by: ['userId', 'type'],
        _sum: { amount: true },
        where: { ...shared, date: { gte: start, lt: end } },
      }),
    ]);

    const sumType = (type: TransactionType) =>
      monthRows
        .filter((row) => row.type === type)
        .reduce((total, row) => total + Number(row._sum.amount ?? 0), 0);
    const spentRows = monthRows.filter((row) => row.type === TransactionType.EXPENSE);
    const names = await this.accessScope.firstNamesById(spentRows.map((row) => row.userId));

    return {
      month,
      balance: signedBalance(balanceRows),
      monthIncome: sumType(TransactionType.INCOME),
      monthExpense: sumType(TransactionType.EXPENSE),
      spentByPerson: spentRows
        .map((row) => ({
          firstName: names.get(row.userId) ?? null,
          spent: Number(row._sum.amount ?? 0),
          mine: row.userId === userId,
        }))
        .sort((a, b) => b.spent - a.spent || (a.firstName ?? '').localeCompare(b.firstName ?? '')),
    };
  }
}

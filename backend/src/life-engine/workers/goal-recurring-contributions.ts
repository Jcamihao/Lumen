import { GoalStatus, NotificationType, Prisma, TransactionType } from "@prisma/client";
import { lockGoalRow } from "../../access-scope/lock";
import { NotificationsService } from "../../notifications/notifications.service";
import { PrismaService } from "../../prisma/prisma.service";
import { localDayOfMonthFor } from "./local-time";
import { workerLogger } from "./worker-logger";

type Tx = Prisma.TransactionClient;
type AppliedContribution = { goal: Prisma.GoalGetPayload<object>; amount: number; status: GoalStatus };

function formatCurrency(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/**
 * Aporte automatico de metas — mesma mecanica do contribute() manual
 * (GoalsService), so que disparada pelo relogio (dia do mes configurado
 * em recurringDay) em vez de um clique. Nao chama GoalsService direto pra
 * evitar dependencia circular de modulo (GoalsModule ja importa
 * LifeEngineModule).
 */
export class GoalRecurringContributions {
  private readonly logger = workerLogger();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async contributeDue(userId: string, timezone: string, preferredCurrency: string): Promise<number> {
    const day = localDayOfMonthFor(timezone);
    if (day < 1) return 0;

    const dueGoals = await this.prisma.goal.findMany({
      where: {
        userId,
        status: GoalStatus.ACTIVE,
        recurringAmount: { not: null },
        recurringDay: day,
      },
    });

    let applied = 0;
    for (const dueGoal of dueGoals) {
      const contribution = await this.prisma.$transaction((tx) => this.applyLocked(tx, dueGoal.id, userId, day));
      if (!contribution) continue;
      applied += 1;
      await this.notifyContribution(userId, contribution, preferredCurrency);
      this.logger.log(
        `goal_recurring_contribution goalId=${contribution.goal.id} userId=${userId} amount=${contribution.amount}`,
      );
    }

    return applied;
  }

  // Trava e relê a meta: o saldo e o status podem ter mudado desde a busca (aporte manual concorrente).
  private async applyLocked(
    tx: Tx,
    goalId: string,
    userId: string,
    day: number,
  ): Promise<AppliedContribution | null> {
    await lockGoalRow(tx, goalId);
    const goal = await tx.goal.findUnique({ where: { id: goalId } });
    if (!goal || !this.stillDue(goal, day)) return null;

    const amount = Number(goal.recurringAmount);
    const status = this.nextStatus(goal, Number(goal.currentAmount) + amount);
    await this.persistContribution(tx, goal, userId, amount, status);
    return { goal, amount, status };
  }

  private stillDue(goal: Prisma.GoalGetPayload<object>, day: number) {
    return goal.status === GoalStatus.ACTIVE && goal.recurringAmount !== null && goal.recurringDay === day;
  }

  private async persistContribution(
    tx: Tx,
    goal: Prisma.GoalGetPayload<object>,
    userId: string,
    amount: number,
    status: GoalStatus,
  ) {
    await tx.goal.update({
      where: { id: goal.id },
      data: { currentAmount: new Prisma.Decimal(Number(goal.currentAmount) + amount), status },
    });

    await tx.transaction.create({
      data: {
        userId,
        type: TransactionType.TRANSFER,
        description: `Aporte automático para a meta ${goal.title}`,
        amount: new Prisma.Decimal(amount),
        date: new Date(),
        linkedGoalId: goal.id,
      },
    });
  }

  // Meta sem alvo (cofrinho sem proposito) nunca vira ACHIEVED sozinha.
  private nextStatus(goal: Prisma.GoalGetPayload<object>, nextCurrentAmount: number): GoalStatus {
    const reachesTarget = goal.targetAmount !== null && nextCurrentAmount >= Number(goal.targetAmount);

    return reachesTarget ? GoalStatus.ACHIEVED : goal.status;
  }

  private async notifyContribution(userId: string, { goal, amount, status }: AppliedContribution, currency: string) {
    const formattedAmount = formatCurrency(amount, currency);
    const achieved = status === GoalStatus.ACHIEVED;

    await this.notificationsService.createNotification(
      userId,
      NotificationType.SYSTEM,
      achieved ? "Meta concluída" : "Aporte automático realizado",
      achieved
        ? `O aporte automático de ${formattedAmount} concluiu a meta "${goal.title}".`
        : `Aporte automático de ${formattedAmount} aplicado na meta "${goal.title}".`,
    );
  }
}

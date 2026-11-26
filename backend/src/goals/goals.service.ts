import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Goal, GoalStatus, NotificationType, Prisma, TransactionType } from '@prisma/client';
import { AccessScopeService } from '../access-scope/access-scope.service';
import { lockGoalRow } from '../access-scope/lock';
import { EntitlementsService } from '../billing/entitlements.service';
import { LifeEngineService } from '../life-engine/life-engine.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ContributeGoalDto } from './dto/contribute-goal.dto';
import { CreateGoalDto } from './dto/create-goal.dto';
import { UpdateGoalDto } from './dto/update-goal.dto';
import { UpdateGoalSharingDto } from './dto/update-goal-sharing.dto';
import { WithdrawGoalDto } from './dto/withdraw-goal.dto';

type Db = Prisma.TransactionClient | PrismaService;
type GoalAccess = 'OWNER' | 'SHARED';

interface AccessibleGoal {
  goal: Goal;
  access: GoalAccess;
}

export interface Person {
  userId: string;
  firstName: string | null;
}

const GOAL_NOT_FOUND = 'Meta nao encontrada.';
const CREATOR_ONLY_MESSAGE = 'So quem criou a meta pode fazer isso.';
const RECIPIENT_FIELDS_MESSAGE = 'Quem recebeu a meta nao pode mexer no saldo nem no aporte automatico.';
const FAMILY_ONLY_CODE = 'FAMILY_ONLY';
const FAMILY_ONLY_MESSAGE = 'Metas compartilhadas são do plano Família. Veja os planos em Plano.';
const SHARE_TARGET_MESSAGE = 'Escolha so pessoas do seu grupo Familia.';
const CREATOR_ONLY_FIELDS = ['currentAmount', 'recurringAmount', 'recurringDay'] as const;

@Injectable()
export class GoalsService {
  private readonly logger = new Logger(GoalsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifeEngineService: LifeEngineService,
    private readonly notificationsService: NotificationsService,
    private readonly entitlements: EntitlementsService,
    private readonly accessScope: AccessScopeService,
  ) {}

  async list(userId: string) {
    const family = await this.accessScope.resolveFamily(userId);
    const sharedOwnerIds = family.memberIds.filter((id) => id !== userId);
    const goals = await this.prisma.goal.findMany({
      where: {
        OR: [
          { userId },
          { userId: { in: sharedOwnerIds }, shares: { some: { memberUserId: userId } } },
        ],
      },
      orderBy: [{ status: 'asc' }, { targetDate: 'asc' }],
    });

    const ownGoalIds = goals.filter((goal) => goal.userId === userId).map((goal) => goal.id);
    const [sharedWith, ownerNames] = await Promise.all([
      this.sharedWithByGoal(ownGoalIds, family.memberIds),
      this.accessScope.firstNamesById(goals.map((goal) => goal.userId)),
    ]);

    return goals.map((goal) => {
      const isOwner = goal.userId === userId;
      return {
        ...this.serializeGoal(goal),
        access: isOwner ? 'OWNER' : 'SHARED',
        ownerFirstName: isOwner ? null : (ownerNames.get(goal.userId) ?? null),
        sharedWith: isOwner ? (sharedWith.get(goal.id) ?? []) : [],
      };
    });
  }

  async shareCandidates(userId: string): Promise<Person[]> {
    const family = await this.accessScope.resolveFamily(userId);
    return this.namedPeople(family.memberIds.filter((id) => id !== userId));
  }

  async create(userId: string, dto: CreateGoalDto) {
    // So meta ativa ocupa vaga do plano; criar ja pausada/planejada/concluida nao bloqueia.
    if ((dto.status ?? GoalStatus.ACTIVE) === GoalStatus.ACTIVE) {
      await this.entitlements.assertCanCreate(userId, 'goals');
    }

    const goal = await this.prisma.goal.create({
      data: {
        userId,
        title: dto.title,
        description: dto.description,
        targetAmount:
          dto.targetAmount === null || dto.targetAmount === undefined
            ? undefined
            : new Prisma.Decimal(dto.targetAmount),
        currentAmount: new Prisma.Decimal(dto.currentAmount ?? 0),
        targetDate: dto.targetDate ? new Date(dto.targetDate) : undefined,
        status: dto.status ?? GoalStatus.ACTIVE,
        recurringAmount:
          dto.recurringAmount !== undefined ? new Prisma.Decimal(dto.recurringAmount) : undefined,
        recurringDay: dto.recurringDay,
      },
    });

    await this.touchUsers([userId]);
    return this.serializeGoal(goal);
  }

  async update(userId: string, id: string, dto: UpdateGoalDto) {
    const { goal, access } = await this.findAccessibleGoal(userId, id);
    this.assertRecipientEditsOnly(access, dto);

    // Reativar (nao-ativa -> ACTIVE) ocupa vaga do CRIADOR; senao bastaria pausar e recriar para burlar o limite.
    if (dto.status === GoalStatus.ACTIVE && goal.status !== GoalStatus.ACTIVE) {
      await this.entitlements.assertCanCreate(goal.userId, 'goals');
    }

    const updated = await this.prisma.goal.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        targetAmount:
          dto.targetAmount === null
            ? null
            : dto.targetAmount !== undefined
              ? new Prisma.Decimal(dto.targetAmount)
              : undefined,
        currentAmount:
          dto.currentAmount !== undefined ? new Prisma.Decimal(dto.currentAmount) : undefined,
        targetDate:
          dto.targetDate === null
            ? null
            : dto.targetDate
              ? new Date(dto.targetDate)
              : undefined,
        status: dto.status,
        recurringAmount:
          dto.recurringAmount === null
            ? null
            : dto.recurringAmount !== undefined
              ? new Prisma.Decimal(dto.recurringAmount)
              : undefined,
        recurringDay: dto.recurringDay === null ? null : dto.recurringDay,
      },
    });

    await this.touchUsers([userId, goal.userId]);
    return this.serializeGoal(updated);
  }

  async contribute(userId: string, id: string, dto: ContributeGoalDto) {
    const { before, updated } = await this.prisma.$transaction(async (tx) => {
      // Trava antes de ler: aportes da mesma meta (do dono ou de quem recebeu) se revezam.
      await lockGoalRow(tx, id);
      const { goal } = await this.findAccessibleGoal(userId, id, tx);
      const updated = await this.applyContribution(tx, userId, goal, dto);
      return { before: goal, updated };
    });

    if (updated.status === GoalStatus.ACHIEVED && before.status !== GoalStatus.ACHIEVED) {
      await this.notifyAchieved(userId, before);
    }
    await this.touchUsers([userId, before.userId]);
    return this.serializeGoal(updated);
  }

  async listContributions(userId: string, id: string) {
    await this.findAccessibleGoal(userId, id);

    const transactions = await this.prisma.transaction.findMany({
      where: { linkedGoalId: id },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, description: true, amount: true, date: true, type: true, userId: true },
    });
    const names = await this.accessScope.firstNamesById(transactions.map((t) => t.userId));

    return transactions.map(({ userId: contributorId, amount, ...rest }) => ({
      ...rest,
      amount: Number(amount),
      contributorFirstName: names.get(contributorId) ?? null,
      mine: contributorId === userId,
    }));
  }

  async setSharing(userId: string, id: string, dto: UpdateGoalSharingDto) {
    const memberUserIds = await this.prisma.$transaction(async (tx) => {
      await lockGoalRow(tx, id);
      await this.findOwnedGoal(userId, id, tx);
      const family = await this.accessScope.resolveFamily(userId, tx);
      if (family.groupOwnerId === null) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: FAMILY_ONLY_CODE,
          message: FAMILY_ONLY_MESSAGE,
        });
      }
      const candidates = family.memberIds.filter((memberId) => memberId !== userId);
      if (dto.memberUserIds.some((memberId) => !candidates.includes(memberId))) {
        throw new BadRequestException(SHARE_TARGET_MESSAGE);
      }
      await this.replaceShares(tx, id, dto.memberUserIds);
      return dto.memberUserIds;
    });

    return { sharedWith: await this.namedPeople(memberUserIds) };
  }

  /**
   * Tira dinheiro de volta da meta (o "cofrinho" nao fica so de mao unica).
   * Gera uma transacao INCOME (o dinheiro volta pro saldo livre) — o espelho
   * do TRANSFER que contribute() gera ao guardar.
   */
  async withdraw(userId: string, id: string, dto: WithdrawGoalDto) {
    const goal = await this.findOwnedGoal(userId, id);
    const currentAmount = Number(goal.currentAmount);

    if (dto.amount > currentAmount) {
      throw new BadRequestException('Saldo insuficiente nesta meta.');
    }

    const nextCurrentAmount = currentAmount - dto.amount;
    // Um saque pode tirar a meta de "concluida" se ela cair abaixo do alvo de novo.
    // (Meta sem alvo nunca chega em ACHIEVED por contribute(), entao esse ramo nao
    // dispara pra ela, mas o guard fica explicito por seguranca/tipos.)
    const nextStatus =
      goal.status === GoalStatus.ACHIEVED &&
      goal.targetAmount !== null &&
      nextCurrentAmount < Number(goal.targetAmount)
        ? GoalStatus.ACTIVE
        : goal.status;

    const updatedGoal = await this.prisma.goal.update({
      where: { id },
      data: {
        currentAmount: new Prisma.Decimal(nextCurrentAmount),
        status: nextStatus,
      },
    });

    if (dto.createTransaction ?? true) {
      await this.prisma.transaction.create({
        data: {
          userId,
          type: TransactionType.INCOME,
          description: dto.description ?? `Saque da meta ${goal.title}`,
          amount: new Prisma.Decimal(dto.amount),
          date: dto.date ? new Date(dto.date) : new Date(),
          linkedGoalId: goal.id,
        },
      });
    }

    await this.touchUsers([userId]);
    return this.serializeGoal(updatedGoal);
  }

  async remove(userId: string, id: string) {
    await this.findOwnedGoal(userId, id);
    await this.prisma.task.updateMany({
      where: { userId, linkedGoalId: id },
      data: { linkedGoalId: null },
    });
    await this.prisma.transaction.updateMany({
      where: { userId, linkedGoalId: id },
      data: { linkedGoalId: null },
    });
    await this.prisma.goal.delete({
      where: { id },
    });

    await this.touchUsers([userId]);
    return { success: true };
  }

  private async applyContribution(
    tx: Prisma.TransactionClient,
    userId: string,
    goal: Goal,
    dto: ContributeGoalDto,
  ): Promise<Goal> {
    const nextCurrentAmount = Number(goal.currentAmount) + dto.amount;
    // Meta sem alvo (cofrinho sem proposito) nunca vira ACHIEVED sozinha: nao ha linha de chegada.
    const nextStatus =
      goal.targetAmount !== null && nextCurrentAmount >= Number(goal.targetAmount)
        ? GoalStatus.ACHIEVED
        : goal.status;

    const updated = await tx.goal.update({
      where: { id: goal.id },
      data: {
        currentAmount: new Prisma.Decimal(nextCurrentAmount),
        status: nextStatus,
      },
    });

    if (dto.createTransaction ?? true) {
      await tx.transaction.create({
        data: {
          userId,
          type: TransactionType.TRANSFER,
          description: dto.description ?? `Aporte para a meta ${goal.title}`,
          amount: new Prisma.Decimal(dto.amount),
          date: dto.date ? new Date(dto.date) : new Date(),
          linkedGoalId: goal.id,
        },
      });
    }
    return updated;
  }

  private async findAccessibleGoal(
    userId: string,
    id: string,
    db: Db = this.prisma,
  ): Promise<AccessibleGoal> {
    const goal = await db.goal.findUnique({ where: { id } });
    if (!goal) {
      throw new NotFoundException(GOAL_NOT_FOUND);
    }
    if (goal.userId === userId) {
      return { goal, access: 'OWNER' };
    }

    const family = await this.accessScope.resolveFamily(userId, db);
    const share = family.memberIds.includes(goal.userId)
      ? await db.goalShare.findUnique({
          where: { goalId_memberUserId: { goalId: id, memberUserId: userId } },
        })
      : null;
    if (!share) {
      throw new NotFoundException(GOAL_NOT_FOUND);
    }
    return { goal, access: 'SHARED' };
  }

  private async findOwnedGoal(userId: string, id: string, db: Db = this.prisma): Promise<Goal> {
    const { goal, access } = await this.findAccessibleGoal(userId, id, db);
    if (access === 'SHARED') {
      throw new ForbiddenException(CREATOR_ONLY_MESSAGE);
    }
    return goal;
  }

  private assertRecipientEditsOnly(access: GoalAccess, dto: UpdateGoalDto): void {
    if (access === 'OWNER') return;
    if (CREATOR_ONLY_FIELDS.some((field) => dto[field] !== undefined)) {
      throw new ForbiddenException(RECIPIENT_FIELDS_MESSAGE);
    }
  }

  private async replaceShares(
    tx: Prisma.TransactionClient,
    goalId: string,
    memberUserIds: string[],
  ): Promise<void> {
    await tx.goalShare.deleteMany({
      where: { goalId, memberUserId: { notIn: memberUserIds } },
    });
    if (memberUserIds.length === 0) return;
    await tx.goalShare.createMany({
      data: memberUserIds.map((memberUserId) => ({ goalId, memberUserId })),
      skipDuplicates: true,
    });
  }

  private async sharedWithByGoal(
    goalIds: string[],
    activeMemberIds: string[],
  ): Promise<Map<string, Person[]>> {
    const byGoal = new Map<string, Person[]>();
    if (goalIds.length === 0) return byGoal;

    // So membros que ainda tem plano FAMILY no grupo: linha de plano caido fica dormente.
    const shares = await this.prisma.goalShare.findMany({
      where: { goalId: { in: goalIds }, memberUserId: { in: activeMemberIds } },
      select: { goalId: true, memberUserId: true },
    });
    const names = await this.accessScope.firstNamesById(shares.map((share) => share.memberUserId));
    for (const share of shares) {
      const people = byGoal.get(share.goalId) ?? [];
      people.push({ userId: share.memberUserId, firstName: names.get(share.memberUserId) ?? null });
      byGoal.set(share.goalId, people);
    }
    return byGoal;
  }

  private async namedPeople(userIds: string[]): Promise<Person[]> {
    const names = await this.accessScope.firstNamesById(userIds);
    return userIds.map((userId) => ({ userId, firstName: names.get(userId) ?? null }));
  }

  private async notifyAchieved(contributorId: string, goal: Goal): Promise<void> {
    for (const recipientId of [...new Set([contributorId, goal.userId])]) {
      const message =
        recipientId === contributorId
          ? `Parabéns! Você atingiu a meta "${goal.title}".`
          : `A meta "${goal.title}" foi concluída.`;
      await this.afterPersistence('contribute.notification', () =>
        this.notificationsService.createNotification(
          recipientId,
          NotificationType.SYSTEM,
          'Meta concluída',
          message,
        ),
      );
    }
  }

  private async touchUsers(userIds: string[]): Promise<void> {
    for (const userId of [...new Set(userIds)]) {
      await this.afterPersistence('touch', () => this.lifeEngineService.touchUserData(userId));
    }
  }

  /** Efeito auxiliar não pode transformar uma gravação concluída em falha e induzir novo aporte. */
  private async afterPersistence(operation: string, effect: () => Promise<unknown>): Promise<void> {
    try {
      await effect();
    } catch (error) {
      this.logger.warn({
        operation,
        errorName: error instanceof Error ? error.name : 'Unknown',
      });
    }
  }

  private serializeGoal(goal: any) {
    return {
      ...goal,
      targetAmount: goal.targetAmount === null || goal.targetAmount === undefined ? null : Number(goal.targetAmount),
      currentAmount: Number(goal.currentAmount),
      recurringAmount: goal.recurringAmount === null ? null : Number(goal.recurringAmount),
    };
  }
}

import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InstallmentPurchase } from '@prisma/client';
import { EntitlementsService } from '../billing/entitlements.service';
import { LifeEngineService } from '../life-engine/life-engine.service';
import { PrismaService } from '../prisma/prisma.service';
import { localToday } from '../recurring-transactions/recurrence.util';
import { ConversationWriteRules } from '../recurring-transactions/conversation-write.types';
import { CreateInstallmentPurchaseDto } from './dto/create-installment-purchase.dto';
import { InstallmentMaterializerService } from './installment-materializer.service';
import { InstallmentWriteReceipt } from './conversation-write.types';
import { planInstallmentSplit } from './persistence/plan';
import { assertFirstDueAllowed, parseDateOnly } from './persistence/schedule';
import {
  validateDescription,
  validateInstallmentsTotal,
  validateTotalAmount,
} from './persistence/input-rules';
import { PurchaseSchedule, writePurchase } from './persistence/write-purchase';

/** Decimal do Prisma vira string no JSON; o front espera numero, mais o progresso ja calculado. */
export function toInstallmentResponse<T extends InstallmentPurchase & { card?: { name: string } | null }>(item: T) {
  // card vira cardName (so acrescenta campo); o objeto nao vai para a resposta.
  const { card, ...rest } = item;
  const totalAmount = Number(item.totalAmount);
  const installmentAmount = Number(item.installmentAmount);
  const paidAmount =
    item.installmentsGenerated >= item.installmentsTotal
      ? totalAmount
      : Math.round(installmentAmount * item.installmentsGenerated * 100) / 100;

  return {
    ...rest,
    cardName: card?.name ?? null,
    totalAmount,
    installmentAmount,
    paidAmount,
    remainingAmount: Math.round((totalAmount - paidAmount) * 100) / 100,
    remainingInstallments: Math.max(item.installmentsTotal - item.installmentsGenerated, 0),
  };
}

/** Só o nome do erro vai para log: nunca mensagem, valor ou descrição. */
function errorName(error: unknown) {
  return error instanceof Error ? error.name : 'Unknown';
}

@Injectable()
export class InstallmentsService {
  private readonly logger = new Logger(InstallmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly materializer: InstallmentMaterializerService,
    private readonly lifeEngineService: LifeEngineService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async list(userId: string) {
    // Traz o calendario em dia antes de mostrar (proxima parcela correta).
    const created = await this.materializer.materializeDue(userId);
    if (created > 0) {
      await this.lifeEngineService.touchUserData(userId);
    }

    const items = await this.prisma.installmentPurchase.findMany({
      where: { userId },
      include: { category: true, card: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { nextDueDate: 'asc' }],
    });

    return items.map(toInstallmentResponse);
  }

  async create(userId: string, dto: CreateInstallmentPurchaseDto) {
    const created = await this.persist(userId, dto);

    // Pós-gravação: falha de materialização ou de atualização não desfaz o cadastro (tela segue 201).
    await this.afterCommit(userId, 'installment.create');

    const fresh = await this.findOwned(userId, created.id);
    return toInstallmentResponse(fresh);
  }

  /** Mesma gravação da tela, para o bot. Devolve só o que foi persistido e as flags pós-commit. */
  async createForConversation(
    userId: string,
    dto: CreateInstallmentPurchaseDto,
    rules: ConversationWriteRules,
  ): Promise<InstallmentWriteReceipt> {
    const created = await this.persist(userId, dto, rules);
    const flags = await this.afterCommit(userId, 'installment.conversation');

    const totalCents = Math.round(Number(created.totalAmount) * 100);
    const installmentCents = Math.round(Number(created.installmentAmount) * 100);
    return {
      id: created.id,
      description: created.description,
      totalCents,
      installmentsTotal: created.installmentsTotal,
      installmentCents,
      lastInstallmentCents: totalCents - installmentCents * (created.installmentsTotal - 1),
      firstDueDate: created.nextDueDate.toISOString().slice(0, 10),
      ...flags,
    };
  }

  /** Núcleo compartilhado com a tela e o bot: uma única escrita em transação. */
  private async persist(
    userId: string,
    dto: CreateInstallmentPurchaseDto,
    rules?: ConversationWriteRules,
  ) {
    await this.entitlements.assertCanCreate(userId, 'installmentPurchases');
    const schedule = await this.planPurchase(userId, dto, rules);
    return writePurchase(this.prisma, userId, dto, schedule);
  }

  /** Validação, plano e datas. Nada é gravado aqui. */
  private async planPurchase(
    userId: string,
    dto: CreateInstallmentPurchaseDto,
    rules?: ConversationWriteRules,
  ): Promise<PurchaseSchedule> {
    const description = validateDescription(dto.description);
    validateTotalAmount(dto.totalAmount);
    validateInstallmentsTotal(dto.installmentsTotal);
    await this.validateCategory(userId, dto.categoryId);

    const split = planInstallmentSplit(dto.totalAmount, dto.installmentsTotal);
    // Um único relógio para hoje e para as datas desta gravação.
    const today = await this.todayFor(userId);
    const firstDue = dto.firstDueDate ? parseDateOnly(dto.firstDueDate) : today;
    assertFirstDueAllowed(firstDue, today, rules);

    return { description, installmentCents: split.installmentCents, firstDue };
  }

  private async todayFor(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    return localToday(new Date(), user?.timezone ?? 'UTC');
  }

  /**
   * Materialização e atualização depois do cadastro. Cada etapa tem a sua falha; o cadastro nunca
   * é desfeito aqui. Só nomes de erro vão para log.
   */
  private async afterCommit(userId: string, operation: string): Promise<{ materializationPending: boolean; refreshPending: boolean }> {
    let materializationPending = false;
    try {
      // Se o vencimento da 1a parcela ja passou (ou e hoje), ela sai agora.
      await this.materializer.materializeDue(userId);
    } catch (error) {
      materializationPending = true;
      this.logger.warn({ operation: `${operation}.materialize`, errorName: errorName(error) });
    }
    let refreshPending = false;
    try {
      await this.lifeEngineService.touchUserData(userId);
    } catch (error) {
      refreshPending = true;
      this.logger.warn({ operation: `${operation}.refresh`, errorName: errorName(error) });
    }
    return { materializationPending, refreshPending };
  }

  async remove(userId: string, id: string) {
    await this.findOwned(userId, id);
    // As parcelas ja geradas ficam (o vinculo vira null pelo SetNull).
    await this.prisma.installmentPurchase.delete({ where: { id } });
    await this.lifeEngineService.touchUserData(userId);

    return { success: true };
  }

  private async findOwned(userId: string, id: string) {
    const item = await this.prisma.installmentPurchase.findFirst({
      where: { id, userId },
      include: { category: true, card: { select: { name: true } } },
    });

    if (!item) {
      throw new NotFoundException('Compra parcelada nao encontrada.');
    }

    return item;
  }

  private async validateCategory(userId: string, categoryId: string | undefined) {
    if (!categoryId) {
      return;
    }

    const category = await this.prisma.financeCategory.findFirst({
      where: { id: categoryId, userId },
    });

    if (!category) {
      throw new NotFoundException('Categoria financeira invalida.');
    }

    if (category.type !== 'EXPENSE') {
      throw new BadRequestException('Compra parcelada so aceita categoria de despesa.');
    }
  }
}

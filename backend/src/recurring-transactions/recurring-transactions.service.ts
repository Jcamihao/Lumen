import { Injectable, Logger } from '@nestjs/common';
import { EntitlementsService } from '../billing/entitlements.service';
import { LifeEngineService } from '../life-engine/life-engine.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRecurringTransactionDto } from './dto/create-recurring-transaction.dto';
import { UpdateRecurringTransactionDto } from './dto/update-recurring-transaction.dto';
import { toYmd } from './date-only';
import { ConversationWriteRules, RecurringWriteReceipt } from './conversation-write.types';
import { runAfterCommit } from './persistence/after-commit';
import { assertCategoryMatches } from './persistence/category-check';
import { insertRecurring } from './persistence/insert-recurring';
import { planCreate } from './persistence/plan-create';
import { findOwned } from './read/find-owned';
import { toRecurringResponse } from './read/recurring-response';
import { RecurringMaterializerService } from './recurring-materializer.service';
import { buildUpdateData } from './update/update-data';
import { writeUpdate } from './update/write-update';

export { toRecurringResponse };
@Injectable()
export class RecurringTransactionsService {
  private readonly logger = new Logger(RecurringTransactionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly materializer: RecurringMaterializerService,
    private readonly lifeEngineService: LifeEngineService,
    private readonly entitlements: EntitlementsService,
  ) {}

  async list(userId: string) {
    // Traz o calendario em dia antes de mostrar (proximo vencimento correto).
    const created = await this.materializer.materializeDue(userId);
    if (created > 0) {
      await this.lifeEngineService.touchUserData(userId);
    }

    const items = await this.prisma.recurringTransaction.findMany({
      where: { userId },
      include: { category: true, card: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { nextDueDate: 'asc' }],
    });

    return items.map(toRecurringResponse);
  }

  async create(userId: string, dto: CreateRecurringTransactionDto) {
    const created = await this.persist(userId, dto);

    // Pós-gravação: falha de materialização ou de atualização não desfaz o cadastro (tela segue 201).
    await this.afterCommit(userId, 'recurring.create');

    return toRecurringResponse(await findOwned(this.prisma, userId, created.id));
  }

  /** Mesma gravação da tela, para o bot. Devolve só o que foi persistido e as flags pós-commit. */
  async createForConversation(
    userId: string,
    dto: CreateRecurringTransactionDto,
    rules: ConversationWriteRules,
  ): Promise<RecurringWriteReceipt> {
    const created = await this.persist(userId, dto, rules);
    const flags = await this.afterCommit(userId, 'recurring.conversation');

    return {
      id: created.id,
      description: created.description,
      amountCents: Math.round(Number(created.amount) * 100),
      frequency: created.frequency,
      firstDueDate: toYmd(created.nextDueDate),
      ...flags,
    };
  }

  /** Núcleo compartilhado com a tela: validação, plano, datas e uma única escrita em transação. */
  private async persist(userId: string, dto: CreateRecurringTransactionDto, rules?: ConversationWriteRules) {
    await this.entitlements.assertCanCreate(userId, 'recurringTransactions');
    const plan = await planCreate(this.prisma, userId, dto, rules);
    return insertRecurring(this.prisma, userId, dto, plan);
  }

  private afterCommit(userId: string, operation: string) {
    return runAfterCommit({ materializer: this.materializer, lifeEngine: this.lifeEngineService, logger: this.logger }, userId, operation);
  }

  async update(userId: string, id: string, dto: UpdateRecurringTransactionDto) {
    const existing = await findOwned(this.prisma, userId, id);

    // Retomar uma conta fixa pausada ocupa vaga do plano.
    if (dto.isActive === true && !existing.isActive) {
      await this.entitlements.assertCanCreate(userId, 'recurringTransactions');
    }
    if (dto.categoryId) {
      await assertCategoryMatches(this.prisma, userId, dto.categoryId, existing.type);
    }

    const data = await buildUpdateData(this.prisma, userId, existing, dto);
    await writeUpdate(this.prisma, userId, id, existing, dto, data);
    await this.refreshAfterUpdate(userId, dto);

    return toRecurringResponse(await findOwned(this.prisma, userId, id));
  }

  /** Retomada com vencimento de hoje ja gera o lancamento de hoje. */
  private async refreshAfterUpdate(userId: string, dto: UpdateRecurringTransactionDto) {
    await this.lifeEngineService.touchUserData(userId);
    if (dto.isActive === true) {
      await this.materializer.materializeDue(userId);
    }
  }

  async remove(userId: string, id: string) {
    await findOwned(this.prisma, userId, id);
    // Os lancamentos ja gerados ficam (o vinculo vira null pelo SetNull).
    await this.prisma.recurringTransaction.delete({ where: { id } });
    await this.lifeEngineService.touchUserData(userId);

    return { success: true };
  }
}

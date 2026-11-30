import { PrismaService } from '../../prisma/prisma.service';
import { ConversationWriteRules, RecurringFirstDueChangedError } from '../conversation-write.types';
import { CreateRecurringTransactionDto } from '../dto/create-recurring-transaction.dto';
import { parseDateOnly, toYmd } from '../date-only';
import { RecurringPlan } from './insert-recurring';
import { assertCategoryMatches } from './category-check';
import { assertValidRecurringInput } from './input-rules';
import { assertScheduleWindow } from './schedule-window';
import { todayFor } from './user-today';

/** Valida a entrada e as datas da criação. Nada é gravado aqui. */
export async function planCreate(
  prisma: PrismaService,
  userId: string,
  dto: CreateRecurringTransactionDto,
  rules?: ConversationWriteRules,
): Promise<RecurringPlan> {
  const description = assertValidRecurringInput(dto);
  await assertCategoryMatches(prisma, userId, dto.categoryId, dto.type);

  // Um único relógio para hoje e para as datas desta gravação.
  const today = await todayFor(prisma, userId);
  const firstDue = parseDateOnly(dto.firstDueDate);
  const endDate = dto.endDate ? parseDateOnly(dto.endDate) : null;

  if (rules?.notBefore === 'today' && firstDue < today) {
    throw new RecurringFirstDueChangedError(toYmd(today));
  }
  assertScheduleWindow(firstDue, endDate, today);

  return { description, firstDue, endDate };
}

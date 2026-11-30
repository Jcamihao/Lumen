import { ConversationWriteRules } from '../../recurring-transactions/conversation-write.types';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateInstallmentPurchaseDto } from '../dto/create-installment-purchase.dto';
import { assertExpenseCategory } from './category-rule';
import { planInstallmentSplit } from './plan';
import { assertFirstDueAllowed, parseDateOnly } from './schedule';
import { validateDescription, validateInstallmentsTotal, validateTotalAmount } from './input-rules';
import { PurchaseSchedule } from './purchase-schedule';
import { todayFor } from './user-today';

/** Validação, plano e datas. Nada é gravado aqui. */
export async function planPurchase(
  prisma: PrismaService,
  userId: string,
  dto: CreateInstallmentPurchaseDto,
  rules?: ConversationWriteRules,
): Promise<PurchaseSchedule> {
  const description = validateDescription(dto.description);
  validateTotalAmount(dto.totalAmount);
  validateInstallmentsTotal(dto.installmentsTotal);
  await assertExpenseCategory(prisma, userId, dto.categoryId);

  const split = planInstallmentSplit(dto.totalAmount, dto.installmentsTotal);
  // Um único relógio para hoje e para as datas desta gravação.
  const today = await todayFor(prisma, userId);
  const firstDue = dto.firstDueDate ? parseDateOnly(dto.firstDueDate) : today;
  assertFirstDueAllowed(firstDue, today, rules);

  return { description, installmentCents: split.installmentCents, firstDue };
}

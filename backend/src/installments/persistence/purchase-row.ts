import { Prisma } from '@prisma/client';
import { CreateInstallmentPurchaseDto } from '../dto/create-installment-purchase.dto';
import { PurchaseSchedule } from './purchase-schedule';

export function buildPurchaseRow(
  userId: string,
  dto: CreateInstallmentPurchaseDto,
  schedule: PurchaseSchedule,
  cardId: string | null,
) {
  return {
    userId,
    description: schedule.description,
    totalAmount: new Prisma.Decimal(dto.totalAmount),
    installmentAmount: new Prisma.Decimal(schedule.installmentCents / 100),
    installmentsTotal: dto.installmentsTotal,
    categoryId: dto.categoryId ?? null,
    paymentMethod: dto.paymentMethod ?? null,
    cardId,
    anchorDay: schedule.firstDue.getUTCDate(),
    nextDueDate: schedule.firstDue,
  };
}

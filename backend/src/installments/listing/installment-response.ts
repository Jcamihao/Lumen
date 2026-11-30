import { InstallmentPurchase } from '@prisma/client';

type ProgressFields = Pick<InstallmentPurchase, 'installmentsGenerated' | 'installmentsTotal'>;

/** Decimal do Prisma vira string no JSON; o front espera numero, mais o progresso ja calculado. */
export function toInstallmentResponse<T extends InstallmentPurchase & { card?: { name: string } | null }>(item: T) {
  // card vira cardName (so acrescenta campo); o objeto nao vai para a resposta.
  const { card, ...rest } = item;
  const totalAmount = Number(item.totalAmount);
  const installmentAmount = Number(item.installmentAmount);
  const paidAmount = paidAmountOf(item, totalAmount, installmentAmount);

  return {
    ...rest,
    cardName: card?.name ?? null,
    totalAmount,
    installmentAmount,
    paidAmount,
    remainingAmount: roundToCents(totalAmount - paidAmount),
    remainingInstallments: Math.max(item.installmentsTotal - item.installmentsGenerated, 0),
  };
}

function paidAmountOf(item: ProgressFields, totalAmount: number, installmentAmount: number) {
  if (item.installmentsGenerated >= item.installmentsTotal) {
    return totalAmount;
  }
  return roundToCents(installmentAmount * item.installmentsGenerated);
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100;
}

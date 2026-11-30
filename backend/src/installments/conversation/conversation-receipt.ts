import { InstallmentPurchase } from '@prisma/client';
import { InstallmentWriteReceipt } from '../conversation-write.types';
import { AfterCommitFlags } from '../persistence/after-commit';
import { toYmd } from '../persistence/schedule';

/** Recibo do bot: so o que ficou gravado e as flags do pos-commit, em centavos. */
export function buildConversationReceipt(
  created: InstallmentPurchase,
  flags: AfterCommitFlags,
): InstallmentWriteReceipt {
  const totalCents = toCents(created.totalAmount);
  const installmentCents = toCents(created.installmentAmount);
  return {
    id: created.id,
    description: created.description,
    totalCents,
    installmentsTotal: created.installmentsTotal,
    installmentCents,
    lastInstallmentCents: totalCents - installmentCents * (created.installmentsTotal - 1),
    firstDueDate: toYmd(created.nextDueDate),
    ...flags,
  };
}

function toCents(amount: Parameters<typeof Number>[0]) {
  return Math.round(Number(amount) * 100);
}

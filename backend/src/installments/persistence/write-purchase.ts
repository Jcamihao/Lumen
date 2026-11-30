import { CreateInstallmentPurchaseDto } from '../dto/create-installment-purchase.dto';
import { lockForCardLink, resolveCardForCreate } from '../../credit-cards/card-link';
import { PrismaService } from '../../prisma/prisma.service';
import { InstallmentWriteUncertainError } from '../conversation-write.types';
import { buildPurchaseRow } from './purchase-row';

export type PurchaseSchedule = {
  description: string;
  installmentCents: number;
  firstDue: Date;
};

/** Uma unica escrita em transacao: cartao sob o lock do User, depois o cadastro. */
export async function writePurchase(
  prisma: PrismaService,
  userId: string,
  dto: CreateInstallmentPurchaseDto,
  schedule: PurchaseSchedule,
) {
  let callbackFinished = false;
  try {
    return await prisma.$transaction(async (tx) => {
      await lockForCardLink(tx, userId, dto.cardId);
      const cardId = await resolveCardForCreate(tx, userId, dto.cardId, dto.paymentMethod);
      const row = await tx.installmentPurchase.create({
        data: buildPurchaseRow(userId, dto, schedule, cardId),
      });
      callbackFinished = true;
      return row;
    });
  } catch (error) {
    // Callback concluiu e o commit falhou: nao da para afirmar que nao gravou.
    if (callbackFinished) throw new InstallmentWriteUncertainError();
    throw error;
  }
}

import { RecurringTransaction } from '@prisma/client';

/** Decimal do Prisma vira string no JSON; o front espera numero. */
export function toRecurringResponse<T extends RecurringTransaction & { card?: { name: string } | null }>(item: T) {
  // card vira cardName (so acrescenta campo); o objeto nao vai para a resposta.
  const { card, ...rest } = item;
  return { ...rest, amount: Number(item.amount), cardName: card?.name ?? null };
}

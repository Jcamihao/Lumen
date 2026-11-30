import { BadRequestException } from '@nestjs/common';
import { splitInstallments } from '../conversation-write.types';

/** Cada parcela sai igual, exceto a ultima: absorve a sobra do arredondamento (centavos inteiros). */
export function planInstallmentSplit(totalAmount: number, installmentsTotal: number) {
  const split = splitInstallments(Math.round(totalAmount * 100), installmentsTotal);
  if (split === null) {
    throw new BadRequestException(
      'O valor de cada parcela ficaria abaixo de R$ 0,01. Reduza a quantidade de parcelas ou aumente o valor.',
    );
  }
  return split;
}

import { BadRequestException } from '@nestjs/common';
import { Prisma, RecurrenceFrequency } from '@prisma/client';
import { CreateRecurringTransactionDto } from '../dto/create-recurring-transaction.dto';

const DESCRIPTION_MIN = 2;
const DESCRIPTION_MAX = 120;
const AMOUNT_MIN = 0.01;
const AMOUNT_MAX = 9_999_999_999;
const AMOUNT_MAX_DECIMALS = 2;

/** Valida a entrada da criação e devolve a descrição sem espaços nas pontas. */
export function assertValidRecurringInput(dto: CreateRecurringTransactionDto): string {
  const description = typeof dto.description === 'string' ? dto.description.trim() : '';
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    throw new BadRequestException('Informe uma descrição de 2 a 120 caracteres.');
  }
  if (!isValidAmount(dto.amount)) {
    throw new BadRequestException('Informe um valor positivo com até duas casas decimais.');
  }
  if (!(Object.values(RecurrenceFrequency) as string[]).includes(dto.frequency)) {
    throw new BadRequestException('Frequência inválida.');
  }
  return description;
}

function isValidAmount(amount: number) {
  return Number.isFinite(amount) && amount >= AMOUNT_MIN && amount <= AMOUNT_MAX &&
    new Prisma.Decimal(amount).decimalPlaces() <= AMOUNT_MAX_DECIMALS;
}

import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const DESCRIPTION_MIN = 2;
const DESCRIPTION_MAX = 120;
const TOTAL_MIN = 0.01;
const TOTAL_MAX = 9_999_999_999;
const INSTALLMENTS_MIN = 2;
const INSTALLMENTS_MAX = 60;

export function validateDescription(value: unknown): string {
  const description = typeof value === 'string' ? value.trim() : '';
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    throw new BadRequestException('Informe uma descrição de 2 a 120 caracteres.');
  }
  return description;
}

export function validateTotalAmount(totalAmount: number) {
  const isInvalid =
    !Number.isFinite(totalAmount) ||
    totalAmount < TOTAL_MIN ||
    totalAmount > TOTAL_MAX ||
    new Prisma.Decimal(totalAmount).decimalPlaces() > 2;
  if (isInvalid) {
    throw new BadRequestException('Informe um valor total positivo com até duas casas decimais.');
  }
}

export function validateInstallmentsTotal(installmentsTotal: number) {
  const isInvalid =
    !Number.isInteger(installmentsTotal) ||
    installmentsTotal < INSTALLMENTS_MIN ||
    installmentsTotal > INSTALLMENTS_MAX;
  if (isInvalid) {
    throw new BadRequestException('Informe uma quantidade de parcelas de 2 a 60.');
  }
}

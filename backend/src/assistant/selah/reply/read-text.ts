/** Texto da IA aparado; vazio, em branco ou não-texto vira undefined para o chamador escolher o padrão. */
export function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  return value.trim() || undefined;
}

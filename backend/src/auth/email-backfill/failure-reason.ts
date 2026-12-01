export function failureReason(error: unknown) {
  return error instanceof Error ? error.message : "erro desconhecido";
}

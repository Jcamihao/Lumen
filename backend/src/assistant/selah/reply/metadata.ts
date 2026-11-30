import { SelahResponse } from '../../assistant.types';
import { normalizeConfidence } from '../../parsing/readers';
import { readText } from './read-text';

/** Campos de identificação da resposta, cada um com o seu padrão quando a IA não manda. */
export function buildMetadata(payload: SelahResponse) {
  return {
    provider: readText(payload.provider) ?? 'SelahIA',
    focusArea: readText(payload.focusArea) ?? 'Visao geral',
    confidence: normalizeConfidence(payload.confidence),
    disclaimer: readText(payload.disclaimer) ?? null,
    generatedAt: readText(payload.generatedAt) ?? new Date().toISOString(),
    model: readText(payload.model),
  };
}

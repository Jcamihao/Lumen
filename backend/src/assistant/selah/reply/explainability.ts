import { SelahResponse } from '../../assistant.types';
import { readStringList } from '../../parsing/readers';
import { readText } from './read-text';

const REASONING_LIMIT = 4;
const EVIDENCE_LIMIT = 5;

export function buildExplainability(payload: SelahResponse) {
  return {
    reasoning: readStringList(payload.reasoning, REASONING_LIMIT),
    evidence: readStringList(payload.evidence, EVIDENCE_LIMIT),
    confidenceReason: readText(payload.confidenceReason) ?? '',
  };
}

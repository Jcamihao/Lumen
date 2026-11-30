import { SelahResponse } from '../../assistant.types';
import { readText } from './read-text';

export function buildContinuity(payload: SelahResponse) {
  return {
    historyCount: 0,
    memorySummary: null,
    nextQuestion: null,
    followUpPrompt: readText(payload.followUpPrompt) ?? null,
    originModule: null,
  };
}

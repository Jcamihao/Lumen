import { AssistantReply, SelahResponse } from '../assistant.types';
import { ASSISTANT_REPLY_LIST_LIMIT } from '../assistant.constants';
import { readStringList } from '../parsing/readers';
import { buildContinuity } from './reply/continuity';
import { buildExplainability } from './reply/explainability';
import { buildMetadata } from './reply/metadata';
import { readText } from './reply/read-text';

export function normalizeSelahReply(payload: SelahResponse): AssistantReply | null {
  const answer = readText(payload.answer);

  if (!answer) {
    return null;
  }

  return {
    answer,
    highlights: readStringList(payload.highlights, ASSISTANT_REPLY_LIST_LIMIT),
    suggestedActions: readStringList(payload.suggestedActions, ASSISTANT_REPLY_LIST_LIMIT),
    actions: [],
    proactiveSignals: [],
    simulations: [],
    continuity: buildContinuity(payload),
    explainability: buildExplainability(payload),
    source: 'selah_ia',
    ...buildMetadata(payload),
  };
}

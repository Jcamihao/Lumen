import { Envelope, EnvelopeSpentByPerson } from '../models/domain.models';
import { cleanName, joinNames, personName, roundCents, UNKNOWN_NAME } from './goal-sharing.utils';

export {
  GOAL_SHARE_MAX_MEMBERS as ENVELOPE_SHARE_MAX_MEMBERS,
  readGoalSharingErrorMessage as readEnvelopeSharingErrorMessage,
} from './goal-sharing.utils';

const UNKNOWN_OWNER = 'outra pessoa';
const OWN_SPENDING_LABEL = 'Você';

export type SpentByPersonRow = {
  label: string;
  spent: number;
};

export function isSharedEnvelope(envelope: Envelope): boolean {
  return envelope.access === 'SHARED';
}

export function canManageEnvelope(envelope: Envelope): boolean {
  return !isSharedEnvelope(envelope);
}

export function envelopeSharedWithLabel(envelope: Envelope): string {
  const names = (envelope.sharedWith ?? []).map(personName);
  return names.length ? `Compartilhada com ${joinNames(names)}` : '';
}

export function envelopeSharedByLabel(envelope: Envelope): string {
  if (!isSharedEnvelope(envelope)) return '';
  return `Compartilhada por ${ownerName(envelope)}`;
}

/** Quem gastou nesta reserva, na ordem recebida; quem nao gastou nada fica de fora. */
export function spentByPersonRows(envelope: Envelope): SpentByPersonRow[] {
  return (envelope.spentByPerson ?? [])
    .map((entry) => ({ label: spentPersonLabel(entry), spent: roundCents(entry.spent) }))
    .filter((row) => row.spent > 0);
}

/**
 * As respostas de criar, pausar e editar nao trazem access, ownerFirstName, sharedWith nem spentByPerson.
 * Sem isso, uma reserva compartilhada voltaria a parecer propria depois de uma edicao.
 */
export function mergeEnvelopeUpdate(existing: Envelope | undefined, incoming: Envelope): Envelope {
  if (!existing) return incoming;
  return {
    ...incoming,
    access: incoming.access ?? existing.access,
    ownerFirstName: incoming.ownerFirstName ?? existing.ownerFirstName,
    sharedWith: incoming.sharedWith ?? existing.sharedWith,
    spentByPerson: incoming.spentByPerson ?? existing.spentByPerson,
  };
}

/** Nome no seletor de gastos: reserva de outra pessoa aparece com o dono entre parenteses. */
export function envelopeSelectLabel(envelope: Envelope): string {
  if (!isSharedEnvelope(envelope)) return envelope.name;
  return `${envelope.name} (de ${ownerName(envelope)})`;
}

function ownerName(envelope: Envelope): string {
  return cleanName(envelope.ownerFirstName) ?? UNKNOWN_OWNER;
}

function spentPersonLabel(entry: EnvelopeSpentByPerson): string {
  if (entry.mine) return OWN_SPENDING_LABEL;
  return cleanName(entry.firstName) ?? UNKNOWN_NAME;
}

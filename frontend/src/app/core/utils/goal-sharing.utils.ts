import { Goal, GoalContribution, GoalSharePerson } from '../models/domain.models';
import { readErrorMessage } from './http-error.utils';

export const GOAL_SHARE_MAX_MEMBERS = 3;

export const UNKNOWN_NAME = 'Alguém';

export type ContributionTotal = {
  label: string;
  total: number;
};

/**
 * As respostas de criar, aportar, editar e sacar não trazem `access`, `ownerFirstName` nem `sharedWith` (só a lista traz).
 * Sem isso, uma meta compartilhada voltaria a parecer própria depois do primeiro aporte.
 */
export function mergeGoalUpdate(existing: Goal | undefined, incoming: Goal): Goal {
  if (!existing) return incoming;
  return {
    ...incoming,
    access: incoming.access ?? existing.access,
    ownerFirstName: incoming.ownerFirstName ?? existing.ownerFirstName,
    sharedWith: incoming.sharedWith ?? existing.sharedWith,
  };
}

export function isSharedGoal(goal: Goal): boolean {
  return goal.access === 'SHARED';
}

export function canManageGoal(goal: Goal): boolean {
  return !isSharedGoal(goal);
}

export function sharedWithLabel(goal: Goal): string {
  const names = (goal.sharedWith ?? []).map(personName);
  return names.length ? `Compartilhada com ${joinNames(names)}` : '';
}

export function sharedByLabel(goal: Goal): string {
  if (!isSharedGoal(goal)) return '';
  const owner = cleanName(goal.ownerFirstName);
  return owner ? `Compartilhada por ${owner}` : 'Compartilhada por outra pessoa';
}

export function contributorLabel(contribution: GoalContribution): string {
  if (contribution.mine) return 'Você';
  return cleanName(contribution.contributorFirstName) ?? UNKNOWN_NAME;
}

/** Soma só aportes (TRANSFER). INCOME é saque e fica de fora. */
export function contributionTotalsByPerson(contributions: GoalContribution[]): ContributionTotal[] {
  const totals = new Map<string, ContributionTotal>();

  for (const contribution of contributions) {
    if (contribution.type !== 'TRANSFER') continue;

    const key = contribution.mine ? 'mine' : `name:${contributorLabel(contribution)}`;
    const entry = totals.get(key) ?? { label: contributorLabel(contribution), total: 0 };
    entry.total += contribution.amount;
    totals.set(key, entry);
  }

  return [...totals.values()]
    .map((entry) => ({ ...entry, total: roundCents(entry.total) }))
    .sort((left, right) => right.total - left.total || left.label.localeCompare(right.label, 'pt-BR'));
}

/** Mensagem do backend em 403 FAMILY_ONLY; demais casos seguem readErrorMessage. */
export function readGoalSharingErrorMessage(error: unknown, fallback: string): string {
  return readFamilyOnlyMessage(error) ?? readErrorMessage(error, fallback);
}

export function personName(person: GoalSharePerson): string {
  return cleanName(person.firstName) ?? UNKNOWN_NAME;
}

export function cleanName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
}

export function joinNames(names: string[]): string {
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

function readFamilyOnlyMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;

  const httpError = error as { status?: unknown; error?: { code?: unknown; message?: unknown } };
  if (httpError.status !== 403 || httpError.error?.code !== 'FAMILY_ONLY') return null;

  const message = httpError.error.message;
  return typeof message === 'string' && message.trim() ? message : null;
}

import { formatCents, formatCompactLine, formatDayMonth, type TxCandidate } from './transaction-change';

/**
 * Textos das lacunas do bot (contrato 12.4): as quatro leituras novas (insights, previsão,
 * últimos lançamentos, histórico de aportes) e as prévias das três escritas (cartão padrão,
 * arquivar, retirar de meta). Tudo D8-neutro, sem emoji.
 */

export const LACUNAS_REPLIES = {
  insightsHeader: 'O que o Lumen andou vendo:',
  insightsEmpty: 'Nenhum insight no momento.',
  insightsAttention: 'atenção',
  insightsCritical: 'crítico',
  riskLow: 'janela tranquila',
  riskMedium: 'fique de olho',
  riskHigh: 'risco alto',
  recentHeader: 'Últimos lançamentos:',
  recentEmpty: 'Nenhum lançamento ainda.',
  historyEmpty: 'Nenhum aporte nessa meta ainda.',
  historyQuestion: 'De qual meta?',
  askWithdrawAmount: 'Quanto quer retirar?',
  goalNotFound: 'Não achei meta com isso.',
  cardNotFound: 'Não achei cartão com isso.',
  moreSuffix: 'outros',
} as const;

/** Máximo de linhas nas leituras novas (padrão das listas de 10 do bot). */
export const LACUNAS_LIST_MAX = 10;

/** Linha do histórico: `- dd/mm · R$ X · você` (ou o primeiro nome de quem é do grupo). */
export interface HistoryRow {
  ymd: string;
  cents: number;
  mine: boolean;
  firstName: string | null;
}

export function insightsText(rows: Array<{ message: string; severity: string }>): string {
  if (rows.length === 0) {
    return LACUNAS_REPLIES.insightsEmpty;
  }
  const shown = rows.slice(0, LACUNAS_LIST_MAX);
  const lines = shown.map((row) => {
    const suffix = row.severity === 'CRITICAL' ? ` · ${LACUNAS_REPLIES.insightsCritical}` : row.severity === 'WARNING' ? ` · ${LACUNAS_REPLIES.insightsAttention}` : '';
    return `- ${row.message}${suffix}`;
  });
  if (rows.length > shown.length) {
    lines.push(`+${rows.length - shown.length} ${LACUNAS_REPLIES.moreSuffix}`);
  }
  return [LACUNAS_REPLIES.insightsHeader, ...lines].join('\n');
}

/** A referência da previsão é um instante: o dia mostrado é o dd/mm do calendário da pessoa. */
export function forecastText(predictedCents: number, referenceYmd: string, riskLabel: string): string {
  return `Sua previsão: saldo de R$ ${formatCents(predictedCents)} em ${formatDayMonth(referenceYmd)} — ${riskLabel}.`;
}

export function riskLabelPt(riskLevel: string): string {
  if (riskLevel === 'HIGH') return LACUNAS_REPLIES.riskHigh;
  if (riskLevel === 'MEDIUM') return LACUNAS_REPLIES.riskMedium;
  return LACUNAS_REPLIES.riskLow;
}

export function recentText(rows: TxCandidate[], total = rows.length): string {
  if (rows.length === 0) {
    return LACUNAS_REPLIES.recentEmpty;
  }
  const shown = rows.slice(0, LACUNAS_LIST_MAX);
  const lines = shown.map((row, index) => formatCompactLine(index, row));
  if (total > shown.length) {
    lines.push(`+${total - shown.length} ${LACUNAS_REPLIES.moreSuffix}`);
  }
  return [LACUNAS_REPLIES.recentHeader, ...lines].join('\n');
}

/** Os 10 aportes mais recentes; quem é do grupo aparece pelo primeiro nome (visão do serviço). */
export function historyText(goalTitle: string, rows: HistoryRow[]): string {
  const header = `Aportes da meta "${goalTitle}":`;
  if (rows.length === 0) {
    return [header, LACUNAS_REPLIES.historyEmpty].join('\n');
  }
  const shown = rows.slice(0, LACUNAS_LIST_MAX);
  const lines = shown.map((row) => `- ${formatDayMonth(row.ymd)} · R$ ${formatCents(row.cents)} · ${row.mine || row.firstName === null ? 'você' : row.firstName}`);
  if (rows.length > shown.length) {
    lines.push(`+${rows.length - shown.length} ${LACUNAS_REPLIES.moreSuffix}`);
  }
  return [header, ...lines].join('\n');
}

/** Lista numerada da escolha de meta para o histórico (padrão 12.2: número escolhe, texto vira busca). */
export function goalPickOptionsText(names: string[]): string {
  return [`${LACUNAS_REPLIES.historyQuestion} Responda com o número:`, ...names.map((name, index) => `${index + 1}. ${name}`)].join('\n');
}

export function cardDefaultPreviewText(cardName: string): string {
  return [`Definir "${cardName}" como cartão padrão.`, 'Responda confirmar para definir ou cancelar.'].join('\n');
}

/** O aviso do não-desfazer é o da tela (o bot não desarquiva) — D2. */
export function cardArchivePreviewText(cardName: string): string {
  return [
    `Arquivar o cartão "${cardName}".`,
    'O cartão sai da lista, mas nada é apagado. O bot não desarquiva — para desfazer, use a tela.',
    'Responda confirmar para arquivar ou cancelar.',
  ].join('\n');
}

export function withdrawPreviewText(args: { amountCents: number; goalTitle: string; currentCents: number }): string {
  return [
    `Retirar da meta: R$ ${formatCents(args.amountCents)} de "${args.goalTitle}" (saldo atual: R$ ${formatCents(args.currentCents)}).`,
    'Responda confirmar para retirar ou cancelar.',
  ].join('\n');
}

/** Recibo da retirada (espelha o do aporte: saldo novo depois da retirada). */
export function withdrawDoneText(args: { title: string; amountCents: number; currentCents: number }): string {
  return `Retirados R$ ${formatCents(args.amountCents)} da meta "${args.title}". Saldo da meta agora: R$ ${formatCents(args.currentCents)}.`;
}

export function cardDefaultDoneText(cardName: string): string {
  return `Cartão "${cardName}" definido como padrão.`;
}

export function cardArchiveDoneText(cardName: string): string {
  return `Cartão "${cardName}" arquivado. Nada foi apagado; para desfazer, use a tela.`;
}

/** Guarda dos rascunhos novos (padrão dos módulos por fatia). */
export function isGoalWithdrawDraft(draft: unknown): draft is {
  kind: 'GOAL_WITHDRAW';
  goalId: string | null;
  goalTitle: string | null;
  amountCents: number | null;
  goalOptions: string[];
  pendingField: 'amount' | 'goal' | null;
} {
  return (draft as { kind?: string } | null)?.kind === 'GOAL_WITHDRAW';
}

export function isCardDefaultDraft(draft: unknown): draft is { kind: 'CARD_DEFAULT'; cardId: string; cardName: string } {
  return (draft as { kind?: string } | null)?.kind === 'CARD_DEFAULT';
}

export function isCardArchiveDraft(draft: unknown): draft is { kind: 'CARD_ARCHIVE'; cardId: string; cardName: string } {
  return (draft as { kind?: string } | null)?.kind === 'CARD_ARCHIVE';
}

export function isGoalPickDraft(draft: unknown): draft is { kind: 'GOAL_PICK'; goalIds: string[]; pendingField: 'goal' } {
  return (draft as { kind?: string } | null)?.kind === 'GOAL_PICK';
}

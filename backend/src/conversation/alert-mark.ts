import { AlertMarkDraft } from './conversation.types';

/**
 * Central de alertas por conversa (contrato 12.3, D5): leitura dos 20 mais novos e marcar como lido
 * (um, pela lista numerada, ou todos os não lidos listados). Funções puras; a gravação é do
 * NotificationsService.
 */

/** O `NotificationsService.list` já corta em 20 — é o alcance do "marcar todos" (D5). */
export const ALERT_LIST_MAX_ITEMS = 20;
/** Lista numerada de escolha: até 5, como nos 8a/8b e na 12.2. */
export const ALERT_MAX_CANDIDATES = 5;
/** Título de alerta na linha do Telegram/app: corte prático. */
export const ALERT_TITLE_MAX = 60;

export const ALERT_REPLIES = {
  whichAlert: 'Qual alerta? Diga parte do nome. Ex.: marcar alerta fatura',
  pickHeaderAlert: 'Qual alerta? Responda com o número:',
  alertNotFound: 'Não achei alerta não lido com isso.',
  alertGone: 'Não encontrei mais esse alerta.',
  alertAlreadyRead: 'Esse alerta já está marcado como lido.',
  nothingToMark: 'Nenhum alerta para marcar.',
  markConfirm: 'Responda confirmar para marcar ou cancelar.',
} as const;

export const ALERT_READ_TEXT = {
  header: 'Alertas:',
  empty: 'Nenhum alerta.',
  unreadSuffix: 'não lidos',
  read: 'lido',
  unread: 'não lido',
} as const;

/** Linha da notificação (o serviço devolve id, título, lido e data de criação). */
export interface AlertRow {
  id: string;
  title: string;
  isRead: boolean;
  createdAt: Date;
}

export function truncateAlertTitle(title: string): string {
  return title.length <= ALERT_TITLE_MAX ? title : `${title.slice(0, ALERT_TITLE_MAX - 1)}…`;
}

/** dd/mm do instante de criação, no fuso de quem fala (fuso inválido cai em UTC). */
export function alertDateLabel(createdAt: Date, timeZone: string): string {
  let stamp: string;
  try {
    stamp = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(createdAt);
  } catch {
    stamp = createdAt.toISOString().slice(0, 10);
  }
  const [year, month, day] = stamp.split('-');
  return `${day}/${month}/${year}`;
}

/** Leitura "meus alertas" (D4): sem número (ler não seleciona), cabeçalho com a contagem de não lidos. */
export function alertsReadText(rows: AlertRow[], timeZone: string): string {
  if (rows.length === 0) return ALERT_READ_TEXT.empty;
  const unread = rows.filter((row) => !row.isRead).length;
  const header = unread > 0 ? `${ALERT_READ_TEXT.header.replace(':', '')} (${unread} ${ALERT_READ_TEXT.unreadSuffix}):` : ALERT_READ_TEXT.header;
  const lines = rows.map((row) => `- ${truncateAlertTitle(row.title)} · ${alertDateLabel(row.createdAt, timeZone)} · ${row.isRead ? ALERT_READ_TEXT.read : ALERT_READ_TEXT.unread}`);
  return [header, ...lines].join('\n');
}

/** Lista numerada dos candidatos não lidos (resposta de "marcar alerta ..."). */
export function alertCandidateListText(rows: AlertRow[], timeZone: string): string {
  return [ALERT_REPLIES.pickHeaderAlert, ...rows.map((row, index) => `${index + 1}) ${truncateAlertTitle(row.title)} · ${alertDateLabel(row.createdAt, timeZone)}`)].join('\n');
}

export function alertMarkOneText(title: string): string {
  return [`Marcar como lido: ${title}.`, ALERT_REPLIES.markConfirm].join('\n');
}

export function alertMarkAllText(count: number): string {
  const described = count === 1 ? 'Marcar como lido: 1 alerta.' : `Marcar como lidos: ${count} alertas.`;
  return [described, ALERT_REPLIES.markConfirm].join('\n');
}

export function isAlertMarkDraft(draft: unknown): draft is AlertMarkDraft {
  return (draft as { kind?: string } | null)?.kind === 'ALERT_MARK';
}

import { ReminderChangeDraft } from './conversation.types';
import { normalize, normalizeWord } from './parsers/normalize';
import { parseDateToken } from './parsers/date.parser';

/**
 * Lembretes por conversa (contrato 12.3): criar, listar, editar e apagar. Funções puras: sem banco,
 * sem Nest. Segue a máquina da 12.2 (task-change.ts); o que muda é o alvo, a ausência de COMPLETE e a
 * hora fixa das 09:00 no fuso de quem fala (D2 — o bot não entende hora).
 */

/** Lista numerada igual à dos 8a/8b e da 12.2: até 5 candidatos. */
export const REMINDER_CHANGE_MAX_CANDIDATES = 5;
/** Leitura "meus lembretes" (D4): até 10 linhas com "+N outros". */
export const REMINDER_LIST_MAX_ITEMS = 10;
/** Título: mínimo do DTO da tela (CreateReminderDto.title min 2); máximo prático de conversa. */
export const REMINDER_TITLE_MIN = 2;
export const REMINDER_TITLE_MAX = 200;
/** D2: todo lembrete do bot dispara às 09:00 no fuso do usuário. */
export const REMINDER_HOUR = 9;
export const REMINDER_MINUTE = 0;

export const REMINDER_REPLIES = {
  askWhichReminder: 'Qual lembrete? Diga parte do nome. Ex.: apagar lembrete pagar o boleto',
  pickHeaderReminder: 'Qual lembrete? Responda com o número:',
  askChangeReminder: 'O que mudar? título lavar o carro ou data 12/12. Ex.: data 12/12',
  askReminderTitle: 'Qual o nome do lembrete? Ex.: pagar o boleto.',
  reminderNotFound: 'Não achei lembrete com isso.',
  reminderGone: 'Não encontrei mais esse lembrete.',
  reminderChanged: 'Esse lembrete mudou desde que você escolheu; refaça a busca.',
  changeNotUnderstoodReminder: 'Não entendi a mudança. Use: título pagar o boleto ou data 12/12.',
  titleShort: `O nome precisa ter pelo menos ${REMINDER_TITLE_MIN} letras.`,
  titleLong: `O nome passou de ${REMINDER_TITLE_MAX} letras. Use um texto menor.`,
  dateInvalid: 'Essa data não existe. Use dd/mm ou dd/mm/aaaa, ex.: 12/12.',
  pastDate: 'A data do lembrete precisa ser hoje ou depois.',
  /** O modelo exige remindAt; "sem data" não existe aqui (diferente de tarefa na 12.2). */
  noNoDate: 'Lembrete precisa de data; escolha um dia. Ex.: data 12/12.',
  nothingToChange: 'Nada para mudar aí.',
  editConfirm: 'Responda confirmar para salvar ou cancelar.',
  createConfirm: 'Responda confirmar para criar ou cancelar.',
  // Mesmo texto da 12.2/8a (o prefixo do motor usa TX_REPLIES.deleteNeedsWord; a prévia repete os dois).
  deleteWarning: 'Isto apaga de vez e não dá para desfazer.',
  deleteNeedsWord: 'Para apagar, responda apagar.',
} as const;

/** Textos da leitura (D4). */
export const REMINDER_READ_TEXT = {
  header: 'Lembretes agendados:',
  empty: 'Nenhum lembrete agendado.',
  moreSuffix: 'outros',
} as const;

export const REMINDER_STATUS_PT = {
  SCHEDULED: 'agendado',
  SENT: 'enviado',
  CANCELLED: 'cancelado',
} as const;

/** Lembrete candidato. remindAt é o instante gravado (09:00 no fuso de quem criou). */
export interface ReminderCandidate {
  id: string;
  title: string;
  status: 'SCHEDULED' | 'SENT' | 'CANCELLED';
  remindAt: Date;
  updatedAt: Date;
}

/** 'AAAA-MM-DD' do dia de quem fala num instante (data-only; fuso inválido cai em UTC, como localToday). */
export function ymdInZone(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

/** O relógio de wall-clock da zona como se fosse UTC (para medir offset; fallback = UTC puro). */
function zonedAsUtc(instant: Date, timeZone: string): number {
  try {
    const digits = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .format(instant)
      .replace(/[^\d]/g, '');
    return Date.UTC(
      Number(digits.slice(0, 4)),
      Number(digits.slice(4, 6)) - 1,
      Number(digits.slice(6, 8)),
      Number(digits.slice(8, 10)),
      Number(digits.slice(10, 12)),
      Number(digits.slice(12, 14)),
    );
  } catch {
    return instant.getTime();
  }
}

/**
 * Instante UTC em que o relógio de `timeZone` marca `ymd hh:mm` (D2). Duas passadas de offset: a
 * primeira estimativa pode cair em lado errado de transição de fuso; a segunda estabiliza.
 */
export function utcMsForWallClock(ymd: string, hour: number, minute: number, timeZone: string): number {
  const [year, month, day] = ymd.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const firstGuess = wall - (zonedAsUtc(new Date(wall), timeZone) - wall);
  return wall - (zonedAsUtc(new Date(firstGuess), timeZone) - firstGuess);
}

/** 'AAAA-MM-DD' de amanhã relativo a `today` (os dois são dias UTC de calendário). */
export function tomorrowYmd(today: string): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Rótulo da data do lembrete (sempre às 09:00): hoje / amanhã / dd/mm. */
export function reminderDateLabel(ymd: string, today: string): string {
  if (ymd === today) return 'hoje às 09:00';
  if (ymd === tomorrowYmd(today)) return 'amanhã às 09:00';
  const [, month, day] = ymd.split('-');
  return `${day}/${month} às 09:00`;
}

/** Data do instante gravado, vista do fuso de quem fala. */
export function remindAtLabel(remindAt: Date, timeZone: string, today: string): string {
  return reminderDateLabel(ymdInZone(remindAt, timeZone), today);
}

export function formatReminderLine(index: number, reminder: ReminderCandidate, timeZone: string, today: string): string {
  const extra = reminder.status === 'SCHEDULED' ? '' : ` · ${REMINDER_STATUS_PT[reminder.status]}`;
  return `${index + 1}) ${reminder.title} · ${remindAtLabel(reminder.remindAt, timeZone, today)}${extra}`;
}

export function describeReminder(reminder: ReminderCandidate, timeZone: string, today: string): string {
  return `${reminder.title} · ${remindAtLabel(reminder.remindAt, timeZone, today)}`;
}

/** Casa termo (sem acento e caixa) com o título — mesma regra da 12.2. */
export function matchesReminderTitle(title: string, term: string): boolean {
  return normalize(title).includes(term);
}

/**
 * Mudança pedida na etapa de editar (D3): título/nome ou data. Sem "sem data" (o modelo exige
 * remindAt) e sem hora (a hora é 09:00 sempre). Data anterior a hoje é recusada (D2).
 */
export type ReminderChangeParse =
  | { ok: true; field: 'title'; text: string }
  | { ok: true; field: 'remindAt'; ymd: string }
  | { ok: false; text: string };

export function parseReminderChange(value: string, today: string): ReminderChangeParse {
  const trimmed = value.trim();
  if (normalize(trimmed) === 'sem data') return { ok: false, text: REMINDER_REPLIES.noNoDate };
  const space = trimmed.search(/\s/);
  const key = normalizeWord(space === -1 ? trimmed : trimmed.slice(0, space));
  const rest = space === -1 ? '' : trimmed.slice(space).trim();

  if (key === 'titulo' || key === 'nome') {
    if (rest.length < REMINDER_TITLE_MIN) return { ok: false, text: REMINDER_REPLIES.titleShort };
    if (rest.length > REMINDER_TITLE_MAX) return { ok: false, text: REMINDER_REPLIES.titleLong };
    return { ok: true, field: 'title', text: rest };
  }
  if (key === 'data' || key === 'para' || key === 'prazo') {
    const date = parseDateToken(rest, today);
    if (date === null) return { ok: false, text: REMINDER_REPLIES.changeNotUnderstoodReminder };
    if (date.kind === 'INVALID') return { ok: false, text: REMINDER_REPLIES.dateInvalid };
    if (date.ymd < today) return { ok: false, text: REMINDER_REPLIES.pastDate };
    return { ok: true, field: 'remindAt', ymd: date.ymd };
  }
  return { ok: false, text: REMINDER_REPLIES.changeNotUnderstoodReminder };
}

/** Prévia neutra (padrão D8 da 12.2) do lembrete novo: nome e quando, sem tom. */
export function reminderDraftText(draft: { title: string | null; ymd: string }, today: string): string {
  const described = draft.title === null ? 'a informar' : `${draft.title} · ${reminderDateLabel(draft.ymd, today)}`;
  return [`Criar lembrete: ${described}.`, REMINDER_REPLIES.createConfirm].join('\n');
}

export function isReminderDraft(draft: unknown): draft is { kind: 'REMINDER' } {
  return (draft as { kind?: string } | null)?.kind === 'REMINDER';
}

export function isReminderChangeDraft(draft: unknown): draft is ReminderChangeDraft {
  return (draft as { kind?: string } | null)?.kind === 'REMINDER_CHANGE';
}

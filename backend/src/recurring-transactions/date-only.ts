import { utcDate } from './recurrence.util';

/** '2026-10-05' ou '2026-10-05T...' -> meia-noite UTC daquele dia. */
export function parseDateOnly(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return utcDate(year, month - 1, day);
}

/** Data-só UTC como 'AAAA-MM-DD'. */
export function toYmd(date: Date) {
  return date.toISOString().slice(0, 10);
}

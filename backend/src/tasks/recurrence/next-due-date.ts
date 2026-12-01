type Unit = 'd' | 'w' | 'm' | 'y';
type Interval = [unit: Unit, amount: number];

const NAMED_INTERVALS = new Map<string, Interval>([
  ['daily', ['d', 1]],
  ['weekly', ['w', 1]],
  ['biweekly', ['w', 2]],
  ['monthly', ['m', 1]],
  ['quarterly', ['m', 3]],
  ['yearly', ['y', 1]],
]);
const NUMERIC_INTERVAL = /^(\d+)(d|w|m|y)$/;
const FALLBACK_INTERVAL: Interval = ['w', 1];

function parseInterval(rule: string): Interval {
  const normalized = rule.trim().toLowerCase();
  const named = NAMED_INTERVALS.get(normalized);
  if (named) return named;

  const match = normalized.match(NUMERIC_INTERVAL);
  if (!match) return FALLBACK_INTERVAL;
  return [match[2] as Unit, parseInt(match[1], 10)];
}

function shift(base: Date, [unit, amount]: Interval) {
  if (unit === 'd') base.setDate(base.getDate() + amount);
  else if (unit === 'w') base.setDate(base.getDate() + amount * 7);
  else if (unit === 'm') base.setMonth(base.getMonth() + amount);
  else base.setFullYear(base.getFullYear() + amount);
}

export function computeNextDueDate(from: Date, rule: string): Date {
  const base = new Date(from);
  shift(base, parseInterval(rule));
  return base;
}

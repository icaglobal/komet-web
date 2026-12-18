/**
 * A STAMP's time as Komet desktop shows it. Tinkar marks the starter data's versions with a time
 * before any calendar (premundane, Long.MIN_VALUE + 1) and versions not yet committed with
 * Long.MAX_VALUE; the service formats both as dates hundreds of millions of years away.
 */

/** The largest time JavaScript's Date can hold; anything beyond it is one of Tinkar's markers. */
const DATE_LIMIT = 8.64e15;

export function stampTime(time: number | null | undefined, formatted?: string | null): string {
  if (time != null && time < -DATE_LIMIT) return 'Pre-inception';
  if (time != null && time > DATE_LIMIT) return 'Uncommitted';
  if (formatted) return formatted;
  if (time != null) return new Date(time).toLocaleString();
  return '—';
}

/** Just the day, for compact notes such as "Added 2025-08-13". */
export function stampDay(time: number | null | undefined, formatted?: string | null): string {
  const text = stampTime(time, formatted);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : text;
}

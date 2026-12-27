export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const parts = (iso: string) => iso.slice(0, 10).split('-').map(Number);

/** "2026-12-21" to "December 21, 2026", with no time zone surprises. */
export function longDate(iso: string) { const [y, m, d] = parts(iso); return `${MONTHS[m - 1]} ${d}, ${y}`; }
export function monthYear(iso: string) { const [y, m] = parts(iso); return `${MONTHS[m - 1].slice(0, 3)} ${y}`; }
export function monthDay(iso: string) { const [, m, d] = parts(iso); return `${MONTHS[m - 1]} ${d}`; }

export function dateRange(start: string, end: string) {
  const [y1, m1, d1] = parts(start), [y2, m2, d2] = parts(end);
  if (y1 !== y2) return `${longDate(start)} to ${longDate(end)}`;
  return `${MONTHS[m1 - 1]} ${d1} to ${m1 === m2 ? '' : MONTHS[m2 - 1] + ' '}${d2}`;
}

export const dayNumber = (iso: string) => { const [y, m, d] = parts(iso); return Date.UTC(y, m - 1, d) / 864e5; };

export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function daysAgo(iso: string, today = localToday()) {
  const days = dayNumber(today) - dayNumber(iso);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days} days ago` : monthDay(iso);
}

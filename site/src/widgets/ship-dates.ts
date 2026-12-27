import { dayNumber } from '../dates';

export type Trip = { ship: string; code: string; name: string; start: string; end: string; dives: boolean; url: string };

export const isNow = (trip: Trip, today: string) => trip.start <= today && today <= trip.end;
export const upcoming = (trips: Trip[], today: string) => trips.filter((trip) => trip.start > today).sort((a, b) => a.start.localeCompare(b.start));

/** What a ship is doing: diving now, at sea without dives, or in port. */
export function status(trips: Trip[], today: string) {
  const now = trips.filter((trip) => isNow(trip, today)), current = now.find((trip) => trip.dives) ?? now[0];
  if (current) return { kind: current.dives ? 'diving' as const : 'at-sea' as const, trip: current, day: dayNumber(today) - dayNumber(current.start) + 1, days: dayNumber(current.end) - dayNumber(current.start) + 1 };
  const next = upcoming(trips, today)[0];
  return next ? { kind: 'soon' as const, trip: next, wait: dayNumber(next.start) - dayNumber(today) } : { kind: 'in-port' as const };
}

/** Weeks of a month as day numbers, with 0 for blanks, starting on Sunday. */
export function monthGrid(year: number, month: number) {
  const lead = new Date(Date.UTC(year, month, 1)).getUTCDay(), days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i >= lead && i < lead + days ? i - lead + 1 : 0);
}

// Gli istanti dello snapshot sono già nell'ora locale della sede: si leggono come se
// fossero UTC, così la differenza tra due istanti è sempre quella dell'orologio
// della sede. (Nelle due notti del cambio d'ora un turno risulta lungo un'ora in più
// o in meno: lo stesso calcolo che fa oggi la schermata Ore.)

const MINUTE_MS = 60_000;

/** "2026-12-15T18:00:00" → minuti. */
export function minutesOf(instant: string): number {
  return Date.parse(`${instant}Z`) / MINUTE_MS;
}

/** "2026-12-15" → minuti a mezzanotte di quel giorno. */
export function dayStart(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / MINUTE_MS;
}

export interface Interval {
  start: number;
  end: number;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Minuti di riposo tra due intervalli che non si sovrappongono. */
export function gapBetween(a: Interval, b: Interval): number {
  return a.end <= b.start ? b.start - a.end : a.start - b.end;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

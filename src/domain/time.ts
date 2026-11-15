import type { LocalDate, LocalTime, UtcInstant } from './types';

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The wall-clock date and time of an instant in an IANA time zone. */
export function toLocal(instant: UtcInstant | Date, timeZone: string): { date: LocalDate; time: LocalTime } {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(instant))) parts[p.type] = p.value;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** The local date in `timeZone` at the instant `now`. */
export function localDateIn(timeZone: string, now: Date): LocalDate {
  return toLocal(now, timeZone).date;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: LocalDate): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/**
 * The UTC instant at which the wall clock in `timeZone` reads `local`
 * (`YYYY-MM-DDTHH:MM`). In a DST gap or overlap the result is one of the
 * nearest candidates.
 */
export function localToUtc(local: string, timeZone: string): UtcInstant {
  const wall = Date.parse(`${local}:00Z`);
  if (Number.isNaN(wall)) throw new Error(`not a local time: ${JSON.stringify(local)}`);
  let guess = wall;
  // The zone's offset at the guess; two rounds settle any offset change in between.
  for (let i = 0; i < 2; i++) {
    const shown = toLocal(new Date(guess), timeZone);
    guess += wall - Date.parse(`${shown.date}T${shown.time}:00Z`);
  }
  return `${new Date(guess).toISOString().slice(0, 16)}:00Z`;
}

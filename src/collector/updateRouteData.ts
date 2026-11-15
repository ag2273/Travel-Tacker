import { localDateIn } from '../domain';
import { addDays, toLocal } from '../domain/time';
import type { LocalDate, LocalTime, Observation, RouteData } from '../domain';

/** Observations of operation days older than this many days before today are dropped. */
export const KEEP_DAYS = 40;

/**
 * A departures window that one fetch listed completely: every route flight
 * departing `date` between `from` (inclusive) and `to` (exclusive), origin local.
 */
export interface Coverage {
  date: LocalDate;
  from: LocalTime;
  to: LocalTime;
  source: string;
}

/** What one collector run fetched for one route. */
export interface Fetched {
  observations: Observation[];
  /** Present when `observations` are the complete schedule of a window. */
  coverage?: Coverage;
}

/** Two observations with the same key are one fetch repeated: the newer replaces the older. */
function dedupeKey(o: Observation): string {
  return `${o.flightNumber}|${o.scheduledDate}|${o.source}|${o.observedAt.slice(0, 10)}`;
}

function byDateThenFlight(a: Observation, b: Observation): number {
  return (
    a.scheduledDate.localeCompare(b.scheduledDate) ||
    a.flightNumber.localeCompare(b.flightNumber) ||
    a.observedAt.localeCompare(b.observedAt)
  );
}

/**
 * Known flights that a complete window did not list: each one whose latest known
 * scheduled departure falls inside the window is recorded as not operating that
 * day. A flight usually departing outside the window, or with no known time, is
 * left alone, since its absence from the window says nothing.
 */
function notOperating(prev: RouteData, fetched: Fetched, coverage: Coverage, now: Date): Observation[] {
  const listed = new Set(fetched.observations.filter((o) => o.scheduledDate === coverage.date).map((o) => o.flightNumber));
  const usual = new Map<string, Observation>();
  for (const o of [...prev.observations].sort(byDateThenFlight)) if (o.scheduledDepartureUtc) usual.set(o.flightNumber, o);
  const out: Observation[] = [];
  for (const [flightNumber, firstSeen] of Object.entries(prev.firstSeen)) {
    if (listed.has(flightNumber) || firstSeen > coverage.date) continue;
    const departure = usual.get(flightNumber)?.scheduledDepartureUtc;
    if (!departure) continue;
    const time = toLocal(departure, prev.originTimeZone).time;
    if (time < coverage.from || time >= coverage.to) continue;
    out.push({ flightNumber, scheduledDate: coverage.date, notOperating: true, source: coverage.source, observedAt: now.toISOString() });
  }
  return out;
}

/**
 * Folds one run's observations into a route's persisted data: records flights
 * seen for the first time (first seen = today, origin local), adds "not
 * operating" for known flights a complete window left out, replaces an
 * observation repeated on the same UTC day, and drops operation days older than
 * {@link KEEP_DAYS}.
 */
export function updateRouteData(prev: RouteData, fetched: Fetched, now: Date): RouteData {
  const today = localDateIn(prev.originTimeZone, now);
  if (fetched.coverage) fetched = { observations: [...fetched.observations, ...notOperating(prev, fetched, fetched.coverage, now)] };
  const firstSeen = { ...prev.firstSeen };
  for (const o of fetched.observations) if (!o.notOperating && !(o.flightNumber in firstSeen)) firstSeen[o.flightNumber] = today;

  const replaced = new Set(fetched.observations.map(dedupeKey));
  const oldest = addDays(today, -KEEP_DAYS);
  const observations = [...prev.observations.filter((o) => !replaced.has(dedupeKey(o))), ...fetched.observations]
    .filter((o) => o.scheduledDate >= oldest)
    .sort(byDateThenFlight);
  return { ...prev, firstSeen, observations };
}

import { localToUtc } from '../domain/time';
import type { ElsewhereFact, LocalTime, Observation, UtcInstant } from '../domain';

/**
 * AviationStack `/v1/flights` (free plan: 100 requests a month): real-time and
 * recent flights between two airports, about the last two days, with actual
 * and runway times. Our source of runway takeoff.
 *
 * Quirk: every timestamp, e.g. `2026-11-14T11:14:00+00:00`, is the wall-clock
 * time at that end's airport (departure times in `departure.timezone`, arrival
 * times in `arrival.timezone`) with a fake `+00:00` offset.
 */

export const SOURCE = 'aviationstack';

interface End {
  iata?: string | null;
  timezone?: string | null;
  scheduled?: string | null;
  actual?: string | null;
  actual_runway?: string | null;
}
interface AsFlight {
  flight_date?: string;
  flight_status?: string;
  departure?: End;
  arrival?: End;
  flight?: { iata?: string | null; codeshared?: unknown };
}

export interface FlightsQuery {
  /** When the response was fetched. */
  observedAt: UtcInstant;
}

/** A fake-UTC AviationStack timestamp as the real instant, read as wall-clock time in `timeZone`. */
function realUtc(stamp: string | null | undefined, timeZone: string | null | undefined): UtcInstant | undefined {
  if (!stamp) return undefined;
  if (!timeZone) throw new Error('AviationStack: time without a time zone');
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(stamp);
  if (!m) throw new Error(`AviationStack: unexpected time ${JSON.stringify(stamp)}`);
  return localToUtc(m[1]!, timeZone);
}

/**
 * One response's operator flights (codeshares skipped) as observations keyed by
 * `flight_date`, the scheduled local date at the origin. Throws when the
 * response reports an error or has no flight list.
 */
export function parseFlights(json: unknown, q: FlightsQuery): Observation[] {
  const body = json as { error?: unknown; data?: unknown } | null;
  if (body?.error) throw new Error(`AviationStack: ${errorText(body.error)}`);
  if (!Array.isArray(body?.data)) throw new Error('AviationStack: response has no flights');
  const out: Observation[] = [];
  for (const f of body.data as AsFlight[]) {
    if (f.flight?.codeshared) continue;
    const number = f.flight?.iata;
    if (!number || !f.flight_date) continue;
    const dep = f.departure ?? {};
    const o: Observation = {
      flightNumber: number.replace(/\s+/g, '').toUpperCase(),
      scheduledDate: f.flight_date,
      source: SOURCE,
      observedAt: q.observedAt,
    };
    const scheduled = realUtc(dep.scheduled, dep.timezone);
    if (scheduled) o.scheduledDepartureUtc = scheduled;
    const takeoff = realUtc(dep.actual_runway ?? dep.actual, dep.timezone);
    if (takeoff) o.runwayTakeoffUtc = takeoff;
    const status = f.flight_status;
    if (status === 'diverted') {
      // Where it went and whether it later reached the destination are not given.
      o.diverted = true;
    } else {
      const arr = f.arrival ?? {};
      const landed = realUtc(arr.actual_runway ?? arr.actual, arr.timezone);
      if (status === 'landed' || landed) o.arrived = true;
      if (landed) o.landedUtc = landed;
    }
    if (status === 'cancelled') o.cancelled = true;
    out.push(o);
  }
  return out;
}

/** One flight's check: one `flight_iata` request, classified against the route it is listed on. */
export interface FlightCheckQuery {
  flightNumber: string;
  origin: string;
  destination: string;
  observedAt: UtcInstant;
}

export interface FlightCheckResult {
  /** Rows on the route itself (both ends match), as ordinary actuals observations. */
  onRoute: Observation[];
  /** Present when any row has another departure or arrival airport. */
  elsewhere?: ElsewhereFact;
}

/** `HH:MM` of a fake-UTC stamp, which is already wall-clock time at that end. */
function wallTime(stamp: string | null | undefined): LocalTime | undefined {
  return stamp ? /T(\d{2}:\d{2})/.exec(stamp)?.[1] : undefined;
}

const iataOf = (end: End | undefined) => (end?.iata ?? '').toUpperCase();

/**
 * One `/v1/flights?flight_iata=…` response for a route flight never seen taking
 * off: rows of that flight number (codeshares skipped) whose both ends match
 * the route become observations; rows with another airport at either end
 * become one "flies elsewhere" fact, taken from the latest such day (and its
 * latest day with a runway takeoff). No rows: neither. Throws like
 * {@link parseFlights}.
 */
export function parseFlightCheck(json: unknown, q: FlightCheckQuery): FlightCheckResult {
  const body = json as { error?: unknown; data?: unknown } | null;
  if (body?.error) throw new Error(`AviationStack: ${errorText(body.error)}`);
  if (!Array.isArray(body?.data)) throw new Error('AviationStack: response has no flights');
  const rows = (body.data as AsFlight[]).filter(
    (f) => !f.flight?.codeshared && f.flight_date && f.flight?.iata?.replace(/\s+/g, '').toUpperCase() === q.flightNumber,
  );
  const onRoute = rows.filter((f) => iataOf(f.departure) === q.origin && iataOf(f.arrival) === q.destination);
  const result: FlightCheckResult = { onRoute: parseFlights({ data: onRoute }, { observedAt: q.observedAt }) };
  const away = rows.filter((f) => !onRoute.includes(f)).sort((a, b) => b.flight_date!.localeCompare(a.flight_date!));
  const latest = away[0];
  if (!latest) return result;
  const elsewhere: ElsewhereFact = { depIata: iataOf(latest.departure), arrIata: iataOf(latest.arrival), observedDate: latest.flight_date! };
  for (const f of away) {
    const runway = wallTime(f.departure?.actual_runway ?? f.departure?.actual);
    const scheduled = wallTime(f.departure?.scheduled);
    if (runway && scheduled) {
      elsewhere.lastTakeoff = { date: f.flight_date!, scheduled, runway };
      break;
    }
  }
  result.elsewhere = elsewhere;
  return result;
}

function errorText(error: unknown): string {
  const e = error as { code?: unknown; message?: unknown };
  return typeof e === 'object' && e ? [e.code, e.message].filter(Boolean).map(String).join(': ') || 'error' : String(error);
}

/**
 * One `/v1/flights` request (one of the month's 100) for one flight number,
 * whatever its route; the raw response. Throws like {@link fetchFlights}.
 */
export async function fetchFlight(q: { flightIata: string; apiKey: string }): Promise<unknown> {
  return request(new URLSearchParams({ access_key: q.apiKey, flight_iata: q.flightIata, limit: '100' }));
}

/**
 * One `/v1/flights` request (one of the month's 100) for flights from
 * `depIata` to `arrIata`; the raw response. Throws on a non-2xx answer or an
 * error in the body. Never reports the URL: it carries the API key.
 */
export async function fetchFlights(q: { depIata: string; arrIata: string; apiKey: string }): Promise<unknown> {
  return request(new URLSearchParams({ access_key: q.apiKey, dep_iata: q.depIata, arr_iata: q.arrIata, limit: '100' }));
}

/** Never reports the URL: it carries the API key. */
async function request(params: URLSearchParams): Promise<unknown> {
  const res = await fetch(`https://api.aviationstack.com/v1/flights?${params}`);
  const json = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok) throw new Error(`AviationStack: HTTP ${res.status}${json.error ? `, ${errorText(json.error)}` : ''}`);
  if (json.error) throw new Error(`AviationStack: ${errorText(json.error)}`);
  return json;
}

import { localToUtc } from '../domain/time';
import type { Observation, UtcInstant } from '../domain';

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

function errorText(error: unknown): string {
  const e = error as { code?: unknown; message?: unknown };
  return typeof e === 'object' && e ? [e.code, e.message].filter(Boolean).map(String).join(': ') || 'error' : String(error);
}

/**
 * One `/v1/flights` request (one of the month's 100) for flights from
 * `depIata` to `arrIata`; the raw response. Throws on a non-2xx answer or an
 * error in the body. Never reports the URL: it carries the API key.
 */
export async function fetchFlights(q: { depIata: string; arrIata: string; apiKey: string }): Promise<unknown> {
  const params = new URLSearchParams({ access_key: q.apiKey, dep_iata: q.depIata, arr_iata: q.arrIata, limit: '100' });
  const res = await fetch(`https://api.aviationstack.com/v1/flights?${params}`);
  const json = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok) throw new Error(`AviationStack: HTTP ${res.status}${json.error ? `, ${errorText(json.error)}` : ''}`);
  if (json.error) throw new Error(`AviationStack: ${errorText(json.error)}`);
  return json;
}

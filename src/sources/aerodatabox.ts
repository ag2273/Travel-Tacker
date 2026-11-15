import type { Observation, UtcInstant } from '../domain';

/**
 * AeroDataBox (RapidAPI) airport departures board (FIDS).
 *
 * For HECA and OERK the free data is schedule-only: every flight is "Unknown"
 * or "Expected" with `quality: ["Basic"]` and only `scheduledTime`. So this
 * source tells us which flights are scheduled on a date and when; actual runway
 * takeoff must come from another source.
 */

export const SOURCE = 'aerodatabox';
const HOST = 'aerodatabox.p.rapidapi.com';
/** API units one FIDS call costs. */
export const FIDS_COST = 2;

interface FidsFlight {
  number?: string;
  status?: string;
  isCargo?: boolean;
  codeshareStatus?: string;
  departure?: { scheduledTime?: { utc?: string; local?: string } };
  arrival?: { airport?: { icao?: string } };
  airline?: { name?: string };
}

export interface FidsQuery {
  originIcao: string;
  destIcao: string;
  /** When the response was fetched. */
  observedAt: UtcInstant;
}

/** `2026-11-14 08:35Z` → `2026-11-14T08:35:00Z`. */
function isoUtc(adb: string): UtcInstant {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})Z$/.exec(adb);
  if (!m) throw new Error(`AeroDataBox: unexpected UTC time ${JSON.stringify(adb)}`);
  return `${m[1]}T${m[2]}:00Z`;
}

/**
 * The route's departures in one FIDS response, as schedule observations:
 * flights from `originIcao` landing at `destIcao`, operator flights only (no
 * codeshares, no cargo). Throws when the response is not a non-empty
 * departures list.
 */
export function parseFidsDepartures(json: unknown, q: FidsQuery): Observation[] {
  const departures = (json as { departures?: unknown } | null)?.departures;
  // An airport this busy never has an empty 12-hour board: treat one as a failed fetch.
  if (!Array.isArray(departures) || departures.length === 0) throw new Error(`AeroDataBox: no departures for ${q.originIcao}`);
  const out: Observation[] = [];
  for (const f of departures as FidsFlight[]) {
    if (f.arrival?.airport?.icao !== q.destIcao) continue;
    if (f.isCargo || f.codeshareStatus === 'IsCodeshared') continue;
    const sched = f.departure?.scheduledTime;
    if (!f.number || !sched?.utc || !sched.local) continue;
    const o: Observation = {
      flightNumber: f.number.replace(/\s+/g, '').toUpperCase(),
      // The local wall-clock date at the origin is the operation day.
      scheduledDate: sched.local.slice(0, 10),
      scheduledDepartureUtc: isoUtc(sched.utc),
      source: SOURCE,
      observedAt: q.observedAt,
    };
    if (f.airline?.name) o.airlineName = f.airline.name;
    if (f.status === 'Canceled') o.cancelled = true;
    out.push(o);
  }
  return out;
}

export interface FidsRequest {
  icao: string;
  /** Origin-local `YYYY-MM-DDTHH:mm`; the window may span at most 12 hours. */
  fromLocal: string;
  toLocal: string;
  apiKey: string;
}

export interface FidsResponse {
  json: unknown;
  /** From `x-ratelimit-api-units-remaining`, when the API sent it. */
  unitsRemaining?: number;
}

/** One FIDS call (costs {@link FIDS_COST} units). Throws on any non-2xx answer. */
export async function fetchFids(r: FidsRequest): Promise<FidsResponse> {
  const params = new URLSearchParams({
    withLeg: 'true',
    direction: 'Departure',
    withCancelled: 'true',
    withCodeshared: 'false',
    withCargo: 'false',
    withPrivate: 'false',
    withLocation: 'false',
  });
  const url = `https://${HOST}/flights/airports/icao/${r.icao}/${r.fromLocal}/${r.toLocal}?${params}`;
  const res = await fetch(url, { headers: { 'X-RapidAPI-Key': r.apiKey, 'X-RapidAPI-Host': HOST } });
  if (!res.ok) throw new Error(`AeroDataBox ${r.icao}: HTTP ${res.status}`);
  const json: unknown = await res.json();
  const remaining = Number(res.headers.get('x-ratelimit-api-units-remaining') ?? NaN);
  return Number.isFinite(remaining) ? { json, unitsRemaining: remaining } : { json };
}

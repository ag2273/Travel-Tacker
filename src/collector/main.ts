/**
 * The collector: `npm run collect [-- --fixtures <dir>] [--now <ISO instant>] [--with-fares] [--with-actuals]`.
 *
 * Each run fetches, for both routes, the origin airport's departures board for
 * tomorrow (origin local), folds the route flights into `public/data/snapshot.json`
 * and counts the API units in `data/usage.json`. A failed schedule fetch for one
 * route does not stop the other route: whatever the run collected is still
 * written (snapshot, usage and run log), and the process then exits non-zero
 * so the failure is noticed. The workflow commits the files after a failure too.
 *
 * With `--with-fares` (the 19:00Z run) it also runs one SerpApi search per route for
 * the lowest nonstop fares; a failed search warns and keeps the previous fares.
 *
 * With `--with-actuals` (the 22:30Z run, 00:30 Cairo, when the previous day is
 * complete) it also makes one AviationStack request per route for runway
 * takeoff, landing and cancellation of about the last two days. These are
 * observations with no coverage, folded in by the same `updateRouteData`, so
 * they never mark a flight not operating. A failed request warns and never
 * fails the schedule.
 *
 * The same run then checks, by flight number, up to 6 route flights never
 * observed taking off (each every 7 to 30 days), to learn whether they really
 * fly to or from another airport (`flightChecks.ts`). Each check is one more
 * AviationStack request, skipped once the month's count would pass 95; about 16
 * more requests a month with today's never-observed flights.
 *
 * With `--only-missing` (the spare scheduled runs) each part is skipped for a
 * route when `data/runs.json` says an earlier run already did it for the same
 * date, so a late or dropped GitHub Actions run is made up for without spending
 * quota twice (`runs.ts`).
 */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localDateIn } from '../domain';
import { addDays } from '../domain/time';
import type { AirportCode, LocalTime, RouteData, RouteId } from '../domain';
import type { Snapshot } from '../snapshot';
import { fetchFares, parseLowestFares } from '../sources/serpapi';
import { fetchFlight, fetchFlights, parseFlightCheck, parseFlights } from '../sources/aviationstack';
import { FIDS_COST, SOURCE, fetchFids, parseFidsDepartures } from '../sources/aerodatabox';
import type { FidsResponse } from '../sources/aerodatabox';
import { mayCheckFlight, mayFetchActuals, maySearch, mayCall, spend, spendActuals, spendSearch } from './budget';
import type { Usage } from './budget';
import { applyFlightCheck, planFlightChecks } from './flightChecks';
import { isDone, markDone } from './runs';
import type { RunLog, RunPart } from './runs';
import { updateRouteData } from './updateRouteData';

const SNAPSHOT_PATH = 'public/data/snapshot.json';
/** Not under `public/`: never deployed. */
const USAGE_PATH = 'data/usage.json';
/** Not under `public/` either: what each route's last run did, for `--only-missing`. */
const RUNS_PATH = 'data/runs.json';
/** AeroDataBox allows 1 request/s; keep a margin. */
const CALL_SPACING_MS = 1500;

interface RouteConfig {
  id: RouteId;
  origin: AirportCode;
  destination: AirportCode;
  originTimeZone: string;
  originIcao: string;
  destIcao: string;
  /** Origin-local departures window fetched each run (at most 12 hours), covering all the route's flights. */
  window: { from: LocalTime; to: LocalTime };
}

export const ROUTES: RouteConfig[] = [
  {
    id: 'CAI-RUH',
    origin: 'CAI',
    destination: 'RUH',
    originTimeZone: 'Africa/Cairo',
    originIcao: 'HECA',
    destIcao: 'OERK',
    window: { from: '08:00', to: '20:00' },
  },
  {
    id: 'RUH-CAI',
    origin: 'RUH',
    destination: 'CAI',
    originTimeZone: 'Asia/Riyadh',
    originIcao: 'OERK',
    destIcao: 'HECA',
    window: { from: '06:00', to: '18:00' },
  },
];

/** Fetches one airport's departures between two origin-local `YYYY-MM-DDTHH:mm` times. */
type Fids = (icao: string, fromLocal: string, toLocal: string) => Promise<FidsResponse>;

function liveFids(apiKey: string): Fids {
  let last = 0;
  return async (icao, fromLocal, toLocal) => {
    const wait = last + CALL_SPACING_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await fetchFids({ icao, fromLocal, toLocal, apiKey });
    } finally {
      last = Date.now();
    }
  };
}

/** Dry run: answers from recorded responses `adb-<icao>-*.json` whose flights fall on the requested date. */
function fixtureFids(dir: string): Fids {
  return async (icao, fromLocal) => {
    const date = fromLocal.slice(0, 10);
    const prefix = `adb-${icao.toLowerCase()}-`;
    for (const name of (await readdir(dir)).filter((n) => n.startsWith(prefix) && n.endsWith('.json')).sort()) {
      const json = JSON.parse(await readFile(join(dir, name), 'utf8')) as { departures?: { departure?: { scheduledTime?: { local?: string } } }[] };
      if (json.departures?.[0]?.departure?.scheduledTime?.local?.startsWith(date)) return { json };
    }
    throw new Error(`no fixture for ${icao} on ${date} in ${dir}`);
  };
}

/** One fares search for a route and date; the raw SerpApi response. */
type FaresSearch = (route: RouteId, travelDate: string) => Promise<unknown>;

/** Dry run: answers from `serp-<origin>-<destination>.json`; a route with no such file has no fares. */
function fixtureFares(dir: string): FaresSearch {
  return async (route) => {
    const name = `serp-${route.toLowerCase()}.json`;
    try {
      return JSON.parse(await readFile(join(dir, name), 'utf8')) as unknown;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`no fixture ${name} in ${dir}`);
      throw e;
    }
  };
}

/** One AviationStack request for a route's recent flights; the raw response. */
type ActualsFetch = (route: RouteConfig) => Promise<unknown>;

/** Dry run: answers from `as-<origin>-<destination>.json`. */
function fixtureActuals(dir: string): ActualsFetch {
  return async (c) => {
    const name = `as-${c.id.toLowerCase()}.json`;
    try {
      return JSON.parse(await readFile(join(dir, name), 'utf8')) as unknown;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`no fixture ${name} in ${dir}`);
      throw e;
    }
  };
}

/** One AviationStack request for one flight number; the raw response. */
type FlightFetch = (flightNumber: string) => Promise<unknown>;

/** Dry run: answers from `as-flight-<flight number>.json`. */
function fixtureFlight(dir: string): FlightFetch {
  return async (flightNumber) => {
    const name = `as-flight-${flightNumber.toLowerCase()}.json`;
    try {
      return JSON.parse(await readFile(join(dir, name), 'utf8')) as unknown;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`no fixture ${name} in ${dir}`);
      throw e;
    }
  };
}

function emptyRoute(c: RouteConfig): RouteData {
  return { id: c.id, origin: c.origin, destination: c.destination, originTimeZone: c.originTimeZone, firstSeen: {}, observations: [] };
}

async function readJson<T>(path: string, fallback?: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (e) {
    if (fallback !== undefined && (e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw e;
  }
}

/** Writes beside the target then renames, so a reader never sees a half-written file. */
async function writeAtomic(path: string, data: unknown, indent: number): Promise<void> {
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, `${JSON.stringify(data, null, indent)}\n`);
  await rename(tmp, path);
}

function parseArgs(argv: string[]): { fixtures?: string; now: Date; withFares: boolean; withActuals: boolean; onlyMissing: boolean } {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const now = new Date(value('--now') ?? Date.now());
  if (Number.isNaN(now.getTime())) throw new Error('--now must be an ISO instant');
  const fixtures = value('--fixtures');
  const withFares = argv.includes('--with-fares');
  const withActuals = argv.includes('--with-actuals');
  const onlyMissing = argv.includes('--only-missing');
  return fixtures ? { fixtures, now, withFares, withActuals, onlyMissing } : { now, withFares, withActuals, onlyMissing };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const now = args.now;
  let fids: Fids;
  if (args.fixtures) fids = fixtureFids(args.fixtures);
  else {
    const apiKey = process.env.RAPIDAPI_API_KEY;
    if (!apiKey) throw new Error('RAPIDAPI_API_KEY is not set');
    fids = liveFids(apiKey);
  }

  const snapshot = await readJson<Snapshot>(SNAPSHOT_PATH);
  if (snapshot.schemaVersion !== 2) throw new Error(`unsupported snapshot schemaVersion ${String(snapshot.schemaVersion)}`);
  let usage = await readJson<Usage>(USAGE_PATH, { month: now.toISOString().slice(0, 7), aerodatabox: { units: 0 } });
  let runs = await readJson<RunLog>(RUNS_PATH, {});
  /** With `--only-missing`, whether an earlier run already did this part for the route and date. */
  const alreadyDone = (part: RunPart, id: RouteId, on: string): boolean => {
    if (!args.onlyMissing || !isDone(runs, part, id, on)) return false;
    console.log(`${id} ${on}: ${part} already collected, skipped`);
    return true;
  };

  let search: FaresSearch | undefined;
  if (args.withFares) {
    if (args.fixtures) search = fixtureFares(args.fixtures);
    else if (process.env.SERP_API_KEY) {
      const apiKey = process.env.SERP_API_KEY;
      search = (route, travelDate) => fetchFares({ route, travelDate, apiKey });
    } else console.warn('fares skipped: SERP_API_KEY is not set');
  }

  let actuals: ActualsFetch | undefined;
  let flight: FlightFetch | undefined;
  if (args.withActuals) {
    if (args.fixtures) {
      actuals = fixtureActuals(args.fixtures);
      flight = fixtureFlight(args.fixtures);
    } else if (process.env.AVIATIONSTACK_API_KEY) {
      const apiKey = process.env.AVIATIONSTACK_API_KEY;
      actuals = (c) => fetchFlights({ depIata: c.origin, arrIata: c.destination, apiKey });
      flight = (flightIata) => fetchFlight({ flightIata, apiKey });
    } else console.warn('actuals skipped: AVIATIONSTACK_API_KEY is not set');
  }

  let apiUnitsRemaining: number | undefined;
  let fetched = 0;
  let faresSearched = 0;
  let actualsFetched = 0;
  /** Schedule fetches that failed: reported, and the run exits non-zero, once everything collected is written. */
  const failures: string[] = [];
  const routes: RouteData[] = [];
  for (const c of ROUTES) {
    let route = snapshot.routes.find((r) => r.id === c.id) ?? emptyRoute(c);
    const today = localDateIn(c.originTimeZone, now);
    const date = addDays(today, 1);
    if (alreadyDone('schedule', c.id, date)) {
      // Nothing to do: an earlier run fetched tomorrow's schedule.
    } else if (!mayCall(usage, FIDS_COST, now, apiUnitsRemaining)) {
      console.warn(`${c.id}: skipped, AeroDataBox budget reached (${usage.aerodatabox.units} units this month, API remaining ${apiUnitsRemaining ?? '?'})`);
    } else {
      // A failure here fails the run, but only after the other route and the files are done:
      // what was already collected (and the quota it spent) must not be lost.
      try {
        const res = await fids(c.originIcao, `${date}T${c.window.from}`, `${date}T${c.window.to}`);
        usage = spend(usage, FIDS_COST, now);
        apiUnitsRemaining = res.unitsRemaining;
        const observations = parseFidsDepartures(res.json, { originIcao: c.originIcao, destIcao: c.destIcao, observedAt: now.toISOString() });
        route = updateRouteData(route, { observations, coverage: { date, ...c.window, source: SOURCE } }, now);
        fetched++;
        runs = markDone(runs, 'schedule', c.id, date);
        console.log(`${c.id} ${date}: ${observations.length} scheduled flights`);
      } catch (e) {
        const message = `${c.id} ${date}: schedule failed, ${e instanceof Error ? e.message : String(e)}`;
        console.error(message);
        failures.push(message);
      }
    }
    if (search && !alreadyDone('fares', c.id, date)) {
      // Fares are best effort: any failure keeps the previous fares and never fails the schedule.
      if (!maySearch(usage, now)) console.warn(`${c.id}: fares skipped, SerpApi budget reached (${usage.serpapi?.searches ?? 0} searches this month)`);
      else {
        try {
          const json = await search(c.id, date);
          usage = spendSearch(usage, now);
          faresSearched++;
          const fares = parseLowestFares(json, { route: c.id, travelDate: date, observedAt: now.toISOString() });
          route = { ...route, fares };
          runs = markDone(runs, 'fares', c.id, date);
          console.log(`${c.id} ${date}: ${fares.length} airlines with fares`);
        } catch (e) {
          console.warn(`${c.id}: fares skipped, ${e instanceof Error ? e.message : 'search failed'}`);
        }
      }
    }
    if (actuals && !alreadyDone('actuals', c.id, today)) {
      // Actuals are best effort: any failure keeps what is known and never fails the schedule.
      if (!mayFetchActuals(usage, now)) console.warn(`${c.id}: actuals skipped, AviationStack budget reached (${usage.aviationstack?.requests ?? 0} requests this month)`);
      else {
        // Counted when attempted: a failed request may still use one of the month's 100.
        usage = spendActuals(usage, now);
        actualsFetched++;
        try {
          const observations = parseFlights(await actuals(c), { observedAt: now.toISOString() });
          route = updateRouteData(route, { observations }, now);
          runs = markDone(runs, 'actuals', c.id, today);
          console.log(`${c.id}: ${observations.filter((o) => o.runwayTakeoffUtc).length} runway takeoffs over ${new Set(observations.map((o) => o.scheduledDate)).size} days`);
        } catch (e) {
          console.warn(`${c.id}: actuals skipped, ${e instanceof Error ? e.message : 'request failed'}`);
        }
      }
    }
    routes.push(route);
  }
  if (flight) {
    // Per-flight checks are best effort too: a failed one is retried on a later run.
    for (const { route: id, flightNumber } of planFlightChecks(routes, now)) {
      if (!mayCheckFlight(usage, now)) {
        console.warn(`flight checks stopped, AviationStack budget reached (${usage.aviationstack?.requests ?? 0} requests this month)`);
        break;
      }
      const i = routes.findIndex((r) => r.id === id);
      const route = routes[i]!;
      // Counted when attempted, like the route requests.
      usage = spendActuals(usage, now);
      actualsFetched++;
      try {
        const result = parseFlightCheck(await flight(flightNumber), {
          flightNumber,
          origin: route.origin,
          destination: route.destination,
          observedAt: now.toISOString(),
        });
        routes[i] = applyFlightCheck(route, flightNumber, result, now);
        const where = result.elsewhere ? `flies ${result.elsewhere.depIata}→${result.elsewhere.arrIata}` : 'nothing elsewhere';
        console.log(`${id} ${flightNumber}: checked, ${result.onRoute.length} rows on the route, ${where}`);
      } catch (e) {
        console.warn(`${id} ${flightNumber}: check skipped, ${e instanceof Error ? e.message : 'request failed'}`);
      }
    }
  }
  if (fetched === 0 && faresSearched === 0 && actualsFetched === 0) {
    console.warn('nothing fetched; snapshot unchanged');
  } else {
    const next: Snapshot = { schemaVersion: 2, generatedAt: now.toISOString(), routes };
    // Minified: the snapshot is deployed and downloaded by every visitor.
    await writeAtomic(SNAPSHOT_PATH, next, 0);
    await writeAtomic(USAGE_PATH, usage, 2);
    await writeAtomic(RUNS_PATH, runs, 2);
    console.log(`wrote ${SNAPSHOT_PATH}; AeroDataBox ${usage.aerodatabox.units} units in ${usage.month}${usage.serpapi ? `, SerpApi ${usage.serpapi.searches} searches` : ''}${usage.aviationstack ? `, AviationStack ${usage.aviationstack.requests} requests` : ''}${apiUnitsRemaining === undefined ? '' : `, ${apiUnitsRemaining} remaining`}`);
  }
  if (failures.length) throw new Error(`${failures.length} of ${ROUTES.length} schedules failed; everything else collected was written. ${failures.join('; ')}`);
}

main().catch((e: unknown) => {
  console.error(`collect failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});

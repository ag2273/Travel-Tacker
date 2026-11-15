/**
 * The collector: `npm run collect [-- --fixtures <dir>] [--now <ISO instant>] [--with-fares]`.
 *
 * Each run fetches, for both routes, the origin airport's departures board for
 * tomorrow (origin local), folds the route flights into `public/data/snapshot.json`
 * and counts the API units in `data/usage.json`. On any error nothing is written
 * and the process exits non-zero.
 *
 * With `--with-fares` (the 19:00Z run) it also runs one SerpApi search per route for
 * the lowest nonstop fares; a failed search warns and keeps the previous fares.
 *
 * AeroDataBox gives schedules only. A later actual-takeoff source plugs in as
 * one more producer of `Fetched` observations per route (with takeoff/landing
 * facts and no coverage), folded in by the same `updateRouteData`.
 */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localDateIn } from '../domain';
import { addDays } from '../domain/time';
import type { AirportCode, LocalTime, RouteData, RouteId } from '../domain';
import type { Snapshot } from '../snapshot';
import { fetchFares, parseLowestFares } from '../sources/serpapi';
import { FIDS_COST, SOURCE, fetchFids, parseFidsDepartures } from '../sources/aerodatabox';
import type { FidsResponse } from '../sources/aerodatabox';
import { maySearch, mayCall, spend, spendSearch } from './budget';
import type { Usage } from './budget';
import { updateRouteData } from './updateRouteData';

const SNAPSHOT_PATH = 'public/data/snapshot.json';
/** Not under `public/`: never deployed. */
const USAGE_PATH = 'data/usage.json';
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

function parseArgs(argv: string[]): { fixtures?: string; now: Date; withFares: boolean } {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const now = new Date(value('--now') ?? Date.now());
  if (Number.isNaN(now.getTime())) throw new Error('--now must be an ISO instant');
  const fixtures = value('--fixtures');
  const withFares = argv.includes('--with-fares');
  return fixtures ? { fixtures, now, withFares } : { now, withFares };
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

  let search: FaresSearch | undefined;
  if (args.withFares) {
    if (args.fixtures) search = fixtureFares(args.fixtures);
    else if (process.env.SERP_API_KEY) {
      const apiKey = process.env.SERP_API_KEY;
      search = (route, travelDate) => fetchFares({ route, travelDate, apiKey });
    } else console.warn('fares skipped: SERP_API_KEY is not set');
  }

  let apiUnitsRemaining: number | undefined;
  let fetched = 0;
  let faresSearched = 0;
  const routes: RouteData[] = [];
  for (const c of ROUTES) {
    let route = snapshot.routes.find((r) => r.id === c.id) ?? emptyRoute(c);
    const date = addDays(localDateIn(c.originTimeZone, now), 1);
    if (!mayCall(usage, FIDS_COST, now, apiUnitsRemaining)) {
      console.warn(`${c.id}: skipped, AeroDataBox budget reached (${usage.aerodatabox.units} units this month, API remaining ${apiUnitsRemaining ?? '?'})`);
    } else {
      const res = await fids(c.originIcao, `${date}T${c.window.from}`, `${date}T${c.window.to}`);
      usage = spend(usage, FIDS_COST, now);
      apiUnitsRemaining = res.unitsRemaining;
      const observations = parseFidsDepartures(res.json, { originIcao: c.originIcao, destIcao: c.destIcao, observedAt: now.toISOString() });
      route = updateRouteData(route, { observations, coverage: { date, ...c.window, source: SOURCE } }, now);
      fetched++;
      console.log(`${c.id} ${date}: ${observations.length} scheduled flights`);
    }
    if (search) {
      // Fares are best effort: any failure keeps the previous fares and never fails the schedule.
      if (!maySearch(usage, now)) console.warn(`${c.id}: fares skipped, SerpApi budget reached (${usage.serpapi?.searches ?? 0} searches this month)`);
      else {
        try {
          const json = await search(c.id, date);
          usage = spendSearch(usage, now);
          faresSearched++;
          const fares = parseLowestFares(json, { route: c.id, travelDate: date, observedAt: now.toISOString() });
          route = { ...route, fares };
          console.log(`${c.id} ${date}: ${fares.length} airlines with fares`);
        } catch (e) {
          console.warn(`${c.id}: fares skipped, ${e instanceof Error ? e.message : 'search failed'}`);
        }
      }
    }
    routes.push(route);
  }
  if (fetched === 0 && faresSearched === 0) {
    console.warn('nothing fetched; snapshot unchanged');
    return;
  }

  const next: Snapshot = { schemaVersion: 2, generatedAt: now.toISOString(), routes };
  await writeAtomic(SNAPSHOT_PATH, next, 1);
  await writeAtomic(USAGE_PATH, usage, 2);
  console.log(`wrote ${SNAPSHOT_PATH}; AeroDataBox ${usage.aerodatabox.units} units in ${usage.month}${usage.serpapi ? `, SerpApi ${usage.serpapi.searches} searches` : ''}${apiUnitsRemaining === undefined ? '' : `, ${apiUnitsRemaining} remaining`}`);
}

main().catch((e: unknown) => {
  console.error(`collect failed, nothing written: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});

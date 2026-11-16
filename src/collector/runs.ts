import type { RouteId } from '../domain';

/**
 * `data/runs.json`: for each part of a collector run and each route, the last
 * date it was done for. GitHub Actions starts scheduled runs late or not at
 * all, so the workflow schedules spare runs with `--only-missing`; those use
 * this log to skip what an earlier run already did and spend no API quota on it.
 *
 * The date is the one the part is about: tomorrow (origin local) for the
 * schedule and fares, and today (origin local) for actuals.
 */
export type RunPart = 'schedule' | 'fares' | 'actuals';
export type RunLog = Partial<Record<RunPart, Partial<Record<RouteId, string>>>>;

export function isDone(runs: RunLog, part: RunPart, route: RouteId, date: string): boolean {
  return runs[part]?.[route] === date;
}

export function markDone(runs: RunLog, part: RunPart, route: RouteId, date: string): RunLog {
  return { ...runs, [part]: { ...runs[part], [route]: date } };
}

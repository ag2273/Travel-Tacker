/** `data/usage.json`: API units the collector spent, per calendar month (UTC). */
export interface Usage {
  /** `YYYY-MM` */
  month: string;
  aerodatabox: { units: number };
  /** Absent until the first fares search. */
  serpapi?: { searches: number };
  /** Absent until the first AviationStack request. */
  aviationstack?: { requests: number };
}

/** Our own monthly ceiling, below the free plan's 400 units. */
export const MONTHLY_CAP = 360;
/** Our own monthly ceiling for SerpApi searches, below the free plan's 250. */
export const SEARCH_CAP = 200;
/** Our own monthly ceiling for AviationStack requests, below the free plan's 100 (we use 2 a day). */
export const ACTUALS_CAP = 90;
/**
 * Our own monthly ceiling for all AviationStack requests including per-flight
 * checks, below the free plan's 100: a check is skipped if it would go above it.
 */
export const FLIGHT_CHECK_CAP = 95;
/** Stop when the API itself reports fewer units than this left (`x-ratelimit-api-units-remaining`). */
export const MIN_REMAINING = 20;

function monthOf(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** Units spent so far in the month of `now`. */
function spent(usage: Usage, now: Date): number {
  return usage.month === monthOf(now) ? usage.aerodatabox.units : 0;
}

/**
 * Whether a call costing `cost` units may be made now: this month's own count
 * must stay within {@link MONTHLY_CAP}, and the API's last reported remaining
 * units (when known) must be at least {@link MIN_REMAINING}.
 */
export function mayCall(usage: Usage, cost: number, now: Date, apiUnitsRemaining?: number): boolean {
  if (apiUnitsRemaining !== undefined && apiUnitsRemaining < MIN_REMAINING) return false;
  return spent(usage, now) + cost <= MONTHLY_CAP;
}

function spentSearches(usage: Usage, now: Date): number {
  return usage.month === monthOf(now) ? (usage.serpapi?.searches ?? 0) : 0;
}

function spentRequests(usage: Usage, now: Date): number {
  return usage.month === monthOf(now) ? (usage.aviationstack?.requests ?? 0) : 0;
}

/** This month's counts of `usage` as of `now`, plus the given extra spending. */
function counted(usage: Usage, now: Date, extra: { units?: number; searches?: number; requests?: number }): Usage {
  const units = spent(usage, now) + (extra.units ?? 0);
  const searches = spentSearches(usage, now) + (extra.searches ?? 0);
  const requests = spentRequests(usage, now) + (extra.requests ?? 0);
  return {
    month: monthOf(now),
    aerodatabox: { units },
    ...(searches > 0 && { serpapi: { searches } }),
    ...(requests > 0 && { aviationstack: { requests } }),
  };
}

/** `usage` after spending `cost` units now. */
export function spend(usage: Usage, cost: number, now: Date): Usage {
  return counted(usage, now, { units: cost });
}

/** Whether one more SerpApi search stays within {@link SEARCH_CAP} this month. */
export function maySearch(usage: Usage, now: Date): boolean {
  return spentSearches(usage, now) + 1 <= SEARCH_CAP;
}

/** `usage` after one SerpApi search now. */
export function spendSearch(usage: Usage, now: Date): Usage {
  return counted(usage, now, { searches: 1 });
}

/** Whether one more AviationStack request stays within {@link ACTUALS_CAP} this month. */
export function mayFetchActuals(usage: Usage, now: Date): boolean {
  return spentRequests(usage, now) + 1 <= ACTUALS_CAP;
}

/** `usage` after one AviationStack request now. */
export function spendActuals(usage: Usage, now: Date): Usage {
  return counted(usage, now, { requests: 1 });
}

/** Whether one more AviationStack per-flight check stays within {@link FLIGHT_CHECK_CAP} this month; spend it with {@link spendActuals}. */
export function mayCheckFlight(usage: Usage, now: Date): boolean {
  return spentRequests(usage, now) + 1 + routeReserve(now) <= FLIGHT_CHECK_CAP;
}

/**
 * AviationStack requests the daily route queries still need after today this
 * month (2 a day), so that per-flight checks never crowd them out.
 */
function routeReserve(now: Date): number {
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return 2 * (daysInMonth - now.getUTCDate());
}

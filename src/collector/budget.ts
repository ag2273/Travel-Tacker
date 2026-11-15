/** `data/usage.json`: API units the collector spent, per calendar month (UTC). */
export interface Usage {
  /** `YYYY-MM` */
  month: string;
  aerodatabox: { units: number };
}

/** Our own monthly ceiling, below the free plan's 400 units. */
export const MONTHLY_CAP = 360;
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

/** `usage` after spending `cost` units now. */
export function spend(usage: Usage, cost: number, now: Date): Usage {
  return { month: monthOf(now), aerodatabox: { units: spent(usage, now) + cost } };
}

import { buildRouteView, localDateIn } from '../domain';
import { addDays } from '../domain/time';
import type { RouteData, RouteId } from '../domain';
import type { FlightCheckResult } from '../sources/aviationstack';
import { updateRouteData } from './updateRouteData';

/**
 * Per-flight checks (see GLOSSARY: Flight check): on the `--with-actuals` run,
 * a route flight never observed taking off is looked up by its flight number
 * (`/v1/flights?flight_iata=…`) to learn whether it really flies elsewhere.
 * About 4 requests a month per such flight (about 16 more a month for four
 * flights), within `FLIGHT_CHECK_CAP` (budget.ts, 95) of the shared
 * AviationStack count: with about 62 route requests, at most about 33 checks.
 */

/** A flight is re-checked once its last check is at least this many days old (origin local dates). */
export const CHECK_EVERY_DAYS = 7;
/** At most this many flight checks per run, across both routes. */
export const MAX_FLIGHT_CHECKS = 6;

export interface PlannedCheck {
  route: RouteId;
  flightNumber: string;
}

/**
 * The flights to check this run: per route, the history flights with at least
 * one covered day and no observed day (`not-observed` or `elsewhere` only),
 * plus the dormant flights,
 * whose last check is due; never-checked first, then the oldest check, then
 * route and flight order; at most {@link MAX_FLIGHT_CHECKS}.
 */
export function planFlightChecks(routes: RouteData[], now: Date): PlannedCheck[] {
  const due: (PlannedCheck & { checkedAt: string; order: number })[] = [];
  routes.forEach((route, order) => {
    const today = localDateIn(route.originTimeZone, now);
    const view = buildRouteView(route, today);
    // Dormant flights are hidden from the page but still checked, so a takeoff found brings them back.
    for (const flightNumber of [...view.historyFlights, ...view.dormantFlights].sort()) {
      const never =
        view.punctuality[flightNumber]?.observedShare === 0 || flightNumber in view.elsewhere || view.dormantFlights.includes(flightNumber);
      if (!never) continue;
      const checkedAt = route.flightChecks?.[flightNumber]?.checkedAt;
      if (checkedAt && today < addDays(localDateIn(route.originTimeZone, new Date(checkedAt)), CHECK_EVERY_DAYS)) continue;
      due.push({ route: route.id, flightNumber, checkedAt: checkedAt ?? '', order });
    }
  });
  return due
    .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt) || a.order - b.order || a.flightNumber.localeCompare(b.flightNumber))
    .slice(0, MAX_FLIGHT_CHECKS)
    .map(({ route, flightNumber }) => ({ route, flightNumber }));
}

/**
 * Folds one flight check into a route: rows on the route become ordinary
 * actuals observations; rows elsewhere replace the flight's "flies elsewhere"
 * fact (keeping the earlier last takeoff when the new rows have none); no rows
 * only update the check time, keeping any earlier fact.
 */
export function applyFlightCheck(route: RouteData, flightNumber: string, result: FlightCheckResult, now: Date): RouteData {
  const next = result.onRoute.length ? updateRouteData(route, { observations: result.onRoute }, now) : route;
  const prev = route.flightChecks?.[flightNumber]?.elsewhere;
  const found = result.elsewhere;
  const elsewhere = found
    ? { ...found, ...(!found.lastTakeoff && prev?.lastTakeoff && { lastTakeoff: prev.lastTakeoff }) }
    : prev;
  return {
    ...next,
    flightChecks: { ...route.flightChecks, [flightNumber]: { checkedAt: now.toISOString(), ...(elsewhere && { elsewhere }) } },
  };
}

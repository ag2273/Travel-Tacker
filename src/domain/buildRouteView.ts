import { addDays, toLocal, weekday } from './time';
import type {
  AirlineCode,
  FareRow,
  Footnote,
  HistoryCell,
  HistoryWeek,
  LocalDate,
  Observation,
  OperationStatus,
  RouteData,
  RouteView,
  ScheduleRow,
  Streak,
} from './types';

/** Number of operation days (ending yesterday) shown in the history. */
const HISTORY_DAYS = 16;

/** Statuses where both takeoff and arrival are confirmed with no diversion: they extend a streak. */
const DIRECT: ReadonlySet<OperationStatus> = new Set(['confirmed', 'arrived-no-takeoff-time']);

function statusOf(o: Observation | undefined, scheduled: boolean): OperationStatus {
  if (!o) return scheduled ? 'unconfirmed' : 'not-scheduled';
  if (o.diverted) return 'diverted';
  if (o.runwayTakeoffUtc) return o.arrived ? 'confirmed' : 'arrival-pending';
  if (o.arrived) return 'arrived-no-takeoff-time';
  if (o.cancelled) return 'cancelled';
  if (o.notOperating) return 'not-scheduled';
  return 'unconfirmed';
}

/**
 * Folds every observation of one operation day into one: fields are taken from
 * the latest `observedAt` that states them, so a source that says nothing about
 * a field (e.g. a later schedule-only fetch) never erases a known takeoff, and
 * a confirmed landing is never withdrawn.
 */
function mergeObservations(observations: Observation[]): Map<string, Observation> {
  const sorted = [...observations].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  const merged = new Map<string, Observation>();
  for (const o of sorted) {
    const key = `${o.flightNumber}|${o.scheduledDate}`;
    const prev = merged.get(key);
    const next: Observation = { ...prev, ...o };
    for (const k of Object.keys(o) as (keyof Observation)[]) if (o[k] === undefined && prev) Object.assign(next, { [k]: prev[k] });
    // A later schedule that lists the flight withdraws an earlier "not operating".
    if (o.scheduledDepartureUtc && o.notOperating === undefined) delete next.notOperating;
    // A confirmed landing is final: it cannot be withdrawn, and the flight was not cancelled.
    if (prev?.arrived) {
      next.arrived = true;
      next.cancelled = false;
    }
    merged.set(key, next);
  }
  return merged;
}

/** The one source that only supplies schedules; every other source reports actual operations. */
const SCHEDULE_ONLY_SOURCE = 'aerodatabox';

function airlineOf(flightNumber: string): AirlineCode {
  return flightNumber.slice(0, 2);
}

export function buildRouteView(input: RouteData, today: LocalDate): RouteView {
  const tz = input.originTimeZone;
  const byKey = mergeObservations(input.observations);

  const tomorrow = addDays(today, 1);

  const operation = (flightNumber: string, date: LocalDate) => {
    const o = byKey.get(`${flightNumber}|${date}`);
    const firstSeen = input.firstSeen[flightNumber];
    const scheduled = firstSeen === undefined || date >= firstSeen;
    return { o, status: statusOf(o, scheduled) };
  };

  /**
   * Consecutive direct operations ending at the latest completed operation day:
   * yesterday, or earlier while recent days still await arrival confirmation.
   */
  const streakOf = (flightNumber: string): Streak => {
    // A day the flight does not operate is skipped anywhere: it neither counts nor resets.
    const skipped = (date: LocalDate, pending: boolean): boolean => {
      const { o, status } = operation(flightNumber, date);
      return (status === 'not-scheduled' && o?.notOperating === true) || (pending && status === 'arrival-pending');
    };
    let days = 0;
    let since: LocalDate | undefined;
    let date = addDays(today, -1);
    while (skipped(date, true)) date = addDays(date, -1);
    for (;;) {
      if (DIRECT.has(operation(flightNumber, date).status)) {
        days++;
        since = date;
      } else if (!skipped(date, false)) break;
      date = addDays(date, -1);
    }
    return since ? { days, since } : { days };
  };

  // Untracked: no takeoff, arrival or cancellation fact from an actuals source in the window plus tomorrow.
  const windowFrom = addDays(today, -HISTORY_DAYS);
  const isActual = (o: Observation) =>
    o.source !== SCHEDULE_ONLY_SOURCE && (o.runwayTakeoffUtc !== undefined || o.arrived === true || o.cancelled === true);
  const inWindow = input.observations.filter((o) => o.scheduledDate >= windowFrom && o.scheduledDate <= tomorrow);
  const routeHasActuals = inWindow.some(isActual);
  const trackedFlights = new Set(inWindow.filter(isActual).map((o) => o.flightNumber));
  const isTracked = (flightNumber: string) => !routeHasActuals || trackedFlights.has(flightNumber);

  // The day tracking began: every flight seen then is part of the baseline, not "new".
  const trackingStart = Object.values(input.firstSeen).sort()[0];
  const isNew = (flightNumber: string) =>
    input.firstSeen[flightNumber] === today && trackingStart !== undefined && trackingStart < today;

  const schedule = [...byKey.values()]
    .filter((o) => o.scheduledDate === tomorrow && !o.notOperating)
    .sort(
      (a, b) =>
        (a.scheduledDepartureUtc ? Date.parse(a.scheduledDepartureUtc) : Infinity) -
          (b.scheduledDepartureUtc ? Date.parse(b.scheduledDepartureUtc) : Infinity) ||
        a.flightNumber.localeCompare(b.flightNumber),
    )
    .map((o): ScheduleRow => {
      const row: ScheduleRow = {
        flightNumber: o.flightNumber,
        airline: airlineOf(o.flightNumber),
        isNew: isNew(o.flightNumber),
        streak: streakOf(o.flightNumber),
        tracked: isTracked(o.flightNumber),
      };
      if (o.airlineName) row.airlineName = o.airlineName;
      if (o.scheduledDepartureUtc) row.scheduledDeparture = toLocal(o.scheduledDepartureUtc, tz).time;
      return row;
    });

  const priced = (input.fares ?? [])
    .filter((f) => f.travelDate === tomorrow)
    .sort((a, b) => a.lowestPriceSar - b.lowestPriceSar || a.airline.localeCompare(b.airline))
    .map((f): FareRow => ({ airline: f.airline, airlineName: f.airlineName, lowestPriceSar: f.lowestPriceSar, checkedAt: f.checkedAt }));
  const unpriced = new Map<AirlineCode, FareRow>();
  for (const r of schedule) {
    if (priced.some((f) => f.airline === r.airline) || unpriced.has(r.airline)) continue;
    unpriced.set(r.airline, { airline: r.airline, ...(r.airlineName && { airlineName: r.airlineName }) });
  }
  const fares = [...priced, ...[...unpriced.values()].sort((a, b) => a.airline.localeCompare(b.airline))];

  const from = addDays(today, -HISTORY_DAYS);
  const to = addDays(today, -1);
  const flights = [
    ...new Set([
      ...schedule.map((r) => r.flightNumber),
      ...[...byKey.values()]
        .filter((o) => o.scheduledDate >= from && o.scheduledDate <= to)
        .map((o) => o.flightNumber)
        .sort(),
    ]),
  ].filter(isTracked);
  const footnotes: Footnote[] = [];
  const history: HistoryWeek[] = [];
  let week: HistoryWeek | undefined;
  for (let date = to; date >= from; date = addDays(date, -1)) {
    if (!week || weekday(date) === 6) {
      week = { from: date, to: date, rows: [] };
      history.push(week);
    }
    week.from = date;
    const cells = flights.map((flightNumber): HistoryCell => {
      const { o, status } = operation(flightNumber, date);
      const cell: HistoryCell = { flightNumber, status };
      if (o?.runwayTakeoffUtc) {
        const takeoff = toLocal(o.runwayTakeoffUtc, tz);
        cell.takeoffTime = takeoff.time;
        if (takeoff.date > date) {
          cell.footnote = '*';
          footnotes.push({
            marker: '*',
            kind: 'takeoff-after-midnight',
            flightNumber,
            scheduledDate: date,
            takeoffDate: takeoff.date,
            takeoffTime: takeoff.time,
          });
        }
      }
      if (o && cell.status === 'diverted') {
        cell.footnote = '†';
        footnotes.push({
          marker: '†',
          kind: 'diverted',
          flightNumber,
          scheduledDate: date,
          ...(o.divertedTo !== undefined && { divertedTo: o.divertedTo }),
          arrived: o.arrived === true,
        });
      }
      return cell;
    });
    week.rows.push({ date, cells });
  }

  return {
    id: input.id,
    origin: input.origin,
    destination: input.destination,
    originTimeZone: tz,
    today,
    tomorrow,
    schedule,
    fares,
    historyFlights: flights,
    history,
    range: { from, to },
    footnotes,
    untrackedFlights: schedule.filter((r) => !r.tracked).map((r) => r.flightNumber),
  };
}

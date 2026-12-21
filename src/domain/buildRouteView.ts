import { addDays, toLocal, weekday } from './time';
import type {
  AirlineCode,
  DelayTier,
  ElsewhereView,
  FareRow,
  Footnote,
  HistoryCell,
  HistoryWeek,
  LocalDate,
  Observation,
  OperationStatus,
  Punctuality,
  RouteData,
  RouteView,
  ScheduleRow,
  Streak,
} from './types';

/** Number of operation days (ending yesterday) shown in the history. */
const HISTORY_DAYS = 16;

/** A typical delay needs at least this many days to make a flight "most punctual". */
const MIN_SAMPLE_DAYS = 8;
/** The highest delay, in minutes, that still counts as on time. */
const ON_TIME_MINUTES = 15;

/** The tier of a delay vs schedule, in minutes. */
export function delayTier(minutes: number): DelayTier {
  if (minutes < 0) return 'early';
  if (minutes <= ON_TIME_MINUTES) return 'on-time';
  if (minutes <= 45) return 'moderate';
  if (minutes <= 120) return 'late';
  return 'very-late';
}

function delaySummary(delays: number[]): Omit<Punctuality, 'coveredDays' | 'notObservedDays' | 'observedShare'> {
  if (delays.length === 0) return { sampleDays: 0 };
  const sorted = [...delays].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return {
    typicalDelayMinutes: Math.round(median),
    onTimeShare: delays.filter((d) => d <= ON_TIME_MINUTES).length / delays.length,
    worstDelayMinutes: sorted[sorted.length - 1]!,
    sampleDays: delays.length,
  };
}

/** Statuses where both takeoff and arrival are confirmed with no diversion: they extend a streak. */
const DIRECT: ReadonlySet<OperationStatus> = new Set(['confirmed', 'arrived-no-takeoff-time']);

/** Statuses where the actuals source saw the operation day: a takeoff, arrival or cancellation. */
const OBSERVED: ReadonlySet<OperationStatus> = new Set(['confirmed', 'arrival-pending', 'arrived-no-takeoff-time', 'diverted', 'cancelled']);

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
 * Folds a newer observation of the same operation day into an older one:
 * fields are taken from the newer one where it states them, so a source that
 * says nothing about a field (e.g. a later schedule-only fetch) never erases a
 * known takeoff, and a confirmed landing is never withdrawn.
 */
export function foldObservation(prev: Observation | undefined, o: Observation): Observation {
  const next: Observation = { ...prev, ...o };
  for (const k of Object.keys(o) as (keyof Observation)[]) if (o[k] === undefined && prev) Object.assign(next, { [k]: prev[k] });
  // A later schedule that lists the flight withdraws an earlier "not operating".
  if (o.scheduledDepartureUtc && o.notOperating === undefined) delete next.notOperating;
  // A confirmed landing is final: it cannot be withdrawn, and the flight was not cancelled.
  if (prev?.arrived) {
    next.arrived = true;
    next.cancelled = false;
  }
  return next;
}

/** Folds every observation of one operation day into one, oldest `observedAt` first ({@link foldObservation}). */
function mergeObservations(observations: Observation[]): Map<string, Observation> {
  const sorted = [...observations].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  const merged = new Map<string, Observation>();
  for (const o of sorted) {
    const key = `${o.flightNumber}|${o.scheduledDate}`;
    merged.set(key, foldObservation(merged.get(key), o));
  }
  return merged;
}

/** The one source that only supplies schedules; every other source reports actual operations. */
const SCHEDULE_ONLY_SOURCE = 'aerodatabox';

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function airlineOf(flightNumber: string): AirlineCode {
  return flightNumber.slice(0, 2);
}

export function buildRouteView(input: RouteData, today: LocalDate): RouteView {
  const tz = input.originTimeZone;
  const byKey = mergeObservations(input.observations);

  const tomorrow = addDays(today, 1);

  // Actuals: a takeoff, arrival or cancellation fact from a source other than the schedule.
  const isActual = (o: Observation) =>
    o.source !== SCHEDULE_ONLY_SOURCE && (o.runwayTakeoffUtc !== undefined || o.arrived === true || o.cancelled === true);
  // A covered date: the actuals source reported facts for it after the day was over at the origin,
  // so a flight it did not report that day was not seen taking off.
  const coveredDates = new Set(
    input.observations.filter((o) => isActual(o) && toLocal(o.observedAt, tz).date > o.scheduledDate).map((o) => o.scheduledDate),
  );
  const reportedByActuals = new Set(
    input.observations.filter((o) => o.source !== SCHEDULE_ONLY_SOURCE).map((o) => `${o.flightNumber}|${o.scheduledDate}`),
  );

  const from = addDays(today, -HISTORY_DAYS);
  const to = addDays(today, -1);

  // Flies elsewhere: a check found it between other airports, and the actuals source never saw it on the route in the history.
  const seenOnRoute = new Set(
    input.observations
      .filter((o) => o.scheduledDate >= from && o.scheduledDate <= to && (isActual(o) || (o.source !== SCHEDULE_ONLY_SOURCE && o.diverted)))
      .map((o) => o.flightNumber),
  );
  const elsewhere: Record<string, ElsewhereView> = {};
  for (const [flightNumber, check] of Object.entries(input.flightChecks ?? {})) {
    const fact = check.elsewhere;
    if (!fact || seenOnRoute.has(flightNumber)) continue;
    const end = fact.depIata !== input.origin ? 'origin' : 'destination';
    const view: ElsewhereView = { airport: end === 'origin' ? fact.depIata : fact.arrIata, end };
    const last = fact.lastTakeoff;
    if (last) {
      let delayMinutes = minutesOf(last.runway) - minutesOf(last.scheduled);
      // A takeoff after local midnight still counts against its scheduled day.
      if (delayMinutes < -12 * 60) delayMinutes += 24 * 60;
      view.lastTakeoff = { date: last.date, time: last.runway, scheduled: last.scheduled, delayMinutes };
    }
    elsewhere[flightNumber] = view;
  }

  const operation = (flightNumber: string, date: LocalDate) => {
    const key = `${flightNumber}|${date}`;
    const o = byKey.get(key);
    const firstSeen = input.firstSeen[flightNumber];
    const scheduled = firstSeen === undefined || date >= firstSeen;
    let status = statusOf(o, scheduled);
    if (status === 'unconfirmed' && coveredDates.has(date) && !reportedByActuals.has(key))
      status = flightNumber in elsewhere ? 'elsewhere' : 'not-observed';
    return { o, status };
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

  // Untracked: the flight's airline has no actuals fact on the route in the window plus tomorrow.
  const windowFrom = addDays(today, -HISTORY_DAYS);
  const inWindow = input.observations.filter((o) => o.scheduledDate >= windowFrom && o.scheduledDate <= tomorrow);
  const routeHasActuals = inWindow.some(isActual);
  const trackedAirlines = new Set(inWindow.filter(isActual).map((o) => airlineOf(o.flightNumber)));
  const isTracked = (flightNumber: string) => !routeHasActuals || trackedAirlines.has(airlineOf(flightNumber));
  // The day tracking began: every flight seen then is part of the baseline, not "new".
  const trackingStart = Object.values(input.firstSeen).sort()[0];
  const isNew = (flightNumber: string) =>
    input.firstSeen[flightNumber] === today && trackingStart !== undefined && trackingStart < today;

  // Dormant: no source saw the flight take off or land in the history window, it does not fly
  // elsewhere, and it is not a recent addition. Hidden until a takeoff of that flight number is seen.
  const flewInWindow = new Set(
    inWindow
      .filter((o) => o.runwayTakeoffUtc !== undefined || o.arrived === true || o.diverted === true)
      .map((o) => o.flightNumber),
  );
  const isRecent = (flightNumber: string) => {
    const seen = input.firstSeen[flightNumber];
    return seen !== undefined && trackingStart !== undefined && seen > trackingStart && seen > windowFrom;
  };
  const isDormant = (flightNumber: string) =>
    routeHasActuals && !flewInWindow.has(flightNumber) && !(flightNumber in elsewhere) && !isRecent(flightNumber);

  const schedule = [...byKey.values()]
    .filter((o) => o.scheduledDate === tomorrow && !o.notOperating && !isDormant(o.flightNumber))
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

  const flights = [
    ...new Set([
      ...schedule.map((r) => r.flightNumber),
      ...[...byKey.values()]
        .filter((o) => o.scheduledDate >= from && o.scheduledDate <= to)
        .map((o) => o.flightNumber)
        .filter((f) => !isDormant(f))
        .sort(),
    ]),
  ];
  const dormantFlights = [
    ...new Set(
      [...byKey.values()]
        .filter((o) => o.scheduledDate >= from && o.scheduledDate <= tomorrow && isDormant(o.flightNumber))
        .map((o) => o.flightNumber),
    ),
  ].sort();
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
        if (o.scheduledDepartureUtc)
          cell.delayMinutes = Math.round((Date.parse(o.runwayTakeoffUtc) - Date.parse(o.scheduledDepartureUtc)) / 60_000);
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

  const punctuality: Record<string, Punctuality> = {};
  for (const flightNumber of flights) {
    const delays: number[] = [];
    let coveredDays = 0;
    let notObservedDays = 0;
    for (const week of history)
      for (const row of week.rows)
        for (const c of row.cells) {
          if (c.flightNumber !== flightNumber) continue;
          if (c.delayMinutes !== undefined) delays.push(c.delayMinutes);
          if (c.status === 'not-observed') notObservedDays++;
          if (c.status === 'not-observed' || (OBSERVED.has(c.status) && coveredDates.has(row.date))) coveredDays++;
        }
    if (delays.length === 0 && coveredDays === 0) continue;
    punctuality[flightNumber] = {
      ...delaySummary(delays),
      ...(coveredDays > 0 && { coveredDays, notObservedDays, observedShare: 1 - notObservedDays / coveredDays }),
    };
  }

  // Most punctual among tomorrow's flights; ties keep schedule order (the sort is stable).
  const candidates = schedule.flatMap((r) => {
    const typical = punctuality[r.flightNumber]?.typicalDelayMinutes;
    return typical === undefined ? [] : [{ flightNumber: r.flightNumber, typicalDelayMinutes: typical, sampleDays: punctuality[r.flightNumber]!.sampleDays }];
  });
  const enough = candidates.filter((x) => x.sampleDays >= MIN_SAMPLE_DAYS);
  const mostPunctual = (
    enough.length
      ? enough.sort((a, b) => a.typicalDelayMinutes - b.typicalDelayMinutes)
      : candidates.sort((a, b) => b.sampleDays - a.sampleDays)
  )[0]?.flightNumber;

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
    untrackedFlights: flights.filter((f) => !isTracked(f)),
    dormantFlights,
    punctuality,
    ...(mostPunctual !== undefined && { mostPunctual }),
    elsewhere: Object.fromEntries(Object.entries(elsewhere).filter(([f]) => flights.includes(f))),
  };
}

/** One direction of travel. */
export type RouteId = 'CAI-RUH' | 'RUH-CAI';
export type AirportCode = 'CAI' | 'RUH';
/** IATA airline designator, the flight number's prefix (e.g. `SV`, `XY`, `F3`, `MS`). */
export type AirlineCode = string;

/** A calendar date at the origin airport, `YYYY-MM-DD`. */
export type LocalDate = string;
/** ISO 8601 instant in UTC, e.g. `2026-11-14T09:14:00Z`. */
export type UtcInstant = string;
/** `HH:MM` wall-clock time at the origin airport. */
export type LocalTime = string;

/**
 * What one data source reported about one flight on one operation day.
 * Every fact is optional: absence means "this source did not say", never "no".
 */
export interface Observation {
  flightNumber: string;
  /** Scheduled departure date at the origin: the key of the operation day. */
  scheduledDate: LocalDate;
  scheduledDepartureUtc?: UtcInstant;
  runwayTakeoffUtc?: UtcInstant;
  /** True once landing at the destination (possibly after a diversion) is confirmed. */
  arrived?: boolean;
  landedUtc?: UtcInstant;
  cancelled?: boolean;
  diverted?: boolean;
  /** Free text, e.g. "المدينة". */
  divertedTo?: string;
  /**
   * True when the source's schedule covered the flight's usual departure window
   * on this date and did not list it: the flight does not operate that day.
   */
  notOperating?: boolean;
  /** Operating airline as the source names it, e.g. "Nile Air"; shown when the code has no translation. */
  airlineName?: string;
  /** e.g. "aerodatabox". */
  source: string;
  observedAt: UtcInstant;
}

/** Everything persisted for one route: the input of `buildRouteView`. */
export interface RouteData {
  id: RouteId;
  origin: AirportCode;
  destination: AirportCode;
  /** IANA zone of the origin, e.g. `Africa/Cairo`. */
  originTimeZone: string;
  /** First local date each flight number appeared in a schedule. */
  firstSeen: Record<string, LocalDate>;
  observations: Observation[];
}

export type OperationStatus =
  | 'confirmed'
  | 'arrival-pending'
  | 'arrived-no-takeoff-time'
  | 'cancelled'
  | 'diverted'
  | 'unconfirmed'
  | 'not-scheduled';

export type FootnoteMarker = '*' | '†';

export type Footnote =
  | {
      marker: '*';
      kind: 'takeoff-after-midnight';
      flightNumber: string;
      scheduledDate: LocalDate;
      takeoffDate: LocalDate;
      takeoffTime: LocalTime;
    }
  | {
      marker: '†';
      kind: 'diverted';
      flightNumber: string;
      scheduledDate: LocalDate;
      divertedTo?: string;
      arrived: boolean;
    };

export interface Streak {
  /** Consecutive operation days with both ends confirmed; 0 when none. */
  days: number;
  /** First day of the streak; absent when `days` is 0. */
  since?: LocalDate;
}

export interface ScheduleRow {
  flightNumber: string;
  airline: AirlineCode;
  /** The source's airline name, for codes the UI has no name for. */
  airlineName?: string;
  /** Absent when tomorrow's departure time is not known yet. */
  scheduledDeparture?: LocalTime;
  /** First seen today ("مضافة اليوم"). */
  isNew: boolean;
  streak: Streak;
}

export interface HistoryCell {
  flightNumber: string;
  status: OperationStatus;
  /** Runway takeoff, origin local; may fall on a later date than the row (see footnote). */
  takeoffTime?: LocalTime;
  footnote?: FootnoteMarker;
}

export interface HistoryRow {
  date: LocalDate;
  cells: HistoryCell[];
}

/** Sunday-to-Saturday calendar week, clipped to the history range. Rows newest first. */
export interface HistoryWeek {
  from: LocalDate;
  to: LocalDate;
  rows: HistoryRow[];
}

export interface RouteView {
  id: RouteId;
  origin: AirportCode;
  destination: AirportCode;
  originTimeZone: string;
  today: LocalDate;
  tomorrow: LocalDate;
  /** Tomorrow's flights ordered by scheduled departure; unknown times last. */
  schedule: ScheduleRow[];
  /** Flight numbers heading the history columns: schedule order, then any others. */
  historyFlights: string[];
  /** The 16 operation days before today, newest week first. */
  history: HistoryWeek[];
  range: { from: LocalDate; to: LocalDate };
  footnotes: Footnote[];
}

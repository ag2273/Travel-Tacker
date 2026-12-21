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

/** The cheapest nonstop one-way economy fare of one airline for one travel date. */
export interface Fare {
  airline: AirlineCode;
  /** The source's airline name, e.g. "Nile Air". */
  airlineName: string;
  lowestPriceSar: number;
  /** Departure date at the origin. */
  travelDate: LocalDate;
  /** When the fare was looked up. */
  checkedAt: UtcInstant;
}

/**
 * A route flight that a per-flight check found flying between other airports
 * (e.g. XY268 listed as CAI→RUH but flying CAI→ELQ). Times are wall-clock at
 * `depIata`.
 */
export interface ElsewhereFact {
  /** The real airports, IATA codes; one of them is the route's own end. */
  depIata: string;
  arrIata: string;
  /** The latest scheduled date (departure local) among the rows elsewhere. */
  observedDate: LocalDate;
  /** The latest of those days with a runway takeoff; absent until one is seen. */
  lastTakeoff?: { date: LocalDate; scheduled: LocalTime; runway: LocalTime };
}

/** The last per-flight check of a never-observed flight (see GLOSSARY: Flight check). */
export interface FlightCheck {
  checkedAt: UtcInstant;
  /** Present once a check found the flight flying elsewhere; kept when a later check finds no rows. */
  elsewhere?: ElsewhereFact;
  /**
   * Consecutive checks, up to the last, that found no takeoff or landing on the route
   * (nothing, or only flights elsewhere); 0 when the last one found one. Sets the wait
   * before the next check. Absent in checks made before it existed: counted as 1.
   */
  quietChecks?: number;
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
  /** Latest fares search (absent in snapshots written before fares existed). */
  fares?: Fare[];
  /** Per-flight checks by flight number (absent until the first one). */
  flightChecks?: Record<string, FlightCheck>;
}

export type OperationStatus =
  | 'confirmed'
  | 'arrival-pending'
  | 'arrived-no-takeoff-time'
  | 'cancelled'
  | 'diverted'
  | 'unconfirmed'
  | 'not-observed'
  | 'elsewhere'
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
  /** False for an untracked flight: no actuals source reported its airline (see GLOSSARY). */
  tracked: boolean;
}

/** One airline's card in the fares section; unpriced when tomorrow's schedule lists it but no fare was found. */
export interface FareRow {
  airline: AirlineCode;
  airlineName?: string;
  lowestPriceSar?: number;
  checkedAt?: UtcInstant;
}

export interface HistoryCell {
  flightNumber: string;
  status: OperationStatus;
  /** Runway takeoff, origin local; may fall on a later date than the row (see footnote). */
  takeoffTime?: LocalTime;
  /**
   * Delay vs schedule: runway takeoff minus scheduled departure, in whole minutes
   * (negative when early). Absent unless both times are known.
   */
  delayMinutes?: number;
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

/**
 * How punctual a flight was over the history days that have a delay, and how
 * often the actuals source saw it at all. The delay fields are absent when no
 * history day has a delay; the observation fields are absent when no history
 * day of the flight was covered by the actuals source.
 */
export interface Punctuality {
  /** Median delay, rounded to whole minutes. */
  typicalDelayMinutes?: number;
  /** Share (0–1) of those days with a delay of at most 15 minutes. */
  onTimeShare?: number;
  worstDelayMinutes?: number;
  /** Number of history days that have a delay. */
  sampleDays: number;
  /** Covered history days with a takeoff, arrival or cancellation (observed) or `not-observed`. */
  coveredDays?: number;
  /** Covered history days with status `not-observed`. */
  notObservedDays?: number;
  /** Share (0–1) of the covered days that were observed: `1 - notObservedDays / coveredDays`. */
  observedShare?: number;
}

/** A flight that a check found flying between other airports, as the page shows it. */
export interface ElsewhereView {
  /** IATA code of the airport it really departs from (`end: 'origin'`) or flies to (`end: 'destination'`). */
  airport: string;
  /** Which end of the route it does not serve. */
  end: 'origin' | 'destination';
  /** The latest takeoff the check saw, wall-clock at the real departure airport. */
  lastTakeoff?: { date: LocalDate; time: LocalTime; scheduled: LocalTime; delayMinutes: number };
}

/** Delay tiers: up to 15 min on time; 16–45; 46 min–2 h; over 2 h. A negative delay is early. */
export type DelayTier = 'early' | 'on-time' | 'moderate' | 'late' | 'very-late';

export interface RouteView {
  id: RouteId;
  origin: AirportCode;
  destination: AirportCode;
  originTimeZone: string;
  today: LocalDate;
  tomorrow: LocalDate;
  /** Tomorrow's flights ordered by scheduled departure; unknown times last. */
  schedule: ScheduleRow[];
  /** Tomorrow's fares, cheapest first, then airlines with no fare. */
  fares: FareRow[];
  /** Flight numbers heading the history columns: schedule order, then any others. */
  historyFlights: string[];
  /** The 16 operation days before today, newest week first. */
  history: HistoryWeek[];
  range: { from: LocalDate; to: LocalDate };
  footnotes: Footnote[];
  /** Scheduled flights without tracking data, in schedule order. */
  /** History flights whose airline no actuals source reports: shown last, as never observed. */
  untrackedFlights: string[];
  /**
   * Flights no source saw take off or land in the history window (and not flying elsewhere or
   * recently added): left out of the schedule, fares and history, but still checked in the background.
   */
  dormantFlights: string[];
  /** Per history flight with at least one delay or covered day. */
  punctuality: Record<string, Punctuality>;
  /** Tomorrow's flight with the lowest typical delay over at least 8 days (or else the most days). */
  mostPunctual?: string;
  /** History flights with status `elsewhere`, by flight number (see GLOSSARY: Flies elsewhere). */
  elsewhere: Record<string, ElsewhereView>;
}

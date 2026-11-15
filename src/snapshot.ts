export type AirportCode = 'CAI' | 'RUH';

export interface ScheduledFlight {
  flightNumber: string;
  airline: string;
  /** HH:MM, origin local time */
  scheduledDepartureLocal: string;
}

export interface RouteSnapshot {
  id: 'CAI-RUH' | 'RUH-CAI';
  origin: AirportCode;
  destination: AirportCode;
  originTimeZone: string;
  schedule: ScheduledFlight[];
}

export interface Snapshot {
  schemaVersion: 1;
  /** ISO 8601 */
  generatedAt: string;
  routes: RouteSnapshot[];
}

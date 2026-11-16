import { describe, expect, it } from 'vitest';
import asCaiRuh from './fixtures/as-cai-ruh.json';
import asRuhCai from './fixtures/as-ruh-cai.json';
import asSv417 from './fixtures/as-flight-sv417.json';
import asXy264 from './fixtures/as-flight-xy264.json';
import asXy267 from './fixtures/as-flight-xy267.json';
import asXy268 from './fixtures/as-flight-xy268.json';
import { parseFlightCheck, parseFlights } from './aviationstack';

const AT = '2026-11-15T22:30:00Z';

function takeoffs(json: unknown, date: string): [string, string | undefined][] {
  return parseFlights(json, { observedAt: AT })
    .filter((o) => o.scheduledDate === date)
    .map((o): [string, string | undefined] => [o.flightNumber, o.runwayTakeoffUtc])
    .sort((a, b) => a[0].localeCompare(b[0]));
}

describe('parseFlights', () => {
  it('reads runway takeoff times given in Cairo wall-clock time as real UTC instants', () => {
    // Recorded 14 Nov runway times, Cairo local (UTC+2): SV310 11:14, XY274 13:34, XY270 13:57, F3608 18:09, XY272 20:29, SV312 20:37.
    expect(takeoffs(asCaiRuh, '2026-11-14')).toEqual([
      ['F3608', '2026-11-14T16:09:00Z'],
      ['MS647', undefined],
      ['SV310', '2026-11-14T09:14:00Z'],
      ['SV312', '2026-11-14T18:37:00Z'],
      ['XY270', '2026-11-14T11:57:00Z'],
      ['XY272', '2026-11-14T18:29:00Z'],
      ['XY274', '2026-11-14T11:34:00Z'],
    ]);
  });

  it('reads runway takeoff times given in Riyadh wall-clock time as real UTC instants', () => {
    // Recorded 14 Nov runway times, Riyadh local (UTC+3): F3607 06:25, SV311 08:05, XY273 09:32, XY269 11:05, SV313 17:13, XY271 17:34.
    expect(takeoffs(asRuhCai, '2026-11-14')).toEqual([
      ['F3607', '2026-11-14T03:25:00Z'],
      ['MS648', undefined],
      ['SV311', '2026-11-14T05:05:00Z'],
      ['SV313', '2026-11-14T14:13:00Z'],
      ['XY269', '2026-11-14T08:05:00Z'],
      ['XY271', '2026-11-14T14:34:00Z'],
      ['XY273', '2026-11-14T06:32:00Z'],
    ]);
  });

  it('maps a landed flight to arrived with its landing time in the destination zone', () => {
    const sv310 = parseFlights(asCaiRuh, { observedAt: AT }).find((o) => o.flightNumber === 'SV310' && o.scheduledDate === '2026-11-14');
    // Scheduled 10:35 Cairo, runway 11:14 Cairo, landed 14:33 Riyadh.
    expect(sv310).toEqual({
      flightNumber: 'SV310',
      scheduledDate: '2026-11-14',
      scheduledDepartureUtc: '2026-11-14T08:35:00Z',
      runwayTakeoffUtc: '2026-11-14T09:14:00Z',
      arrived: true,
      landedUtc: '2026-11-14T11:33:00Z',
      source: 'aviationstack',
      observedAt: AT,
    });
  });

  it('maps a cancellation, and a takeoff with no recorded arrival leaves the landing unknown', () => {
    const day = parseFlights(asCaiRuh, { observedAt: AT }).filter((o) => o.scheduledDate === '2026-11-15');
    expect(day.find((o) => o.flightNumber === 'MS651')).toEqual({
      flightNumber: 'MS651',
      scheduledDate: '2026-11-15',
      scheduledDepartureUtc: '2026-11-15T06:10:00Z',
      cancelled: true,
      source: 'aviationstack',
      observedAt: AT,
    });
    // Status "scheduled", runway 14:52 Cairo, no arrival times.
    const xy270 = day.find((o) => o.flightNumber === 'XY270');
    expect(xy270?.runwayTakeoffUtc).toBe('2026-11-15T12:52:00Z');
    expect(xy270?.arrived).toBeUndefined();
    expect(xy270?.landedUtc).toBeUndefined();
  });

  it('counts an arrival time as a landing even while the status still says scheduled', () => {
    const xy273 = parseFlights(asRuhCai, { observedAt: AT }).find((o) => o.flightNumber === 'XY273' && o.scheduledDate === '2026-11-14');
    // Arrival 11:26 Cairo (UTC+2).
    expect(xy273).toMatchObject({ arrived: true, landedUtc: '2026-11-14T09:26:00Z' });
  });

  it('skips codeshare rows, keeping only the operating flight', () => {
    const numbers = parseFlights(asCaiRuh, { observedAt: AT }).map((o) => `${o.scheduledDate} ${o.flightNumber}`);
    // AF4431 and SV6693 are codeshares of SV312 and F3608.
    expect(numbers.filter((n) => /AF4431|SV6693/.test(n))).toEqual([]);
    expect(numbers.filter((n) => n.startsWith('2026-11-15')).sort()).toEqual(
      ['F3608', 'MS651', 'NP251', 'SV312', 'XY270', 'XY272', 'XY274'].map((n) => `2026-11-15 ${n}`),
    );
  });

  it('marks a diverted flight without claiming where it went or that it arrived', () => {
    const json = {
      data: [
        {
          flight_date: '2026-11-14',
          flight_status: 'diverted',
          departure: { iata: 'CAI', timezone: 'Africa/Cairo', scheduled: '2026-11-14T10:35:00+00:00', actual_runway: '2026-11-14T11:14:00+00:00' },
          arrival: { iata: 'RUH', timezone: 'Asia/Riyadh', actual: '2026-11-14T15:40:00+00:00' },
          flight: { iata: 'SV310', codeshared: null },
        },
      ],
    };
    const [o] = parseFlights(json, { observedAt: AT });
    expect(o).toMatchObject({ diverted: true, runwayTakeoffUtc: '2026-11-14T09:14:00Z' });
    expect(o?.arrived).toBeUndefined();
    expect(o?.divertedTo).toBeUndefined();
  });

  it('throws on an error response or one with no flight list', () => {
    const error = { error: { code: 'invalid_access_key', message: 'You have not supplied a valid API Access Key.' } };
    expect(() => parseFlights(error, { observedAt: AT })).toThrow(/invalid_access_key/);
    expect(() => parseFlights({ pagination: {} }, { observedAt: AT })).toThrow();
  });
});

describe('parseFlightCheck (one flight number, /v1/flights?flight_iata=…)', () => {
  const CAI_RUH = { flightNumber: 'XY268', origin: 'CAI', destination: 'RUH', observedAt: AT } as const;

  it('records a flight that really flies to another airport, with its latest takeoff in departure local time', () => {
    // Recorded: 15 Nov CAI→ELQ landed, scheduled 15:10, runway 15:16 Cairo; 16 Nov still scheduled.
    expect(parseFlightCheck(asXy268, CAI_RUH)).toEqual({
      onRoute: [],
      elsewhere: {
        depIata: 'CAI',
        arrIata: 'ELQ',
        observedDate: '2026-11-16',
        lastTakeoff: { date: '2026-11-15', scheduled: '15:10', runway: '15:16' },
      },
    });
  });

  it('records a flight that really departs from another airport, skipping codeshares', () => {
    // Recorded: SV417 MED→CAI, 15 Nov scheduled 12:35, runway 12:58 Madinah (two codeshare rows per day).
    expect(parseFlightCheck(asSv417, { flightNumber: 'SV417', origin: 'RUH', destination: 'CAI', observedAt: AT })).toEqual({
      onRoute: [],
      elsewhere: {
        depIata: 'MED',
        arrIata: 'CAI',
        observedDate: '2026-11-16',
        lastTakeoff: { date: '2026-11-15', scheduled: '12:35', runway: '12:58' },
      },
    });
    expect(parseFlightCheck(asXy267, { flightNumber: 'XY267', origin: 'RUH', destination: 'CAI', observedAt: AT }).elsewhere).toMatchObject({
      depIata: 'ELQ',
      lastTakeoff: { date: '2026-11-15', scheduled: '12:25', runway: '12:33' },
    });
  });

  it('reads rows on the tracked route as ordinary actuals observations', () => {
    const onRoute = { ...asXy268, data: asXy268.data.map((r) => ({ ...r, arrival: { ...r.arrival, iata: 'RUH', timezone: 'Asia/Riyadh' } })) };
    const result = parseFlightCheck(onRoute, CAI_RUH);
    expect(result.elsewhere).toBeUndefined();
    expect(result.onRoute.find((o) => o.scheduledDate === '2026-11-15')).toMatchObject({
      flightNumber: 'XY268',
      scheduledDepartureUtc: '2026-11-15T13:10:00Z',
      runwayTakeoffUtc: '2026-11-15T13:16:00Z',
      source: 'aviationstack',
      observedAt: AT,
    });
  });

  it('has neither when the flight number is not found', () => {
    expect(parseFlightCheck(asXy264, { ...CAI_RUH, flightNumber: 'XY264' })).toEqual({ onRoute: [] });
  });

  it('leaves the last takeoff out when no row elsewhere has a takeoff yet, and ignores other flight numbers', () => {
    const scheduledOnly = { data: asXy268.data.filter((r) => r.flight_status === 'scheduled') };
    expect(parseFlightCheck(scheduledOnly, CAI_RUH)).toEqual({ onRoute: [], elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-16' } });
    expect(parseFlightCheck(asXy268, { ...CAI_RUH, flightNumber: 'XY270' })).toEqual({ onRoute: [] });
  });

  it('throws on an error response', () => {
    expect(() => parseFlightCheck({ error: { code: 'usage_limit_reached' } }, CAI_RUH)).toThrow(/usage_limit_reached/);
  });
});

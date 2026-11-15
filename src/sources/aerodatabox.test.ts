import { describe, expect, it } from 'vitest';
import hecaYesterday from './fixtures/adb-heca-yesterday.json';
import oerkYesterday from './fixtures/adb-oerk-yesterday.json';
import { parseFidsDepartures } from './aerodatabox';

const OBSERVED_AT = '2026-11-15T19:00:00Z';

describe('parseFidsDepartures', () => {
  it('keeps only route departures, as schedule facts keyed by origin-local date and normalised flight number', () => {
    const obs = parseFidsDepartures(hecaYesterday, { originIcao: 'HECA', destIcao: 'OERK', observedAt: OBSERVED_AT });

    const sv310 = obs.find((o) => o.flightNumber === 'SV310');
    expect(sv310).toEqual({
      flightNumber: 'SV310',
      scheduledDate: '2026-11-14',
      scheduledDepartureUtc: '2026-11-14T08:35:00Z',
      airlineName: 'Saudi Arabian',
      source: 'aerodatabox',
      observedAt: OBSERVED_AT,
    });
    const numbers = obs.map((o) => o.flightNumber);
    expect(numbers).toEqual(expect.arrayContaining(['SV310', 'XY274', 'F3608', 'SV312', 'MS651', 'NP251']));
    expect(numbers).toHaveLength(17);
    // EK 930 goes to Dubai.
    expect(numbers).not.toContain('EK930');
    expect(obs.every((o) => o.runwayTakeoffUtc === undefined && o.arrived === undefined)).toBe(true);
  });

  it('dates a Riyadh departure by Riyadh local date', () => {
    const obs = parseFidsDepartures(oerkYesterday, { originIcao: 'OERK', destIcao: 'HECA', observedAt: OBSERVED_AT });
    expect(obs.find((o) => o.flightNumber === 'SV311')).toMatchObject({
      scheduledDate: '2026-11-14',
      scheduledDepartureUtc: '2026-11-14T04:10:00Z',
    });
    expect(obs).toHaveLength(14);
  });

  it('drops codeshares and cargo, and records a cancellation the source reports', () => {
    const flight = (number: string, extra: object) => ({
      number,
      status: 'Expected',
      isCargo: false,
      codeshareStatus: 'IsOperator',
      departure: { scheduledTime: { utc: '2026-11-16 08:35Z', local: '2026-11-16 10:35+02:00' } },
      arrival: { airport: { icao: 'OERK' } },
      airline: { name: 'Saudi Arabian', iata: 'SV' },
      ...extra,
    });
    const obs = parseFidsDepartures(
      {
        departures: [
          flight('SV 310', {}),
          flight('MS 9001', { codeshareStatus: 'IsCodeshared' }),
          flight('SV 999', { isCargo: true }),
          flight('XY 274', { status: 'Canceled' }),
        ],
      },
      { originIcao: 'HECA', destIcao: 'OERK', observedAt: OBSERVED_AT },
    );
    expect(obs.map((o) => [o.flightNumber, o.cancelled])).toEqual([
      ['SV310', undefined],
      ['XY274', true],
    ]);
  });

  it('rejects a response that is not a FIDS departures list, or an empty board', () => {
    expect(() => parseFidsDepartures({ departures: [] }, { originIcao: 'HECA', destIcao: 'OERK', observedAt: OBSERVED_AT })).toThrow();
    expect(() => parseFidsDepartures({ message: 'You are not subscribed' }, { originIcao: 'HECA', destIcao: 'OERK', observedAt: OBSERVED_AT })).toThrow();
  });
});

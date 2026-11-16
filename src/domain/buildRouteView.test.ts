import { describe, expect, it } from 'vitest';
import { buildRouteView, delayTier } from './index';
import type { HistoryCell, Observation, RouteData, RouteView } from './index';

const TODAY = '2026-11-15';

function obs(o: Partial<Observation> & Pick<Observation, 'flightNumber' | 'scheduledDate'>): Observation {
  return { source: 'aerodatabox', observedAt: '2026-11-15T04:00:00Z', ...o };
}

function cairo(observations: Observation[], firstSeen: Record<string, string> = {}): RouteData {
  return {
    id: 'CAI-RUH',
    origin: 'CAI',
    destination: 'RUH',
    originTimeZone: 'Africa/Cairo',
    firstSeen: { SV310: '2026-10-01', XY270: '2026-10-01', XY274: '2026-10-01', ...firstSeen },
    observations,
  };
}

function cell(view: RouteView, date: string, flightNumber: string): HistoryCell | undefined {
  for (const week of view.history)
    for (const row of week.rows)
      if (row.date === date) return row.cells.find((c) => c.flightNumber === flightNumber);
  return undefined;
}

describe('buildRouteView history', () => {
  it('shows a confirmed operation day with its runway takeoff in origin local time', () => {
    const view = buildRouteView(
      cairo([obs({ flightNumber: 'SV310', scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T09:14:00Z', arrived: true })]),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'SV310')).toEqual({ flightNumber: 'SV310', status: 'confirmed', takeoffTime: '11:14' });
  });

  it('marks a flight that took off but has no confirmed landing as arrival-pending', () => {
    const view = buildRouteView(
      cairo([obs({ flightNumber: 'XY270', scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T11:57:00Z' })]),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'XY270')).toEqual({ flightNumber: 'XY270', status: 'arrival-pending', takeoffTime: '13:57' });
  });
  it('marks a flight that landed with no runway takeoff time as arrived-no-takeoff-time', () => {
    const view = buildRouteView(cairo([obs({ flightNumber: 'SV310', scheduledDate: '2026-11-13', arrived: true })]), TODAY);
    expect(cell(view, '2026-11-13', 'SV310')).toEqual({ flightNumber: 'SV310', status: 'arrived-no-takeoff-time' });
  });
  it('marks a confirmed cancellation as cancelled', () => {
    const view = buildRouteView(cairo([obs({ flightNumber: 'XY274', scheduledDate: '2026-11-12', cancelled: true })]), TODAY);
    expect(cell(view, '2026-11-12', 'XY274')).toEqual({ flightNumber: 'XY274', status: 'cancelled' });
  });
  it('marks a diverted flight with a † footnote naming where it went and whether it reached the destination', () => {
    const view = buildRouteView(
      cairo([
        obs({
          flightNumber: 'SV310',
          scheduledDate: '2026-11-09',
          runwayTakeoffUtc: '2026-11-09T09:03:00Z',
          diverted: true,
          divertedTo: 'المدينة',
          arrived: true,
        }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-09', 'SV310')).toEqual({
      flightNumber: 'SV310',
      status: 'diverted',
      takeoffTime: '11:03',
      footnote: '†',
    });
    expect(view.footnotes).toEqual([
      { marker: '†', kind: 'diverted', flightNumber: 'SV310', scheduledDate: '2026-11-09', divertedTo: 'المدينة', arrived: true },
    ]);
  });
  it('keeps a takeoff after local midnight on its scheduled day, with a * footnote', () => {
    const view = buildRouteView(
      cairo([obs({ flightNumber: 'XY270', scheduledDate: '2026-11-07', runwayTakeoffUtc: '2026-11-07T22:17:00Z', arrived: true })]),
      TODAY,
    );
    expect(cell(view, '2026-11-07', 'XY270')).toEqual({ flightNumber: 'XY270', status: 'confirmed', takeoffTime: '00:17', footnote: '*' });
    expect(cell(view, '2026-11-08', 'XY270')?.status).not.toBe('confirmed');
    expect(view.footnotes).toEqual([
      {
        marker: '*',
        kind: 'takeoff-after-midnight',
        flightNumber: 'XY270',
        scheduledDate: '2026-11-07',
        takeoffDate: '2026-11-08',
        takeoffTime: '00:17',
      },
    ]);
  });
  it('shows days before a flight was first seen as not-scheduled and later days without data as unconfirmed', () => {
    const view = buildRouteView(
      cairo(
        [
          obs({ flightNumber: 'XY274', scheduledDate: '2026-11-11', runwayTakeoffUtc: '2026-11-11T11:34:00Z', arrived: true }),
          obs({ flightNumber: 'XY274', scheduledDate: '2026-11-13', scheduledDepartureUtc: '2026-11-13T10:10:00Z' }),
        ],
        { XY274: '2026-11-11' },
      ),
      TODAY,
    );
    expect(cell(view, '2026-11-10', 'XY274')?.status).toBe('not-scheduled');
    expect(cell(view, '2026-10-30', 'XY274')?.status).toBe('not-scheduled');
    expect(cell(view, '2026-11-12', 'XY274')?.status).toBe('unconfirmed');
    expect(cell(view, '2026-11-13', 'XY274')?.status).toBe('unconfirmed');
  });
  it('shows a day the full-window schedule did not list the flight (not operating) as not-scheduled', () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-13', scheduledDepartureUtc: '2026-11-13T10:10:00Z' }),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-14', notOperating: true }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'XY274')).toEqual({ flightNumber: 'XY274', status: 'not-scheduled' });
    expect(cell(view, '2026-11-13', 'XY274')?.status).toBe('unconfirmed');
  });
  it('lets a later schedule that lists the flight withdraw an earlier not operating, and vice versa', () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-13', observedAt: '2026-11-12T19:00:00Z', notOperating: true }),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-13', observedAt: '2026-11-12T22:30:00Z', scheduledDepartureUtc: '2026-11-13T10:10:00Z' }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-13', observedAt: '2026-11-12T19:00:00Z', scheduledDepartureUtc: '2026-11-13T08:35:00Z' }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-13', observedAt: '2026-11-12T22:30:00Z', notOperating: true }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-13', 'XY274')?.status).toBe('unconfirmed');
    expect(cell(view, '2026-11-13', 'SV310')?.status).toBe('not-scheduled');
  });
  it('merges observations of one operation day: later observedAt wins per field, missing fields never erase known ones', () => {
    const view = buildRouteView(
      cairo([
        // Listed out of order on purpose.
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-12', source: 'opensky', observedAt: '2026-11-13T04:00:00Z', arrived: true }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-12', observedAt: '2026-11-12T16:00:00Z', runwayTakeoffUtc: '2026-11-12T10:54:00Z' }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-12', observedAt: '2026-11-12T04:00:00Z', runwayTakeoffUtc: '2026-11-12T10:40:00Z' }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-12', 'SV310')).toEqual({ flightNumber: 'SV310', status: 'confirmed', takeoffTime: '12:54' });
  });
  it('never downgrades a confirmed takeoff and landing, even if a later source reports otherwise', () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-11', observedAt: '2026-11-11T16:00:00Z', runwayTakeoffUtc: '2026-11-11T09:12:00Z', arrived: true }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-11', observedAt: '2026-11-12T04:00:00Z', source: 'opensky', arrived: false, cancelled: true }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-11', 'SV310')).toEqual({ flightNumber: 'SV310', status: 'confirmed', takeoffTime: '11:12' });
  });
  it('covers the 16 days before today in Sunday-to-Saturday weeks, newest first', () => {
    const view = buildRouteView(cairo([obs({ flightNumber: 'SV310', scheduledDate: '2026-11-14' })]), TODAY);
    expect(view.range).toEqual({ from: '2026-10-30', to: '2026-11-14' });
    expect(view.history.map((w) => [w.from, w.to, w.rows.length])).toEqual([
      ['2026-11-08', '2026-11-14', 7],
      ['2026-11-01', '2026-11-07', 7],
      ['2026-10-30', '2026-10-31', 2],
    ]);
    expect(view.history[0]?.rows.map((r) => r.date).slice(0, 2)).toEqual(['2026-11-14', '2026-11-13']);
  });
});

describe('buildRouteView schedule', () => {
  it("lists tomorrow's flights by scheduled departure in origin local time, unknown times last", () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'XY270', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T11:25:00Z' }),
        obs({ flightNumber: 'SV312', scheduledDate: '2026-11-16' }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' }),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T10:10:00Z' }),
        obs({ flightNumber: 'F3608', scheduledDate: '2026-11-14', scheduledDepartureUtc: '2026-11-14T13:05:00Z' }),
      ]),
      TODAY,
    );
    expect(view.tomorrow).toBe('2026-11-16');
    expect(view.schedule.map((r) => [r.flightNumber, r.airline, r.scheduledDeparture])).toEqual([
      ['SV310', 'SV', '10:35'],
      ['XY274', 'XY', '12:10'],
      ['XY270', 'XY', '13:25'],
      ['SV312', 'SV', undefined],
    ]);
  });
  it("orders history columns like tomorrow's schedule, followed by flights flown recently but not tomorrow", () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'XY270', scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T11:57:00Z', arrived: true }),
        obs({ flightNumber: 'F3608', scheduledDate: '2026-11-13', runwayTakeoffUtc: '2026-11-13T13:15:00Z', arrived: true }),
        obs({ flightNumber: 'XY270', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T11:25:00Z' }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' }),
        obs({ flightNumber: 'SV999', scheduledDate: '2026-10-01', runwayTakeoffUtc: '2026-10-01T08:35:00Z', arrived: true }),
      ]),
      TODAY,
    );
    expect(view.historyFlights).toEqual(['SV310', 'XY270', 'F3608']);
    expect(view.history[0]?.rows[0]?.cells.map((c) => c.flightNumber)).toEqual(['SV310', 'XY270', 'F3608']);
  });
  it('leaves out a flight that does not operate tomorrow', () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' }),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-16', notOperating: true }),
      ]),
      TODAY,
    );
    expect(view.schedule.map((r) => r.flightNumber)).toEqual(['SV310']);
  });
  it('flags a flight first seen today as new', () => {
    const view = buildRouteView(
      cairo(
        [
          obs({ flightNumber: 'F3610', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T16:20:00Z' }),
          obs({ flightNumber: 'SV310', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' }),
        ],
        { F3610: TODAY, SV310: '2026-11-14' },
      ),
      TODAY,
    );
    expect(view.schedule.map((r) => [r.flightNumber, r.isNew])).toEqual([
      ['SV310', false],
      ['F3610', true],
    ]);
  });
  it('flags nothing as new on the first day of tracking', () => {
    const view = buildRouteView(
      cairo(
        [
          obs({ flightNumber: 'F3610', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T16:20:00Z' }),
          obs({ flightNumber: 'SV310', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' }),
        ],
        { F3610: TODAY, SV310: TODAY, XY270: TODAY, XY274: TODAY },
      ),
      TODAY,
    );
    expect(view.schedule.map((r) => r.isNew)).toEqual([false, false]);
  });
});

/** Confirmed operation days for `flightNumber` on each listed day of November 2026, taking off 09:00Z. */
function confirmedNov(flightNumber: string, days: number[]): Observation[] {
  return days.map((d) => {
    const date = `2026-11-${String(d).padStart(2, '0')}`;
    return obs({ flightNumber, scheduledDate: date, runwayTakeoffUtc: `${date}T09:00:00Z`, arrived: true });
  });
}

function tomorrowOf(flightNumber: string): Observation {
  return obs({ flightNumber, scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T08:35:00Z' });
}

function streakOf(view: RouteView, flightNumber: string) {
  return view.schedule.find((r) => r.flightNumber === flightNumber)?.streak;
}

describe('buildRouteView streak', () => {
  it('counts consecutive direct operations up to yesterday; a diversion resets it', () => {
    const view = buildRouteView(
      cairo([
        tomorrowOf('SV310'),
        ...confirmedNov('SV310', [7, 8]),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-09', runwayTakeoffUtc: '2026-11-09T09:03:00Z', diverted: true, arrived: true }),
        ...confirmedNov('SV310', [10, 11, 12, 13, 14]),
      ]),
      TODAY,
    );
    expect(streakOf(view, 'SV310')).toEqual({ days: 5, since: '2026-11-10' });
  });
  it('is reset by a cancellation', () => {
    const view = buildRouteView(
      cairo([
        tomorrowOf('XY274'),
        ...confirmedNov('XY274', [10, 11]),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-12', cancelled: true }),
        ...confirmedNov('XY274', [13, 14]),
      ]),
      TODAY,
    );
    expect(streakOf(view, 'XY274')).toEqual({ days: 2, since: '2026-11-13' });
  });

  it('is reset by a day without confirmed data', () => {
    const view = buildRouteView(cairo([tomorrowOf('XY270'), ...confirmedNov('XY270', [8, 9, 10, 12, 13, 14])]), TODAY);
    expect(streakOf(view, 'XY270')).toEqual({ days: 3, since: '2026-11-12' });
  });

  it('is zero when yesterday was not a direct operation', () => {
    const view = buildRouteView(
      cairo([tomorrowOf('SV310'), ...confirmedNov('SV310', [12, 13]), obs({ flightNumber: 'SV310', scheduledDate: '2026-11-14', cancelled: true })]),
      TODAY,
    );
    expect(streakOf(view, 'SV310')).toEqual({ days: 0 });
  });
  it('ends at the latest completed day: a flight still awaiting arrival confirmation neither counts nor resets', () => {
    const view = buildRouteView(
      cairo([
        tomorrowOf('XY270'),
        ...confirmedNov('XY270', [11, 12, 13]),
        obs({ flightNumber: 'XY270', scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T22:30:00Z' }),
      ]),
      TODAY,
    );
    expect(streakOf(view, 'XY270')).toEqual({ days: 3, since: '2026-11-11' });
  });
  it('skips days the flight does not operate: they neither count nor reset', () => {
    const view = buildRouteView(
      cairo([
        tomorrowOf('XY274'),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-10', cancelled: true }),
        ...confirmedNov('XY274', [11, 13]),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-12', notOperating: true }),
        obs({ flightNumber: 'XY274', scheduledDate: '2026-11-14', notOperating: true }),
      ]),
      TODAY,
    );
    expect(streakOf(view, 'XY274')).toEqual({ days: 2, since: '2026-11-11' });
  });
  it('counts a landing with an unknown runway time as a direct operation', () => {
    const view = buildRouteView(
      cairo([tomorrowOf('SV310'), ...confirmedNov('SV310', [12, 14]), obs({ flightNumber: 'SV310', scheduledDate: '2026-11-13', arrived: true })]),
      TODAY,
    );
    expect(streakOf(view, 'SV310')).toEqual({ days: 3, since: '2026-11-12' });
  });

  it('runs past the start of the history and across a takeoff after midnight', () => {
    const october = [27, 28, 29, 30, 31].map((d) =>
      obs({ flightNumber: 'XY270', scheduledDate: `2026-10-${d}`, runwayTakeoffUtc: `2026-10-${d}T11:30:00Z`, arrived: true }),
    );
    const view = buildRouteView(
      cairo([
        tomorrowOf('XY270'),
        obs({ flightNumber: 'XY270', scheduledDate: '2026-10-26', cancelled: true }),
        ...october,
        ...confirmedNov('XY270', [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14]),
        obs({ flightNumber: 'XY270', scheduledDate: '2026-11-07', runwayTakeoffUtc: '2026-11-07T22:17:00Z', arrived: true }),
      ]),
      TODAY,
    );
    expect(streakOf(view, 'XY270')).toEqual({ days: 19, since: '2026-10-27' });
  });
});

describe('buildRouteView fares', () => {
  const fare = (airline: string, lowestPriceSar: number, travelDate = '2026-11-16') => ({
    airline,
    airlineName: airline,
    lowestPriceSar,
    travelDate,
    checkedAt: '2026-11-15T21:30:00Z',
  });
  const sched = (flightNumber: string) =>
    obs({ flightNumber, scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T09:00:00Z' });

  it('lists tomorrow fares cheapest first and ignores fares for other dates', () => {
    const data = { ...cairo([sched('SV312'), sched('XY274')]), fares: [fare('SV', 1682), fare('XY', 879), fare('NP', 799), fare('F3', 500, '2026-11-15')] };
    const view = buildRouteView(data, TODAY);
    expect(view.fares.map((f) => [f.airline, f.lowestPriceSar])).toEqual([
      ['NP', 799],
      ['XY', 879],
      ['SV', 1682],
    ]);
    expect(view.fares[0]).toMatchObject({ airlineName: 'NP', checkedAt: '2026-11-15T21:30:00Z' });
  });

  it('shows a scheduled airline without a fare as unpriced, after the priced ones', () => {
    const data = { ...cairo([sched('SV312'), sched('XY274'), sched('F3608')]), fares: [fare('XY', 879)] };
    const view = buildRouteView(data, TODAY);
    expect(view.fares.map((f) => [f.airline, f.lowestPriceSar])).toEqual([
      ['XY', 879],
      ['F3', undefined],
      ['SV', undefined],
    ]);
  });

  it('works on an old snapshot without fares', () => {
    expect(buildRouteView(cairo([sched('XY274')]), TODAY).fares.map((f) => f.airline)).toEqual(['XY']);
  });
});

describe('buildRouteView untracked flights', () => {
  const sched = (flightNumber: string, source = 'aerodatabox') =>
    obs({ flightNumber, scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T10:00:00Z', source });
  const actual = (flightNumber: string) =>
    obs({ flightNumber, scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T09:14:00Z', arrived: true, source: 'aviationstack' });
  const firstSeen = { RX320: '2026-11-01' };

  it('flags a flight with no actuals-source observation while others are tracked', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('RX320'), actual('SV310')], firstSeen), TODAY);
    expect(view.untrackedFlights).toEqual(['RX320']);
    expect(view.schedule.find((r) => r.flightNumber === 'RX320')?.tracked).toBe(false);
  });

  it('leaves a flight with an actuals-source fact tracked', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('RX320'), actual('SV310')], firstSeen), TODAY);
    expect(view.schedule.find((r) => r.flightNumber === 'SV310')?.tracked).toBe(true);
  });

  it('treats nothing as untracked when the route has no actuals observations at all', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('RX320')], firstSeen), TODAY);
    expect(view.untrackedFlights).toEqual([]);
    expect(view.schedule.every((r) => r.tracked)).toBe(true);
  });

  it('keeps untracked flights in the history columns, so they show as never observed', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('RX320'), actual('SV310')], firstSeen), TODAY);
    expect(view.historyFlights).toEqual(['RX320', 'SV310']);
  });
});

describe('buildRouteView dormant flights', () => {
  const sched = (flightNumber: string, date = '2026-11-16') =>
    obs({ flightNumber, scheduledDate: date, scheduledDepartureUtc: `${date}T10:00:00Z` });
  const flown = (flightNumber: string, date = '2026-11-14') =>
    obs({ flightNumber, scheduledDate: date, runwayTakeoffUtc: `${date}T09:14:00Z`, arrived: true, source: 'aviationstack' });
  const cancelled = (flightNumber: string, date: string) =>
    obs({ flightNumber, scheduledDate: date, cancelled: true, source: 'aviationstack' });
  const firstSeen = { MS648: '2026-10-01', RX320: '2026-10-01' };

  it('hides a flight no source saw take off in the history window, even when its airline is covered', () => {
    const view = buildRouteView(
      cairo([sched('SV310'), sched('MS648'), sched('RX320'), flown('SV310'), flown('MS651'), cancelled('MS648', '2026-11-13')], firstSeen),
      TODAY,
    );
    expect(view.schedule.map((r) => r.flightNumber)).toEqual(['SV310']);
    expect(view.historyFlights).toEqual(['SV310', 'MS651']);
    expect(view.dormantFlights).toEqual(['MS648', 'RX320']);
    expect(view.fares.map((f) => f.airline)).toEqual(['SV']);
  });

  it('shows it again once a takeoff of that flight number is seen', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('MS648'), flown('SV310'), flown('MS648', '2026-11-03')], firstSeen), TODAY);
    expect(view.schedule.map((r) => r.flightNumber)).toEqual(['MS648', 'SV310']);
    expect(view.dormantFlights).toEqual([]);
  });

  it('hides it again once its last takeoff leaves the history window', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('MS648'), flown('SV310'), flown('MS648', '2026-10-29')], firstSeen), TODAY);
    expect(view.dormantFlights).toEqual(['MS648']);
  });

  it('keeps showing a flight added since tracking began, while it has had under 16 days to be seen', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('MS648'), flown('SV310')], { MS648: '2026-11-10' }), TODAY);
    expect(view.schedule.map((r) => r.flightNumber)).toEqual(['MS648', 'SV310']);
  });

  it('hides nothing when no source reported any actuals on the route', () => {
    const view = buildRouteView(cairo([sched('SV310'), sched('MS648')], firstSeen), TODAY);
    expect(view.dormantFlights).toEqual([]);
  });
});

describe('buildRouteView delay vs schedule', () => {
  /** One operation day: scheduled at `sched` UTC and off the runway `late` minutes later. */
  const day = (flightNumber: string, date: string, sched: string, late: number | null) =>
    obs({
      flightNumber,
      scheduledDate: date,
      scheduledDepartureUtc: `${date}T${sched}:00Z`,
      ...(late !== null && {
        runwayTakeoffUtc: new Date(Date.parse(`${date}T${sched}:00Z`) + late * 60_000).toISOString().replace('.000', ''),
        arrived: true,
      }),
    });
  const tomorrow = (flightNumber: string, sched = '08:35') => day(flightNumber, '2026-11-16', sched, null);
  const nov = (flightNumber: string, delays: (number | null)[], sched = '08:35') =>
    delays.map((late, i) => day(flightNumber, `2026-11-${String(14 - i).padStart(2, '0')}`, sched, late));

  it('gives each day its delay in whole minutes: runway takeoff minus scheduled departure', () => {
    const view = buildRouteView(
      cairo([obs({ flightNumber: 'SV310', scheduledDate: '2026-11-14', scheduledDepartureUtc: '2026-11-14T08:35:00Z', runwayTakeoffUtc: '2026-11-14T09:14:00Z', arrived: true })]),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'SV310')).toEqual({ flightNumber: 'SV310', status: 'confirmed', takeoffTime: '11:14', delayMinutes: 39 });
  });

  it('counts a takeoff after midnight against its scheduled day', () => {
    const view = buildRouteView(
      cairo([obs({ flightNumber: 'XY270', scheduledDate: '2026-11-07', scheduledDepartureUtc: '2026-11-07T11:25:00Z', runwayTakeoffUtc: '2026-11-07T22:17:00Z', arrived: true })]),
      TODAY,
    );
    expect(cell(view, '2026-11-07', 'XY270')?.delayMinutes).toBe(652);
  });

  it('is negative for an early takeoff', () => {
    const view = buildRouteView(cairo(nov('SV310', [-3])), TODAY);
    expect(cell(view, '2026-11-14', 'SV310')?.delayMinutes).toBe(-3);
  });

  it('has no delay when the scheduled departure or the takeoff is unknown', () => {
    const view = buildRouteView(
      cairo([
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-14', runwayTakeoffUtc: '2026-11-14T09:14:00Z', arrived: true }),
        obs({ flightNumber: 'SV310', scheduledDate: '2026-11-13', scheduledDepartureUtc: '2026-11-13T08:35:00Z', arrived: true }),
      ]),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'SV310')).not.toHaveProperty('delayMinutes');
    expect(cell(view, '2026-11-13', 'SV310')).not.toHaveProperty('delayMinutes');
  });

  it('summarises each flight: median delay, share within 15 minutes, worst delay and sample days', () => {
    const view = buildRouteView(cairo([...nov('SV310', [10, 40, 20, null, 139, -2])]), TODAY);
    expect(view.punctuality.SV310).toEqual({ typicalDelayMinutes: 20, onTimeShare: 0.4, worstDelayMinutes: 139, sampleDays: 5 });
  });

  it('takes the mean of the two middle delays as the median of an even sample, rounded', () => {
    const view = buildRouteView(cairo(nov('SV310', [10, 40, 21, 30])), TODAY);
    expect(view.punctuality.SV310?.typicalDelayMinutes).toBe(26);
  });

  it('has no punctuality for a flight without any delay', () => {
    const view = buildRouteView(cairo([tomorrow('SV310'), ...nov('SV310', [null, null])]), TODAY);
    expect(view.punctuality).not.toHaveProperty('SV310');
  });

  it('names as most punctual the flight of tomorrow with the lowest typical delay over at least 8 days', () => {
    const eight = (d: number) => Array<number>(8).fill(d);
    const view = buildRouteView(
      cairo([
        tomorrow('SV310'),
        tomorrow('XY270', '11:25'),
        tomorrow('XY274', '10:10'),
        ...nov('SV310', eight(30)),
        ...nov('XY270', eight(12), '11:25'),
        // Lower, but over too few days to count.
        ...nov('XY274', [1, 1, 1], '10:10'),
        // Not flying tomorrow.
        ...nov('SV312', eight(0), '17:55'),
      ]),
      TODAY,
    );
    expect(view.mostPunctual).toBe('XY270');
  });

  it('falls back to the flight with the most days when none has 8', () => {
    const view = buildRouteView(
      cairo([tomorrow('SV310'), tomorrow('XY270', '11:25'), ...nov('SV310', [30, 30, 30]), ...nov('XY270', [5, 5], '11:25')]),
      TODAY,
    );
    expect(view.mostPunctual).toBe('SV310');
  });

  it('names no most punctual flight without any delay', () => {
    expect(buildRouteView(cairo([tomorrow('SV310')]), TODAY).mostPunctual).toBeUndefined();
  });
});

describe('delayTier', () => {
  it.each([
    [-3, 'early'],
    [0, 'on-time'],
    [15, 'on-time'],
    [16, 'moderate'],
    [45, 'moderate'],
    [46, 'late'],
    [120, 'late'],
    [121, 'very-late'],
  ] as const)('puts %i minutes in %s', (minutes, tier) => {
    expect(delayTier(minutes)).toBe(tier);
  });
});

describe('buildRouteView not observed', () => {
  /** A takeoff and landing the actuals source reported, observed the next morning. */
  const flown = (flightNumber: string, date: string, late = 10) =>
    obs({
      flightNumber,
      scheduledDate: date,
      scheduledDepartureUtc: `${date}T08:00:00Z`,
      runwayTakeoffUtc: `${date}T08:${String(late).padStart(2, '0')}:00Z`,
      arrived: true,
      source: 'aviationstack',
      observedAt: `${addOne(date)}T22:30:00Z`,
    });
  const scheduled = (flightNumber: string, date: string) =>
    obs({ flightNumber, scheduledDate: date, scheduledDepartureUtc: `${date}T10:00:00Z` });
  function addOne(date: string): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  /** Added after tracking began and within the history window, so never-observed flights are still shown (not dormant). */
  const firstSeen = { XY264: '2026-11-01', SV418: '2026-11-01', RX320: '2026-11-01', E5101: '2026-11-01' };
  const covered = ['2026-11-12', '2026-11-13', '2026-11-14'];

  it('marks a scheduled flight of a covered airline that the actuals source did not report on a covered day as not-observed', () => {
    const view = buildRouteView(
      cairo([...covered.map((d) => flown('XY270', d)), ...covered.map((d) => scheduled('XY264', d))], firstSeen),
      TODAY,
    );
    expect(cell(view, '2026-11-14', 'XY264')).toEqual({ flightNumber: 'XY264', status: 'not-observed' });
    expect(cell(view, '2026-11-12', 'XY264')?.status).toBe('not-observed');
  });

  it('also marks a known flight with no observation at all on a covered day as not-observed', () => {
    const view = buildRouteView(cairo([...covered.map((d) => flown('XY270', d)), scheduled('XY264', '2026-11-14')], firstSeen), TODAY);
    expect(cell(view, '2026-11-13', 'XY264')?.status).toBe('not-observed');
  });

  it('keeps unconfirmed on days the actuals source did not cover', () => {
    const view = buildRouteView(cairo([...covered.map((d) => flown('XY270', d)), scheduled('XY264', '2026-11-10')], firstSeen), TODAY);
    expect(cell(view, '2026-11-10', 'XY264')?.status).toBe('unconfirmed');
    expect(cell(view, '2026-11-11', 'XY264')?.status).toBe('unconfirmed');
  });

  it('does not count a day the actuals source only saw before it was over', () => {
    const early = obs({ ...flown('XY270', '2026-11-14'), observedAt: '2026-11-14T12:00:00Z' });
    const view = buildRouteView(cairo([early, scheduled('XY264', '2026-11-14')], firstSeen), TODAY);
    expect(cell(view, '2026-11-14', 'XY264')?.status).toBe('unconfirmed');
  });

  it('keeps unconfirmed when the actuals source listed the flight without a takeoff, arrival or cancellation', () => {
    const listed = obs({ flightNumber: 'XY264', scheduledDate: '2026-11-14', source: 'aviationstack', observedAt: '2026-11-15T22:30:00Z' });
    const view = buildRouteView(cairo([...covered.map((d) => flown('XY270', d)), listed], firstSeen), TODAY);
    expect(cell(view, '2026-11-14', 'XY264')?.status).toBe('unconfirmed');
  });

  it('keeps explicit cancellations, days before first seen and days not operating', () => {
    const view = buildRouteView(
      cairo(
        [
          ...covered.map((d) => flown('XY270', d)),
          obs({ flightNumber: 'XY264', scheduledDate: '2026-11-12', cancelled: true }),
          obs({ flightNumber: 'XY264', scheduledDate: '2026-11-13', notOperating: true }),
          scheduled('XY264', '2026-11-14'),
          scheduled('SV418', '2026-11-14'),
          flown('SV310', '2026-11-14'),
        ],
        { ...firstSeen, SV418: '2026-11-14' },
      ),
      TODAY,
    );
    expect(cell(view, '2026-11-12', 'XY264')?.status).toBe('cancelled');
    expect(cell(view, '2026-11-13', 'XY264')?.status).toBe('not-scheduled');
    expect(cell(view, '2026-11-13', 'SV418')?.status).toBe('not-scheduled');
    expect(cell(view, '2026-11-14', 'SV418')?.status).toBe('not-observed');
  });

  it('keeps a flight tracked when its airline is covered, and untracked only when its airline has no actuals', () => {
    const view = buildRouteView(
      cairo(
        [
          flown('XY270', '2026-11-14'),
          scheduled('XY264', '2026-11-14'),
          scheduled('XY264', '2026-11-16'),
          scheduled('RX320', '2026-11-16'),
          scheduled('E5101', '2026-11-16'),
          scheduled('XY270', '2026-11-16'),
        ],
        firstSeen,
      ),
      TODAY,
    );
    expect(view.untrackedFlights).toEqual(['E5101', 'RX320']);
    expect(view.schedule.find((r) => r.flightNumber === 'XY264')?.tracked).toBe(true);
    expect(view.historyFlights).toContain('XY264');
    expect(view.historyFlights).toContain('RX320');
  });

  it('gives the share of covered days observed, with no delay summary when there are no delays', () => {
    const view = buildRouteView(
      cairo(
        [
          ...covered.map((d) => flown('XY270', d)),
          ...covered.map((d) => scheduled('XY264', d)),
          flown('SV310', '2026-11-14', 30),
          obs({ flightNumber: 'SV310', scheduledDate: '2026-11-12', cancelled: true, source: 'aviationstack', observedAt: '2026-11-13T22:30:00Z' }),
        ],
        firstSeen,
      ),
      TODAY,
    );
    expect(view.punctuality.XY264).toEqual({ sampleDays: 0, observedShare: 0, coveredDays: 3, notObservedDays: 3 });
    expect(view.punctuality.SV310).toMatchObject({ typicalDelayMinutes: 30, sampleDays: 1, coveredDays: 3, notObservedDays: 1 });
    expect(view.punctuality.SV310?.observedShare).toBeCloseTo(2 / 3);
    expect(view.punctuality.XY270).toMatchObject({ observedShare: 1, coveredDays: 3, notObservedDays: 0 });
  });

  it('never names a flight without delays as most punctual', () => {
    const view = buildRouteView(
      cairo([...covered.map((d) => flown('XY270', d)), ...covered.map((d) => scheduled('XY264', d)), tomorrowOf('XY264'), tomorrowOf('XY270')], firstSeen),
      TODAY,
    );
    expect(view.mostPunctual).toBe('XY270');
  });

  it('resets a streak', () => {
    const view = buildRouteView(
      cairo([tomorrowOf('XY270'), flown('XY270', '2026-11-12'), flown('XY270', '2026-11-14'), flown('SV310', '2026-11-13')], firstSeen),
      TODAY,
    );
    expect(cell(view, '2026-11-13', 'XY270')?.status).toBe('not-observed');
    expect(streakOf(view, 'XY270')).toEqual({ days: 1, since: '2026-11-14' });
  });
});

describe('buildRouteView flies elsewhere', () => {
  const flown = (flightNumber: string, date: string) =>
    obs({
      flightNumber,
      scheduledDate: date,
      scheduledDepartureUtc: `${date}T08:00:00Z`,
      runwayTakeoffUtc: `${date}T08:10:00Z`,
      arrived: true,
      source: 'aviationstack',
      observedAt: `${date}T23:30:00Z`,
    });
  const scheduled = (flightNumber: string, date: string) =>
    obs({ flightNumber, scheduledDate: date, scheduledDepartureUtc: `${date}T13:10:00Z` });
  const covered = ['2026-11-12', '2026-11-13', '2026-11-14'];
  const toElq = {
    checkedAt: '2026-11-14T22:30:00Z',
    elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-15', lastTakeoff: { date: '2026-11-14', scheduled: '15:10', runway: '15:16' } },
  };
  const withChecks = (data: RouteData, flightChecks: RouteData['flightChecks']): RouteData => ({ ...data, flightChecks });
  const base = (extra: Observation[] = []) =>
    cairo([...covered.map((d) => flown('XY270', d)), ...covered.map((d) => scheduled('XY268', d)), scheduled('XY268', '2026-11-10'), ...extra], {
      XY268: '2026-10-01',
    });

  it('gives a never-observed flight with a flies-elsewhere fact the status elsewhere on its covered days', () => {
    const view = buildRouteView(withChecks(base(), { XY268: toElq }), TODAY);
    expect(cell(view, '2026-11-14', 'XY268')).toEqual({ flightNumber: 'XY268', status: 'elsewhere' });
    expect(cell(view, '2026-11-12', 'XY268')?.status).toBe('elsewhere');
    // Not covered by the actuals source: still unconfirmed.
    expect(cell(view, '2026-11-10', 'XY268')?.status).toBe('unconfirmed');
    expect(view.elsewhere).toEqual({
      XY268: { airport: 'ELQ', end: 'destination', lastTakeoff: { date: '2026-11-14', time: '15:16', scheduled: '15:10', delayMinutes: 6 } },
    });
  });

  it('does not count it as not observed', () => {
    const view = buildRouteView(withChecks(base(), { XY268: toElq }), TODAY);
    expect(view.punctuality.XY268).toBeUndefined();
    expect(view.historyFlights).toContain('XY268');
  });

  it('names the real departure airport when the origin is the one that differs, with an early takeoff as negative', () => {
    const fromMed = { checkedAt: '2026-11-14T22:30:00Z', elsewhere: { depIata: 'MED', arrIata: 'RUH', observedDate: '2026-11-14', lastTakeoff: { date: '2026-11-14', scheduled: '12:35', runway: '12:31' } } };
    expect(buildRouteView(withChecks(base(), { XY268: fromMed }), TODAY).elsewhere.XY268).toEqual({
      airport: 'MED',
      end: 'origin',
      lastTakeoff: { date: '2026-11-14', time: '12:31', scheduled: '12:35', delayMinutes: -4 },
    });
  });

  it('counts a last takeoff after midnight against its scheduled day, and has none until one is seen', () => {
    const late = { ...toElq, elsewhere: { ...toElq.elsewhere, lastTakeoff: { date: '2026-11-14', scheduled: '23:50', runway: '00:20' } } };
    expect(buildRouteView(withChecks(base(), { XY268: late }), TODAY).elsewhere.XY268?.lastTakeoff?.delayMinutes).toBe(30);
    const noTakeoff = { checkedAt: toElq.checkedAt, elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-15' } };
    expect(buildRouteView(withChecks(base(), { XY268: noTakeoff }), TODAY).elsewhere.XY268).toEqual({ airport: 'ELQ', end: 'destination' });
  });

  it('ignores the fact once the flight is observed on the route, and a check that found nothing changes nothing', () => {
    const observed = buildRouteView(withChecks(base([flown('XY268', '2026-11-13')]), { XY268: toElq }), TODAY);
    expect(observed.elsewhere).toEqual({});
    expect(cell(observed, '2026-11-14', 'XY268')?.status).toBe('not-observed');
    const nothing = buildRouteView(withChecks(base(), { XY268: { checkedAt: toElq.checkedAt } }), TODAY);
    expect(nothing.elsewhere).toEqual({});
    expect(nothing.dormantFlights).toEqual(['XY268']);
  });

  it('resets a streak', () => {
    const view = buildRouteView(withChecks(base([obs({ flightNumber: 'XY268', scheduledDate: '2026-11-16', scheduledDepartureUtc: '2026-11-16T13:10:00Z' })]), { XY268: toElq }), TODAY);
    expect(view.schedule.find((r) => r.flightNumber === 'XY268')?.streak).toEqual({ days: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { buildRouteView } from '../domain';
import type { Observation, RouteData } from '../domain';
import { parseFlightCheck } from '../sources/aviationstack';
import asXy264 from '../sources/fixtures/as-flight-xy264.json';
import asXy268 from '../sources/fixtures/as-flight-xy268.json';
import { MAX_FLIGHT_CHECKS, applyFlightCheck, planFlightChecks } from './flightChecks';

// The 22:30Z run: 00:30 on 16 November in Cairo.
const NOW = new Date('2026-11-15T22:30:00Z');
const AT = NOW.toISOString();
const DAYS = ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'];

const sched = (flightNumber: string, date: string): Observation => ({
  flightNumber,
  scheduledDate: date,
  scheduledDepartureUtc: `${date}T13:10:00Z`,
  source: 'aerodatabox',
  observedAt: `${date}T03:00:00Z`,
});
const flown = (flightNumber: string, date: string): Observation => ({
  flightNumber,
  scheduledDate: date,
  scheduledDepartureUtc: `${date}T08:00:00Z`,
  runwayTakeoffUtc: `${date}T08:12:00Z`,
  arrived: true,
  source: 'aviationstack',
  observedAt: `${date}T22:30:00Z`,
});

/** CAI→RUH with XY270 seen taking off every day and the given flights only ever scheduled. */
function cairo(neverObserved: string[], flightChecks?: RouteData['flightChecks']): RouteData {
  const observations = DAYS.flatMap((d) => [flown('XY270', d), ...neverObserved.map((f) => sched(f, d))]);
  const firstSeen = Object.fromEntries(['XY270', ...neverObserved].map((f) => [f, '2026-10-01']));
  return { id: 'CAI-RUH', origin: 'CAI', destination: 'RUH', originTimeZone: 'Africa/Cairo', firstSeen, observations, ...(flightChecks && { flightChecks }) };
}
const riyadh = (neverObserved: string[], flightChecks?: RouteData['flightChecks']): RouteData => ({
  ...cairo(neverObserved, flightChecks),
  id: 'RUH-CAI',
  origin: 'RUH',
  destination: 'CAI',
  originTimeZone: 'Asia/Riyadh',
});

describe('planFlightChecks', () => {
  it('picks the tracked flights never observed taking off on any covered day, not the observed ones', () => {
    expect(planFlightChecks([cairo(['XY268', 'XY264'])], NOW)).toEqual([
      { route: 'CAI-RUH', flightNumber: 'XY264' },
      { route: 'CAI-RUH', flightNumber: 'XY268' },
    ]);
  });

  it('re-checks a flight only when its last check is at least 7 days old (origin local dates)', () => {
    const checks = {
      // 9 Nov 00:30 Cairo: 7 days before 16 Nov.
      XY264: { checkedAt: '2026-11-08T22:30:00Z' },
      // 9 Nov 00:45 Cairo would still be due; 10 Nov is not.
      XY268: { checkedAt: '2026-11-09T22:30:00Z' },
    };
    expect(planFlightChecks([cairo(['XY268', 'XY264'], checks)], NOW)).toEqual([{ route: 'CAI-RUH', flightNumber: 'XY264' }]);
  });

  it('waits longer after each quiet check: 7 days after one, 14 after two, 30 after three or more', () => {
    // NOW is 16 Nov in Cairo. Each flight was last checked N days before.
    const at = (daysBefore: number, quietChecks?: number) => ({
      checkedAt: new Date(Date.parse('2026-11-15T22:30:00Z') - daysBefore * 86400e3).toISOString(),
      ...(quietChecks !== undefined && { quietChecks }),
    });
    const checks = {
      XY201: at(7, 1), // due
      XY202: at(13, 2), // not yet
      XY203: at(14, 2), // due
      XY204: at(29, 3), // not yet
      XY205: at(30, 5), // due
      XY206: at(7), // a check from before quiet counts: 7 days, due
      XY207: at(7, 0), // the last check found it on the route: 7 days, due
    };
    expect(planFlightChecks([cairo(Object.keys(checks), checks)], NOW).map((c) => c.flightNumber).sort()).toEqual(['XY201', 'XY203', 'XY205', 'XY206', 'XY207']);
  });

  it('keeps re-checking a flight known to fly elsewhere while it is never seen on the route', () => {
    const elsewhere = { checkedAt: '2026-11-01T22:30:00Z', elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-02' } };
    const route = cairo(['XY268'], { XY268: elsewhere });
    expect(buildRouteView(route, '2026-11-16').elsewhere).toHaveProperty('XY268');
    expect(planFlightChecks([route], NOW)).toEqual([{ route: 'CAI-RUH', flightNumber: 'XY268' }]);
  });

  it('checks at most 6 flights a run across both routes, never-checked first, then the oldest check', () => {
    const many = ['XY201', 'XY202', 'XY203', 'XY204'];
    const plan = planFlightChecks(
      [cairo(many, { XY201: { checkedAt: '2026-11-01T22:30:00Z' }, XY202: { checkedAt: '2026-10-20T22:30:00Z' } }), riyadh(['XY267', 'XY263', 'XY261'])],
      NOW,
    );
    expect(MAX_FLIGHT_CHECKS).toBe(6);
    expect(plan).toEqual([
      { route: 'CAI-RUH', flightNumber: 'XY203' },
      { route: 'CAI-RUH', flightNumber: 'XY204' },
      { route: 'RUH-CAI', flightNumber: 'XY261' },
      { route: 'RUH-CAI', flightNumber: 'XY263' },
      { route: 'RUH-CAI', flightNumber: 'XY267' },
      { route: 'CAI-RUH', flightNumber: 'XY202' },
    ]);
  });

  it('checks nothing on a route without actuals, where no day is covered', () => {
    const route: RouteData = { ...cairo([]), observations: DAYS.map((d) => sched('XY268', d)), firstSeen: { XY268: '2026-10-01' } };
    expect(planFlightChecks([route], NOW)).toEqual([]);
  });
});

describe('applyFlightCheck', () => {
  const query = { flightNumber: 'XY268', origin: 'CAI', destination: 'RUH', observedAt: AT };

  it('records a flight flying elsewhere with its check time and latest takeoff', () => {
    const next = applyFlightCheck(cairo(['XY268']), 'XY268', parseFlightCheck(asXy268, query), NOW);
    expect(next.flightChecks).toEqual({
      XY268: {
        checkedAt: AT,
        elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-16', lastTakeoff: { date: '2026-11-15', scheduled: '15:10', runway: '15:16' } },
        quietChecks: 1,
      },
    });
    expect(next.observations).toEqual(cairo(['XY268']).observations);
    expect(buildRouteView(next, '2026-11-16').elsewhere.XY268).toMatchObject({ airport: 'ELQ', end: 'destination', lastTakeoff: { delayMinutes: 6 } });
  });

  it('records only the check time when no rows were found, keeping an earlier fact', () => {
    const nothing = parseFlightCheck(asXy264, { ...query, flightNumber: 'XY264' });
    expect(applyFlightCheck(cairo(['XY264']), 'XY264', nothing, NOW).flightChecks).toEqual({ XY264: { checkedAt: AT, quietChecks: 1 } });
    const earlier = { checkedAt: '2026-11-01T22:30:00Z', elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-01' } };
    expect(applyFlightCheck(cairo(['XY268'], { XY268: earlier }), 'XY268', { onRoute: [] }, NOW).flightChecks).toEqual({
      // The earlier check predates quiet counts: it counts as one.
      XY268: { checkedAt: AT, elsewhere: earlier.elsewhere, quietChecks: 2 },
    });
  });

  it('keeps the earlier last takeoff when the new rows elsewhere have none yet', () => {
    const earlier = {
      checkedAt: '2026-11-01T22:30:00Z',
      elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-01', lastTakeoff: { date: '2026-11-01', scheduled: '15:10', runway: '15:30' } },
    };
    const result = { onRoute: [], elsewhere: { depIata: 'CAI', arrIata: 'ELQ', observedDate: '2026-11-16' } };
    expect(applyFlightCheck(cairo(['XY268'], { XY268: earlier }), 'XY268', result, NOW).flightChecks?.XY268).toEqual({
      checkedAt: AT,
      elsewhere: { ...result.elsewhere, lastTakeoff: earlier.elsewhere.lastTakeoff },
      quietChecks: 2,
    });
  });

  it('folds rows on the route in as actuals, so the flight is observed and no longer a candidate', () => {
    const takeoff: Observation = { ...flown('XY268', '2026-11-15'), observedAt: AT };
    const next = applyFlightCheck(cairo(['XY268']), 'XY268', { onRoute: [takeoff] }, NOW);
    expect(next.observations).toContainEqual(takeoff);
    expect(next.flightChecks).toEqual({ XY268: { checkedAt: AT, quietChecks: 0 } });
    expect(planFlightChecks([next], new Date('2026-11-30T22:30:00Z'))).toEqual([]);
  });
});

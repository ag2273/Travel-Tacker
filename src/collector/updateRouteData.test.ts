import { describe, expect, it } from 'vitest';
import { buildRouteView } from '../domain';
import type { Observation, RouteData, RouteView } from '../domain';
import { parseFidsDepartures } from '../sources/aerodatabox';
import { parseFlights } from '../sources/aviationstack';
import adbHecaYesterday from '../sources/fixtures/adb-heca-yesterday.json';
import adbOerkYesterday from '../sources/fixtures/adb-oerk-yesterday.json';
import asCaiRuh from '../sources/fixtures/as-cai-ruh.json';
import asRuhCai from '../sources/fixtures/as-ruh-cai.json';
import { updateRouteData } from './updateRouteData';

// 21:00 in Cairo on 15 November.
const NOW = new Date('2026-11-15T19:00:00Z');
const AT = NOW.toISOString();

function sched(flightNumber: string, scheduledDate: string, utcTime: string, observedAt = AT): Observation {
  return { flightNumber, scheduledDate, scheduledDepartureUtc: `${scheduledDate}T${utcTime}:00Z`, source: 'aerodatabox', observedAt };
}

function route(observations: Observation[], firstSeen: Record<string, string> = {}): RouteData {
  return { id: 'CAI-RUH', origin: 'CAI', destination: 'RUH', originTimeZone: 'Africa/Cairo', firstSeen, observations };
}

describe('updateRouteData', () => {
  it('appends new observations and records flights never seen before as first seen today', () => {
    const old = sched('SV310', '2026-11-15', '08:35', '2026-11-14T19:00:00Z');
    const next = updateRouteData(route([old], { SV310: '2026-09-01' }), { observations: [sched('SV310', '2026-11-16', '08:35'), sched('F3610', '2026-11-16', '14:20')] }, NOW);

    expect(next.firstSeen).toEqual({ SV310: '2026-09-01', F3610: '2026-11-15' });
    expect(next.observations).toEqual([old, sched('F3610', '2026-11-16', '14:20'), sched('SV310', '2026-11-16', '08:35')]);
  });

  it('keeps one observation per flight, day and source: a newer report of the same source replaces older ones, other sources stay', () => {
    const morning = sched('SV310', '2026-11-16', '08:35', '2026-11-15T03:00:00Z');
    const yesterday = sched('SV310', '2026-11-16', '08:35', '2026-11-14T22:30:00Z');
    const otherSource = { ...morning, source: 'airlabs' };
    const rerun = sched('SV310', '2026-11-16', '08:50');
    const next = updateRouteData(route([yesterday, morning, otherSource], { SV310: '2026-09-01' }), { observations: [rerun] }, NOW);

    expect(next.observations).toEqual([otherSource, rerun]);
  });

  it('merges repeated reports field by field: a newer report never erases a fact an older one stated', () => {
    const base = { flightNumber: 'SV310', scheduledDate: '2026-11-14', source: 'aviationstack' };
    // The first AviationStack request sees the takeoff; the next day's request (its window covers two days) lacks it.
    const first: Observation = { ...base, scheduledDepartureUtc: '2026-11-14T05:35:00Z', runwayTakeoffUtc: '2026-11-14T05:50:00Z', observedAt: '2026-11-14T22:30:00Z' };
    const second: Observation = { ...base, scheduledDepartureUtc: '2026-11-14T05:35:00Z', arrived: true, landedUtc: '2026-11-14T08:05:00Z', observedAt: AT };
    const next = updateRouteData(route([first], { SV310: '2026-09-01' }), { observations: [second] }, NOW);

    expect(next.observations).toEqual([{ ...first, ...second, runwayTakeoffUtc: '2026-11-14T05:50:00Z' }]);
  });

  it('keeps a later "not operating" over an earlier schedule of the same day, and a later schedule withdraws it', () => {
    const listed = sched('F3608', '2026-11-16', '13:05', '2026-11-14T22:30:00Z');
    const dropped: Observation = { flightNumber: 'F3608', scheduledDate: '2026-11-16', notOperating: true, source: 'aerodatabox', observedAt: '2026-11-15T03:00:00Z' };
    const once = updateRouteData(route([listed], { F3608: '2026-09-01' }), { observations: [dropped] }, NOW);
    expect(once.observations).toEqual([{ ...listed, notOperating: true, observedAt: '2026-11-15T03:00:00Z' }]);

    const relisted = sched('F3608', '2026-11-16', '13:05');
    expect(updateRouteData(once, { observations: [relisted] }, NOW).observations).toEqual([relisted]);
  });

  it('collapses duplicates already stored by earlier versions on the next update', () => {
    const a = sched('SV310', '2026-11-16', '08:35', '2026-11-14T22:30:00Z');
    const b = sched('SV310', '2026-11-16', '08:35', '2026-11-15T03:00:00Z');
    expect(updateRouteData(route([a, b], { SV310: '2026-09-01' }), { observations: [] }, NOW).observations).toEqual([b]);
  });

  it('drops observations of operation days more than 40 days before today, keeping first seen', () => {
    const kept = sched('SV310', '2026-10-06', '08:35', '2026-10-05T19:00:00Z');
    const dropped = sched('SV310', '2026-10-05', '08:35', '2026-10-04T19:00:00Z');
    const next = updateRouteData(route([dropped, kept], { SV310: '2026-09-01' }), { observations: [] }, NOW);

    expect(next.observations).toEqual([kept]);
    expect(next.firstSeen).toEqual({ SV310: '2026-09-01' });
  });

  it('records a known flight missing from a fully covered window as not operating that day', () => {
    const prev = route(
      [
        sched('SV310', '2026-11-15', '08:35', '2026-11-14T19:00:00Z'),
        // Usually 15:05 Cairo: inside the 08:00–20:00 window.
        sched('F3608', '2026-11-15', '13:05', '2026-11-14T19:00:00Z'),
        // Usually 23:30 Cairo: outside the window, so its absence says nothing.
        sched('MS655', '2026-11-15', '21:30', '2026-11-14T19:00:00Z'),
      ],
      // XY999 has no known departure time, so its absence says nothing either.
      { SV310: '2026-09-01', F3608: '2026-09-01', MS655: '2026-09-01', XY999: '2026-11-01' },
    );
    const next = updateRouteData(
      prev,
      {
        observations: [sched('SV310', '2026-11-16', '08:35')],
        coverage: { date: '2026-11-16', from: '08:00', to: '20:00', source: 'aerodatabox' },
      },
      NOW,
    );

    expect(next.observations.filter((o) => o.scheduledDate === '2026-11-16')).toEqual([
      { flightNumber: 'F3608', scheduledDate: '2026-11-16', notOperating: true, source: 'aerodatabox', observedAt: AT },
      sched('SV310', '2026-11-16', '08:35'),
    ]);
  });
});

describe('updateRouteData with actuals (AviationStack)', () => {
  // The 22:30Z run: 00:30 on 16 November in Cairo.
  const ACTUALS_RUN = new Date('2026-11-15T22:30:00Z');

  it('adds runway takeoff to a day already known from a schedule, and never marks absent flights not operating', () => {
    const schedule = [sched('SV310', '2026-11-15', '08:35', '2026-11-14T19:00:00Z'), sched('XY274', '2026-11-15', '10:10', '2026-11-14T19:00:00Z')];
    const takeoff: Observation = {
      flightNumber: 'SV310',
      scheduledDate: '2026-11-15',
      scheduledDepartureUtc: '2026-11-15T08:35:00Z',
      runwayTakeoffUtc: '2026-11-15T09:02:00Z',
      arrived: true,
      source: 'aviationstack',
      observedAt: ACTUALS_RUN.toISOString(),
    };
    const next = updateRouteData(route(schedule, { SV310: '2026-09-01', XY274: '2026-09-01' }), { observations: [takeoff] }, ACTUALS_RUN);

    expect(next.observations).toEqual([...schedule.slice(0, 1), takeoff, schedule[1]]);
    expect(next.observations.some((o) => o.notOperating)).toBe(false);
  });

  function history(view: RouteView, date: string): Record<string, string> {
    const row = view.history.flatMap((w) => w.rows).find((r) => r.date === date);
    return Object.fromEntries((row?.cells ?? []).filter((c) => c.status !== 'not-scheduled').map((c) => [c.flightNumber, `${c.status} ${c.takeoffTime ?? '-'}`]));
  }

  it('shows the recorded runway takeoffs in origin local time on top of the AeroDataBox schedule (CAI→RUH)', () => {
    let data = route([]);
    const adbRun = new Date('2026-11-13T19:00:00Z');
    data = updateRouteData(data, { observations: parseFidsDepartures(adbHecaYesterday, { originIcao: 'HECA', destIcao: 'OERK', observedAt: adbRun.toISOString() }) }, adbRun);
    data = updateRouteData(data, { observations: parseFlights(asCaiRuh, { observedAt: ACTUALS_RUN.toISOString() }) }, ACTUALS_RUN);
    const view = buildRouteView(data, '2026-11-16');

    // Flights no source saw take off in the window (Riyadh Air, F3606 and the cancelled EgyptAir ones) are dormant: no column.
    expect(history(view, '2026-11-14')).toEqual({
      SV310: 'confirmed 11:14',
      XY274: 'arrival-pending 13:34',
      XY270: 'confirmed 13:57',
      F3608: 'arrival-pending 18:09',
      XY272: 'arrival-pending 20:29',
      SV312: 'confirmed 20:37',
      NP251: 'not-observed -',
    });
    expect(view.dormantFlights).toEqual(expect.arrayContaining(['F3606', 'MS647', 'MS651', 'RX320']));
    expect(history(view, '2026-11-15')).toMatchObject({ XY270: 'arrival-pending 14:52', SV310: 'not-observed -' });
  });

  it('shows the recorded runway takeoffs in origin local time on top of the AeroDataBox schedule (RUH→CAI)', () => {
    let data: RouteData = { id: 'RUH-CAI', origin: 'RUH', destination: 'CAI', originTimeZone: 'Asia/Riyadh', firstSeen: {}, observations: [] };
    const adbRun = new Date('2026-11-13T19:00:00Z');
    data = updateRouteData(data, { observations: parseFidsDepartures(adbOerkYesterday, { originIcao: 'OERK', destIcao: 'HECA', observedAt: adbRun.toISOString() }) }, adbRun);
    data = updateRouteData(data, { observations: parseFlights(asRuhCai, { observedAt: ACTUALS_RUN.toISOString() }) }, ACTUALS_RUN);
    const view = buildRouteView(data, '2026-11-16');

    expect(history(view, '2026-11-14')).toMatchObject({
      F3607: 'arrival-pending 06:25',
      SV311: 'confirmed 08:05',
      XY273: 'confirmed 09:32',
      XY269: 'confirmed 11:05',
      SV313: 'confirmed 17:13',
      XY271: 'confirmed 17:34',
      MS648: 'cancelled -',
    });
  });
});

import { describe, expect, it } from 'vitest';
import type { Observation, RouteData } from '../domain';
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

  it('replaces an observation of the same flight, day and source made earlier on the same UTC day (a rerun)', () => {
    const morning = sched('SV310', '2026-11-16', '08:35', '2026-11-15T03:00:00Z');
    const yesterday = sched('SV310', '2026-11-16', '08:35', '2026-11-14T22:30:00Z');
    const otherSource = { ...morning, source: 'airlabs' };
    const rerun = sched('SV310', '2026-11-16', '08:50');
    const next = updateRouteData(route([yesterday, morning, otherSource], { SV310: '2026-09-01' }), { observations: [rerun] }, NOW);

    expect(next.observations).toEqual([yesterday, otherSource, rerun]);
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

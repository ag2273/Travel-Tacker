import { describe, expect, it } from 'vitest';
import { mayCall, spend } from './budget';

const NOV = new Date('2026-11-20T19:00:00Z');

describe('budget guard', () => {
  it('allows a call only while this month stays within 360 units', () => {
    expect(mayCall({ month: '2026-11', aerodatabox: { units: 358 } }, 2, NOV)).toBe(true);
    expect(mayCall({ month: '2026-11', aerodatabox: { units: 359 } }, 2, NOV)).toBe(false);
  });

  it('stops once the API reports fewer than 20 units remaining', () => {
    const usage = { month: '2026-11', aerodatabox: { units: 100 } };
    expect(mayCall(usage, 2, NOV, 20)).toBe(true);
    expect(mayCall(usage, 2, NOV, 19)).toBe(false);
  });

  it('counts spent units per calendar month, starting again from zero in a new month', () => {
    const october = { month: '2026-10', aerodatabox: { units: 359 } };
    expect(mayCall(october, 2, NOV)).toBe(true);
    expect(spend(october, 4, NOV)).toEqual({ month: '2026-11', aerodatabox: { units: 4 } });
    expect(spend({ month: '2026-11', aerodatabox: { units: 8 } }, 4, NOV)).toEqual({ month: '2026-11', aerodatabox: { units: 12 } });
  });
});

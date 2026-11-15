import { describe, expect, it } from 'vitest';
import { maySearch, mayCall, spend, spendSearch } from './budget';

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

describe('SerpApi search budget', () => {
  it('allows a search only while this month stays within 200', () => {
    expect(maySearch({ month: '2026-11', aerodatabox: { units: 0 }, serpapi: { searches: 199 } }, NOV)).toBe(true);
    expect(maySearch({ month: '2026-11', aerodatabox: { units: 0 }, serpapi: { searches: 200 } }, NOV)).toBe(false);
    expect(maySearch({ month: '2026-11', aerodatabox: { units: 0 } }, NOV)).toBe(true);
  });

  it('counts searches per month and keeps AeroDataBox units when spending either', () => {
    const usage = { month: '2026-11', aerodatabox: { units: 8 } };
    const one = spendSearch(usage, NOV);
    expect(one).toEqual({ month: '2026-11', aerodatabox: { units: 8 }, serpapi: { searches: 1 } });
    expect(spend(one, 2, NOV)).toEqual({ month: '2026-11', aerodatabox: { units: 10 }, serpapi: { searches: 1 } });
    expect(spendSearch({ month: '2026-10', aerodatabox: { units: 300 }, serpapi: { searches: 200 } }, NOV)).toEqual({
      month: '2026-11',
      aerodatabox: { units: 0 },
      serpapi: { searches: 1 },
    });
  });
});

import { describe, expect, it } from 'vitest';
import { mayCheckFlight, mayFetchActuals, maySearch, mayCall, spend, spendActuals, spendSearch } from './budget';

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

describe('AviationStack request budget', () => {
  it('allows a request only while this month stays within 90', () => {
    expect(mayFetchActuals({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 89 } }, NOV)).toBe(true);
    expect(mayFetchActuals({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 90 } }, NOV)).toBe(false);
    expect(mayFetchActuals({ month: '2026-10', aerodatabox: { units: 0 }, aviationstack: { requests: 90 } }, NOV)).toBe(true);
  });

  it('counts requests per month and keeps the other counts when spending any of them', () => {
    const usage = { month: '2026-11', aerodatabox: { units: 8 }, serpapi: { searches: 3 } };
    const one = spendActuals(usage, NOV);
    expect(one).toEqual({ month: '2026-11', aerodatabox: { units: 8 }, serpapi: { searches: 3 }, aviationstack: { requests: 1 } });
    expect(spendSearch(spend(one, 2, NOV), NOV)).toEqual({
      month: '2026-11',
      aerodatabox: { units: 10 },
      serpapi: { searches: 4 },
      aviationstack: { requests: 1 },
    });
    expect(spendActuals({ month: '2026-10', aerodatabox: { units: 300 }, aviationstack: { requests: 90 } }, NOV)).toEqual({
      month: '2026-11',
      aerodatabox: { units: 0 },
      aviationstack: { requests: 1 },
    });
  });
});

describe('AviationStack per-flight check budget', () => {
  it('allows a flight check only while this month stays within 95, sharing the request count', () => {
    const END = new Date('2026-11-30T22:30:00Z');
    expect(mayCheckFlight({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 94 } }, END)).toBe(true);
    expect(mayCheckFlight({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 95 } }, END)).toBe(false);
    expect(mayCheckFlight({ month: '2026-10', aerodatabox: { units: 0 }, aviationstack: { requests: 99 } }, NOV)).toBe(true);
    // Route requests stop at 90; checks may use the margin up to 95.
    expect(mayFetchActuals({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 92 } }, END)).toBe(false);
    expect(mayCheckFlight({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 92 } }, END)).toBe(true);
  });

  it('keeps 2 requests a day for the rest of the month for route queries', () => {
    // 20 Nov: 10 days left, so 20 requests are reserved.
    expect(mayCheckFlight({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 74 } }, NOV)).toBe(true);
    expect(mayCheckFlight({ month: '2026-11', aerodatabox: { units: 0 }, aviationstack: { requests: 75 } }, NOV)).toBe(false);
  });
});

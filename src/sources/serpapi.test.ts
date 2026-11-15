import { describe, expect, it } from 'vitest';
import serpCaiRuh from './fixtures/serp-cai-ruh.json';
import { parseLowestFares } from './serpapi';

const CTX = { route: 'CAI-RUH', travelDate: '2026-11-16', observedAt: '2026-11-15T21:30:00Z' } as const;

describe('parseLowestFares', () => {
  it('gives each airline its cheapest nonstop economy fare, ignoring itineraries with a connection', () => {
    const fares = parseLowestFares(serpCaiRuh, CTX);

    // flynas 735 and Saudia 821 in the response are via Medina: not nonstop.
    expect(fares.map((f) => [f.airline, f.lowestPriceSar]).sort()).toEqual([
      ['F3', 939],
      ['NP', 799],
      ['SV', 1682],
      ['XY', 879],
    ]);
  });

  it('keys each fare by the flight number prefix and stamps the travel date and check time', () => {
    const fares = parseLowestFares(serpCaiRuh, CTX);

    expect(fares.find((f) => f.airline === 'NP')).toEqual({
      airline: 'NP',
      airlineName: 'Nile Air',
      lowestPriceSar: 799,
      travelDate: '2026-11-16',
      checkedAt: '2026-11-15T21:30:00Z',
    });
    expect(fares.find((f) => f.airline === 'F3')?.airlineName).toBe('flyadeal');
  });

  it('drops flights that do not run between the route airports', () => {
    const json = {
      best_flights: [
        { price: 500, flights: [{ airline: 'Saudia', flight_number: 'SV 100', departure_airport: { id: 'RUH' }, arrival_airport: { id: 'CAI' } }] },
        { price: 600, flights: [{ airline: 'Saudia', flight_number: 'SV 101', departure_airport: { id: 'CAI' }, arrival_airport: { id: 'RUH' } }] },
      ],
    };
    expect(parseLowestFares(json, CTX).map((f) => [f.airline, f.lowestPriceSar])).toEqual([['SV', 600]]);
  });

  it('throws on a response that is not a fares search', () => {
    expect(() => parseLowestFares({ error: 'Invalid API key' }, CTX)).toThrow(/Invalid API key/);
    expect(() => parseLowestFares({ search_metadata: {} }, CTX)).toThrow();
  });
});

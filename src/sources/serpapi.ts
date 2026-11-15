import type { AirlineCode, AirportCode, Fare, LocalDate, RouteId, UtcInstant } from '../domain';

/**
 * SerpApi Google Flights: one-way economy search for one date. Only nonstop
 * itineraries count, so a fare is the airline's own flight on the route.
 * Free plan: 250 searches a month.
 */

interface Segment {
  airline?: string;
  flight_number?: string;
  departure_airport?: { id?: string };
  arrival_airport?: { id?: string };
}
interface Itinerary {
  price?: number;
  flights?: Segment[];
}

export interface FaresQuery {
  route: RouteId;
  /** Departure date at the origin. */
  travelDate: LocalDate;
  /** When the response was fetched. */
  observedAt: UtcInstant;
}

/**
 * The cheapest nonstop fare per airline in one search response, airline code
 * taken from the flight number prefix (`XY 274` is `XY`). Throws when the
 * response reports an error or has no flight lists.
 */
export function parseLowestFares(json: unknown, q: FaresQuery): Fare[] {
  const body = json as { error?: unknown; best_flights?: unknown; other_flights?: unknown } | null;
  if (body?.error) throw new Error(`SerpApi: ${String(body.error)}`);
  if (!Array.isArray(body?.best_flights) && !Array.isArray(body?.other_flights)) throw new Error('SerpApi: response has no flights');
  const [origin, destination] = q.route.split('-') as [AirportCode, AirportCode];
  const itineraries = [...((body?.best_flights as Itinerary[] | undefined) ?? []), ...((body?.other_flights as Itinerary[] | undefined) ?? [])];
  const lowest = new Map<AirlineCode, Fare>();
  for (const it of itineraries) {
    const [leg] = it.flights ?? [];
    if (it.flights?.length !== 1 || !leg || typeof it.price !== 'number') continue;
    if (leg.departure_airport?.id !== origin || leg.arrival_airport?.id !== destination) continue;
    const airline = leg.flight_number?.trim().split(/\s+/)[0];
    if (!airline || !leg.airline) continue;
    const prev = lowest.get(airline);
    if (prev && prev.lowestPriceSar <= it.price) continue;
    lowest.set(airline, { airline, airlineName: leg.airline, lowestPriceSar: it.price, travelDate: q.travelDate, checkedAt: q.observedAt });
  }
  return [...lowest.values()];
}

/** Runs one search and returns the raw response. Never reports the URL: it carries the API key. */
export async function fetchFares(q: { route: RouteId; travelDate: LocalDate; apiKey: string }): Promise<unknown> {
  const [origin, destination] = q.route.split('-');
  const params = new URLSearchParams({
    engine: 'google_flights',
    departure_id: origin!,
    arrival_id: destination!,
    outbound_date: q.travelDate,
    type: '2',
    travel_class: '1',
    currency: 'SAR',
    hl: 'en',
    api_key: q.apiKey,
  });
  const res = await fetch(`https://serpapi.com/search.json?${params}`);
  if (!res.ok) throw new Error(`SerpApi: HTTP ${res.status}`);
  const json = (await res.json()) as { error?: unknown };
  if (json.error) throw new Error(`SerpApi: ${String(json.error)}`);
  return json;
}

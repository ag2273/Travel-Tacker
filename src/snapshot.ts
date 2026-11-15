import type { RouteData } from './domain';

/**
 * The file the collector writes and the PWA reads (`public/data/snapshot.json`).
 * Each route holds the raw observations; the page derives its view at load time
 * with `buildRouteView(route, today)`.
 */
export interface Snapshot {
  schemaVersion: 2;
  /** ISO 8601 */
  generatedAt: string;
  routes: RouteData[];
}

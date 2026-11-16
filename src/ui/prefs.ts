import type { RouteId } from '../domain';

/** The part of `Storage` the page uses; any call may throw (private mode, blocked site data). */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type Theme = 'light' | 'dark';

const KEYS = { route: 'route', theme: 'theme' } as const;

function read(storage: StorageLike | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: StorageLike | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage may be blocked; the choice then lasts for this visit only.
  }
}

/** `window.localStorage`, or nothing when even reading the property throws. */
export function defaultStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Per-device preferences, each read and written defensively. */
export function prefs(storage: StorageLike | undefined) {
  return {
    route: (): RouteId | null => {
      const v = read(storage, KEYS.route);
      return v === 'CAI-RUH' || v === 'RUH-CAI' ? v : null;
    },
    setRoute: (route: RouteId) => write(storage, KEYS.route, route),
    theme: (): Theme | null => {
      const v = read(storage, KEYS.theme);
      return v === 'light' || v === 'dark' ? v : null;
    },
    setTheme: (theme: Theme) => write(storage, KEYS.theme, theme),
  };
}

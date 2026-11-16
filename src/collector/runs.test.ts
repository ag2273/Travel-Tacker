import { describe, expect, it } from 'vitest';
import { isDone, markDone } from './runs';

describe('run log', () => {
  it('knows nothing has been done before the first run', () => {
    expect(isDone({}, 'fares', 'CAI-RUH', '2026-11-18')).toBe(false);
  });

  it('remembers a part done for a route and date', () => {
    const runs = markDone({}, 'fares', 'CAI-RUH', '2026-11-18');
    expect(isDone(runs, 'fares', 'CAI-RUH', '2026-11-18')).toBe(true);
  });

  it('keeps routes and parts apart', () => {
    const runs = markDone({}, 'schedule', 'CAI-RUH', '2026-11-18');
    expect(isDone(runs, 'schedule', 'RUH-CAI', '2026-11-18')).toBe(false);
    expect(isDone(runs, 'fares', 'CAI-RUH', '2026-11-18')).toBe(false);
  });

  it('treats an earlier date as not done for the next day', () => {
    const runs = markDone({}, 'actuals', 'RUH-CAI', '2026-11-17');
    expect(isDone(runs, 'actuals', 'RUH-CAI', '2026-11-18')).toBe(false);
  });

  it('replaces the date when the part is done again, leaving the input untouched', () => {
    const before = markDone({}, 'schedule', 'CAI-RUH', '2026-11-17');
    const after = markDone(before, 'schedule', 'CAI-RUH', '2026-11-18');
    expect(after).toEqual({ schedule: { 'CAI-RUH': '2026-11-18' } });
    expect(before).toEqual({ schedule: { 'CAI-RUH': '2026-11-17' } });
  });
});

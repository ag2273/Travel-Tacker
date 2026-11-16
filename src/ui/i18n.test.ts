import { describe, expect, it } from 'vitest';
import { STRINGS } from './i18n';

describe('delay labels', () => {
  it.each([
    [39, '+39 د', '+39 min'],
    [60, '+1 س', '+1 h'],
    [139, '+2 س 19 د', '+2 h 19 min'],
    [0, 'في الموعد', 'on time'],
    [-3, 'مبكرة 3 د', '3 min early'],
  ])('writes %i minutes as %s', (minutes, ar, en) => {
    expect(STRINGS.ar.delay(minutes).replace('\u200E', '')).toBe(ar);
    expect(STRINGS.en.delay(minutes)).toBe(en);
  });

  it('writes durations in words with Arabic counted nouns', () => {
    expect([1, 2, 5, 34, 60, 120, 139, 185, 660].map(STRINGS.ar.duration)).toEqual([
      'دقيقة واحدة',
      'دقيقتين',
      '5 دقائق',
      '34 دقيقة',
      'ساعة',
      'ساعتين',
      'ساعتين و19 دقيقة',
      '3 ساعات و5 دقائق',
      '11 ساعة',
    ]);
    expect([1, 60, 139].map(STRINGS.en.duration)).toEqual(['1 minute', '1 hour', '2 hours 19 minutes']);
  });
});

describe('not observed sentences', () => {
  it('counts the covered days with Arabic counted nouns', () => {
    expect(STRINGS.ar.describe({ notObserved: { days: 2, of: 5 }, streakDays: 0 })).toBe('لم يُرصد إقلاعها في 2 من آخر 5 أيام.');
    expect(STRINGS.ar.describe({ notObserved: { days: 1, of: 2 }, streakDays: 0 })).toBe('لم يُرصد إقلاعها في 1 من آخر يومين.');
    expect(STRINGS.en.describe({ notObserved: { days: 2, of: 5 }, streakDays: 0 })).toBe('No takeoff observed on 2 of the last 5 days.');
  });
});

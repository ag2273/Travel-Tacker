import { describe, expect, it } from 'vitest';
import fixture from '../../public/data/snapshot.json';
import type { Snapshot } from '../snapshot';
import { renderApp } from './render';

describe('renderApp', () => {
  it('renders both routes with schedule, runway takeoff history, legend and footnotes', () => {
    const root = document.createElement('div');
    renderApp(root, fixture as unknown as Snapshot, new Date('2026-11-15T06:00:00Z'));

    const text = root.textContent ?? '';
    expect(text).toContain('القاهرة إلى الرياض');
    expect(text).toContain('الرياض إلى القاهرة');
    expect(text).toContain('SV310');
    expect(text).toContain('مضافة اليوم');
    expect(text).toContain('غير مؤكَّد');
    expect(text).toContain('الإقلاع الفعلي من المدرج');
    expect(text).toContain('من ٣٠ أكتوبر إلى ١٤ نوفمبر');
    expect(text).toContain('من ٨ إلى ١٤ نوفمبر');
    expect(text).toContain('11:14');
    expect(text).toContain('حالات السجل');
    expect(text).toContain('* رحلة XY270 ليوم ٧ نوفمبر أقلعت فجر ٨ نوفمبر.');
    expect(text).toContain('† رحلة SV310 ليوم ٩ نوفمبر حُوِّلت للمدينة ثم وصلت الرياض.');
  });

  it('renders the English view when lang is en', () => {
    const root = document.createElement('div');
    renderApp(root, fixture as unknown as Snapshot, new Date('2026-11-15T06:00:00Z'), 'en');

    const text = root.textContent ?? '';
    expect(text).toContain('Cairo to Riyadh');
    expect(text).toContain("Tomorrow's schedule");
    expect(text).toContain('SV310');
    expect(text).toContain('Added today');
    const legend = [...root.querySelectorAll('.legend li')].map((li) => li.textContent);
    expect(legend).toContain('×cancellation confirmed');
    expect(text).toContain('* Flight XY270 of 7 Nov took off early on 8 Nov.');
    expect(text).toContain('† Flight SV310 of 9 Nov was diverted to Medina, then reached Riyadh.');
    expect(text).not.toMatch(/[\u0600-\u06FF]/);
  });
});

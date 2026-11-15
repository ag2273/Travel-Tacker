import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/demo-snapshot.json';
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
    const fares = root.querySelector('[data-route="CAI-RUH"] [data-slot="fares"]')?.textContent ?? '';
    expect(fares).toContain('أسعار الذهاب الاقتصادي بالريال السعودي');
    expect(fares).toContain('النيل للطيران');
    expect(fares).toContain('من ٧٩٩');
    expect(fares).toContain('من ١٬٦٨٢');
    expect(fares).toContain('آخر رصد ١٥ نوفمبر في ٢٣:٣٠');
    expect(fares.indexOf('من ٧٩٩')).toBeLessThan(fares.indexOf('من ٨٧٩'));
    // Riyadh has no fares search: its scheduled airlines are unconfirmed.
    expect(root.querySelector('[data-route="RUH-CAI"] [data-slot="fares"]')?.textContent).toContain('غير مؤكَّد');
    expect(text).toContain('* رحلة XY270 ليوم ٧ نوفمبر أقلعت فجر ٨ نوفمبر.');
    expect(text).toContain('† رحلة SV310 ليوم ٩ نوفمبر حُوِّلت للمدينة ثم وصلت الرياض.');
    expect(text).toContain('لا توجد بيانات تتبّع');
    expect(text).toContain('رحلات بدون بيانات تتبّع: RX320');
    expect(root.querySelector('[data-route="CAI-RUH"] .history-table')?.textContent).not.toContain('RX320');
  });

  it('renders the English view when lang is en', () => {
    const root = document.createElement('div');
    renderApp(root, fixture as unknown as Snapshot, new Date('2026-11-15T06:00:00Z'), 'en');

    const text = root.textContent ?? '';
    expect(text).toContain('Cairo to Riyadh');
    expect(text).toContain("Tomorrow's schedule");
    expect(text).toContain('SV310');
    expect(text).toContain('Added today');
    const fares = root.querySelector('[data-route="CAI-RUH"] [data-slot="fares"]')?.textContent ?? '';
    expect(fares).toContain('Lowest one-way economy fares (SAR)');
    expect(fares).toContain('Nile Air');
    expect(fares).toContain('from 799');
    expect(fares).toContain('from 1,682');
    expect(fares).toContain('checked 15 Nov, 23:30');
    expect(root.querySelector('[data-route="RUH-CAI"] [data-slot="fares"]')?.textContent).toContain('Not confirmed');
    const legend = [...root.querySelectorAll('.legend li')].map((li) => li.textContent);
    expect(legend).toContain('×cancellation confirmed');
    expect(text).toContain('* Flight XY270 of 7 Nov took off early on 8 Nov.');
    expect(text).toContain('† Flight SV310 of 9 Nov was diverted to Medina, then reached Riyadh.');
    expect(text).toContain('No tracking data');
    expect(text).toContain('Flights without tracking data: RX320');
    expect(text).not.toMatch(/[\u0600-\u06FF]/);
  });
});

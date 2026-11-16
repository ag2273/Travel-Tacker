import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../fixtures/demo-snapshot.json';
import type { Snapshot } from '../snapshot';
import { renderApp } from './render';

const snapshot = fixture as unknown as Snapshot;
const NOW = new Date('2026-11-15T06:00:00Z');
const ARABIC_INDIC_DIGITS = /[٠-٩۰-۹]/;

function mount(lang: 'ar' | 'en' = 'ar', options: Parameters<typeof renderApp>[4] = {}): HTMLElement {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  renderApp(root, snapshot, NOW, lang, options);
  return root;
}

const slot = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
/** The visible text, one space between separate text nodes (as a reader sees separate elements). */
function text(node: Element | null): string {
  if (!node) return '';
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
const action = (root: HTMLElement, name: string) => root.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('renderApp page', () => {
  it('shows one route at a time, Cairo to Riyadh first, with date and last update', () => {
    const root = mount();
    expect(root.querySelectorAll('[data-route]')).toHaveLength(1);
    const header = text(slot(root, 'header'));
    expect(header).toContain('من القاهرة إلى الرياض');
    expect(header).not.toContain('من الرياض إلى القاهرة');
    expect(header).toContain('الأحد 15 نوفمبر');
    expect(header).toContain('آخر تحديث 7:30 ص');
    expect(text(action(root, 'flip'))).toBe('الرياض ← القاهرة');
  });

  it('flips the direction with one tap and remembers it across reloads', () => {
    const root = mount();
    action(root, 'flip').click();
    expect(root.querySelector('[data-route]')?.getAttribute('data-route')).toBe('RUH-CAI');
    expect(text(slot(root, 'header'))).toContain('من الرياض إلى القاهرة');
    expect(text(action(root, 'flip'))).toBe('القاهرة ← الرياض');

    const reloaded = mount();
    expect(reloaded.querySelector('[data-route]')?.getAttribute('data-route')).toBe('RUH-CAI');
  });

  it('summarises the cheapest fare and how many of tomorrow’s flights have a takeoff record', () => {
    const summary = text(slot(mount(), 'summary'));
    expect(summary).toContain('أرخص تذكرة غدًا 799 ر.س · النيل للطيران');
    expect(summary).toContain('رحلات الغد 8 رحلات مباشرة، منها 6 لها سجل إقلاع');
  });

  it('says no fare is available when the route has no priced fare', () => {
    const root = mount();
    action(root, 'flip').click();
    expect(text(slot(root, 'summary'))).toContain('أرخص تذكرة غدًا غير متاح');
  });

  it('puts every flight of tomorrow with a known time on the timeline as a labelled button, stacking close ones', () => {
    const root = mount();
    const dots = [...slot(root, 'timeline')!.querySelectorAll<HTMLButtonElement>('button[data-flight]')];
    expect(dots.map((d) => d.dataset.flight)).toEqual(['SV310', 'XY274', 'XY270', 'RX320', 'F3608', 'F3610', 'XY272', 'SV312']);
    const dot = (f: string) => dots.find((d) => d.dataset.flight === f)!;
    expect(dot('SV310').getAttribute('aria-label')).toContain('SV310 10:35');
    expect(dot('RX320').dataset.tracked).toBe('false');
    expect(dot('SV310').dataset.tracked).toBe('true');
    // 19:40 and 19:55 are within 40 minutes of each other: different lanes.
    expect(dot('XY272').dataset.lane).not.toBe(dot('SV312').dataset.lane);
    expect(dot('SV310').dataset.lane).toBe(dot('XY274').dataset.lane);
  });

  it('lists a flight whose time is not confirmed yet under the timeline', () => {
    const root = mount();
    action(root, 'flip').click();
    const timeline = slot(root, 'timeline')!;
    expect(timeline.querySelector('button[data-flight="SV311"]')).toBeNull();
    expect(text(timeline)).toContain('SV311');
  });

  it('lists every fare in a grid, cheapest emphasised, airlines without a fare as not available', () => {
    const fares = slot(mount(), 'fares')!;
    expect(text(fares)).toContain('أسعار الذهاب غدًا');
    const rows = [...fares.querySelectorAll<HTMLElement>('[data-airline]')];
    expect(rows.map((r) => r.dataset.airline)).toEqual(['NP', 'XY', 'F3', 'SV', 'RX']);
    expect(text(rows[3]!)).toBe('السعودية 1,682');
    expect(text(rows[4]!)).toBe('طيران الرياض غير متاح');
    expect(rows.filter((r) => r.dataset.cheapest === 'true').map((r) => r.dataset.airline)).toEqual(['NP']);
  });

  it('notes the flights without a takeoff record', () => {
    expect(text(slot(mount(), 'untracked'))).toContain('RX320، F3610');
  });

  it('writes every number in Western digits', () => {
    const root = mount();
    expect(root.textContent).not.toMatch(ARABIC_INDIC_DIGITS);
    action(root, 'flip').click();
    expect(root.textContent).not.toMatch(ARABIC_INDIC_DIGITS);
  });

  it('switches to dark mode from the toggle and remembers it', () => {
    const root = mount();
    expect(action(root, 'theme').getAttribute('aria-label')).toBe('الوضع الليلي');
    action(root, 'theme').click();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(action(root, 'theme').getAttribute('aria-label')).toBe('الوضع النهاري');

    delete document.documentElement.dataset.theme;
    mount();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('keeps working when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const root = mount('ar', { storage: broken });
    action(root, 'flip').click();
    expect(text(slot(root, 'header'))).toContain('من الرياض إلى القاهرة');
    action(root, 'theme').click();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('offers the language switch when a handler is given', () => {
    let switched = 0;
    const root = mount('ar', { onToggleLang: () => switched++ });
    expect(text(action(root, 'lang'))).toBe('English');
    action(root, 'lang').click();
    expect(switched).toBe(1);
  });

  it('renders the English view', () => {
    const root = mount('en');
    const page = text(root);
    expect(text(slot(root, 'header'))).toContain('From Cairo to Riyadh');
    expect(text(action(root, 'flip'))).toBe('Riyadh → Cairo');
    expect(text(slot(root, 'summary'))).toContain('Cheapest fare tomorrow 799 SAR · Nile Air');
    expect(text(slot(root, 'summary'))).toContain('8 direct flights, 6 with a takeoff record');
    expect(text(slot(root, 'fares'))).toContain('Riyadh Air Not available');
    expect(page).toContain('Data: AeroDataBox');
    expect(page).not.toMatch(/[؀-ۿ]/);
  });
});

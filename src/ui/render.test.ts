import { beforeEach, describe, expect, it, vi } from 'vitest';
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
/** The visible text, one space between separate text nodes (as a reader sees separate elements), without bidi marks. */
function text(node: Element | null): string {
  if (!node) return '';
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '');
  return parts.join(' ').replace(/[\u200E\u200F\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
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
    expect(summary).toContain('رحلات الغد 10 رحلات مباشرة، منها 8 يُتابَع إقلاعها');
  });

  it('says no fare is available when the route has no priced fare', () => {
    const root = mount();
    action(root, 'flip').click();
    expect(text(slot(root, 'summary'))).toContain('أرخص تذكرة غدًا غير متاح');
  });

  it('puts every flight of tomorrow with a known time on the timeline as a labelled button, stacking close ones', () => {
    const root = mount();
    const dots = [...slot(root, 'timeline')!.querySelectorAll<HTMLButtonElement>('button[data-flight]')];
    expect(dots.map((d) => d.dataset.flight)).toEqual(['SV310', 'XY274', 'XY270', 'RX320', 'F3608', 'XY268', 'XY264', 'F3610', 'XY272', 'SV312']);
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

  it('lists every fare in a grid, cheapest emphasised', () => {
    const fares = slot(mount(), 'fares')!;
    expect(text(fares)).toContain('أسعار الذهاب غدًا');
    const rows = [...fares.querySelectorAll<HTMLElement>('[data-airline]')];
    expect(rows.map((r) => r.dataset.airline)).toEqual(['NP', 'XY', 'F3', 'SV', 'RX']);
    expect(text(rows[3]!)).toBe('السعودية 1,682');
    expect(text(rows[4]!)).toBe('طيران الرياض 1,950');
    expect(rows.filter((r) => r.dataset.cheapest === 'true').map((r) => r.dataset.airline)).toEqual(['NP']);
  });

  it('lists flights of airlines no source tracks last in the heat map instead of a footnote', () => {
    const root = mount();
    expect(slot(root, 'untracked')).toBeNull();
    const rows = [...slot(root, 'heatmap')!.querySelectorAll<HTMLElement>('.heat-row')];
    // After the other never-observed flight; only flights that fly elsewhere come later.
    expect(rows.slice(-3).map((r) => r.dataset.flight)).toEqual(['RX320', 'XY264', 'XY268']);
    expect(text(rows.at(-3)!.querySelector('.heat-where'))).toBe('لا يغطيها مصدر الإقلاع');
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
    expect(text(slot(root, 'summary'))).toContain('10 direct flights, 8 with takeoff tracking');
    expect(text(slot(root, 'fares'))).toContain('Riyadh Air 1,950');
    expect(page).toContain('Data: AeroDataBox');
    expect(page).not.toMatch(/[؀-ۿ]/);
  });
});

describe('renderApp delay vs schedule', () => {
  const sheet = (root: HTMLElement) => slot(root, 'sheet');
  const dot = (root: HTMLElement, f: string) => slot(root, 'timeline')!.querySelector<HTMLButtonElement>(`[data-flight="${f}"]`)!;
  const heatRow = (root: HTMLElement, f: string) => slot(root, 'heatmap')!.querySelector<HTMLButtonElement>(`[data-flight="${f}"]`)!;

  it('names the most punctual flight with its usual delay', () => {
    const root = mount();
    expect(text(slot(root, 'summary'))).toContain('أكثر الرحلات التزامًا SV312 19:55 · عادةً +23 د');
    action(root, 'flip').click();
    expect(text(slot(root, 'summary'))).toContain('أكثر الرحلات التزامًا XY269 10:35 · عادةً +21 د');
  });

  it('closes the sheet back on the heat-map row that opened it, without scrolling the page', () => {
    const root = mount();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    heatRow(root, 'SV310').click();
    action(root, 'close').click();
    // The same flight has a timeline dot higher up the page; focus must not jump to it.
    expect(document.activeElement).toBe(heatRow(root, 'SV310'));
    expect(focus.mock.calls.every(([o]) => o?.preventScroll === true)).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
    focus.mockRestore();
    scrollTo.mockRestore();
  });

  it('closes the sheet back on the timeline dot that opened it', () => {
    const root = mount();
    dot(root, 'SV310').click();
    action(root, 'close').click();
    expect(document.activeElement).toBe(dot(root, 'SV310'));
  });

  it('colours each tracked timeline dot by the flight’s typical delay tier', () => {
    const root = mount();
    expect(dot(root, 'SV310').dataset.tier).toBe('moderate');
    expect(dot(root, 'RX320').dataset.tier).toBeUndefined();
    expect(dot(root, 'SV310').getAttribute('aria-label')?.replace('\u200E', '')).toContain('عادةً +34 د');
  });

  it('shows a 16-day heat map, one row per tracked flight, oldest day first in reading order', () => {
    const root = mount();
    const map = slot(root, 'heatmap')!;
    expect(text(map)).toContain('آخر 16 يومًا في نظرة واحدة');
    const rows = [...map.querySelectorAll<HTMLElement>('button[data-flight]')];
    expect(rows.map((r) => r.dataset.flight)).toEqual(['SV310', 'XY274', 'XY270', 'F3608', 'F3610', 'XY272', 'SV312', 'RX320', 'XY264', 'XY268']);
    const cells = [...heatRow(root, 'SV310').querySelectorAll<HTMLElement>('[data-date]')];
    expect(cells).toHaveLength(16);
    expect(cells[0]!.dataset.date).toBe('2026-10-30');
    expect(cells[15]!.dataset.date).toBe('2026-11-14');
    expect(cells[15]!.dataset.tier).toBe('moderate'); // +39
    expect(cells[13]!.dataset.tier).toBe('very-late'); // +139 on 12 Nov
    expect(cells[0]!.dataset.tier).toBeUndefined(); // no takeoff observed
    expect(cells[0]!.dataset.status).toBe('not-observed');
    expect(cells[0]!.textContent).toBe('–');
    const xy270 = [...heatRow(root, 'XY270').querySelectorAll<HTMLElement>('[data-date]')];
    expect(xy270.find((c) => c.dataset.date === '2026-11-07')?.dataset.tier).toBe('very-late'); // after midnight
    const cancelled = heatRow(root, 'SV312').querySelector<HTMLElement>('[data-date="2026-11-12"]')!;
    expect(cancelled.dataset.status).toBe('cancelled');
    expect(cancelled.textContent).toBe('×');
    expect(text(map)).toContain('30 أكتوبر');
    expect(text(map)).toContain('14 نوفمبر');
    expect(text(map)).toContain('أكثر من 2 س');
  });

  it('opens a flight sheet from a timeline dot with its description and day cards, and closes it', () => {
    const root = mount();
    expect(sheet(root)).toBeNull();
    dot(root, 'SV310').click();
    const s = sheet(root)!;
    expect(s.getAttribute('role')).toBe('dialog');
    expect(text(s)).toContain('SV310 · 10:35');
    expect(text(s)).toContain('السعودية');
    expect(text(s)).toContain(
      'تقلع عادةً متأخرة 34 دقيقة عن موعدها، ولم تلتزم بالموعد في أي يوم، وكان أسوأ تأخير ساعتين و19 دقيقة. لم يُرصد إقلاعها في 8 من آخر 16 يومًا. منتظمة منذ 5 أيام متتالية. أرخص تذكرة على السعودية غدًا 1,682 ر.س.',
    );
    expect(text(s)).toContain('آخر 16 يومًا، الأحدث أولاً');
    expect(text(s)).toContain('اسحب لعرض الأيام الأقدم');
    const days = [...s.querySelectorAll<HTMLElement>('[data-day]')];
    expect(days).toHaveLength(16);
    expect(text(days[0]!)).toBe('14 نوفمبر 11:14 +39 د');
    expect(text(days[2]!)).toBe('12 نوفمبر 12:54 +2 س 19 د');
    expect(text(days[5]!)).toBe('9 نوفمبر 11:03 +28 د حُوِّلت');
    expect(text(days[8]!)).toBe('6 نوفمبر — لم يُرصد إقلاعها');
    expect(root.ownerDocument.activeElement?.getAttribute('data-action')).toBe('close');

    action(root, 'close').click();
    expect(sheet(root)).toBeNull();
  });

  it('opens the sheet from a heat-map row and closes it from the backdrop or Escape', () => {
    const root = mount();
    heatRow(root, 'XY270').click();
    expect(text(sheet(root))).toContain('XY270 · 13:25');
    const after = [...sheet(root)!.querySelectorAll<HTMLElement>('[data-day]')].find((d) => d.dataset.day === '2026-11-07')!;
    expect(text(after)).toBe('7 نوفمبر 00:17 +10 س 52 د');
    action(root, 'backdrop').click();
    expect(sheet(root)).toBeNull();

    heatRow(root, 'XY270').click();
    sheet(root)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(sheet(root)).toBeNull();
  });

  it('explains that no source covers the airline of an untracked flight', () => {
    const root = mount();
    dot(root, 'RX320').click();
    expect(text(sheet(root))).toContain('لم يُرصد إقلاعها، إذ لا يتوفر حاليًا مصدر مجاني يتابع وقت إقلاع رحلات هذه الشركة');
    expect(sheet(root)!.querySelectorAll('[data-day]')).toHaveLength(16);
  });

  it('labels early and on-time days, cancellations and days without a takeoff time', () => {
    const root = mount();
    action(root, 'flip').click();
    dot(root, 'XY273').click();
    const day = (d: string) => text(sheet(root)!.querySelector(`[data-day="${d}"]`));
    expect(day('2026-11-14')).toBe('14 نوفمبر 09:23 +23 د');
    heatRow(root, 'SV311').click();
    expect(day('2026-11-13')).toBe('13 نوفمبر — وصلت');
  });

  it('writes the sheet and heat map in Western digits and in English', () => {
    const root = mount();
    dot(root, 'SV310').click();
    expect(root.textContent).not.toMatch(ARABIC_INDIC_DIGITS);

    const en = mount('en');
    expect(text(slot(en, 'summary'))).toContain('Most punctual SV312 19:55 · usually +23 min');
    dot(en, 'SV310').click();
    const s = text(sheet(en));
    expect(s).toContain(
      'Usually takes off 34 minutes late, was never on time, and its worst delay was 2 hours 19 minutes. No takeoff observed on 8 of the last 16 days. Regular for 5 days in a row. Cheapest Saudia fare tomorrow: 1,682 SAR.',
    );
    expect(text(sheet(en)!.querySelector('[data-day="2026-11-12"]'))).toBe('12 Nov 12:54 +2 h 19 min');
    expect(text(en)).not.toMatch(/[\u0600-\u06FF]/);
  });
});

describe('renderApp favourites (رحلاتي)', () => {
  const favs = (root: HTMLElement) => slot(root, 'favourites')!;
  const favItems = (root: HTMLElement) => [...favs(root).querySelectorAll<HTMLElement>('[data-favourite]')].map((x) => x.dataset.favourite);
  const openSheet = (root: HTMLElement, f: string) =>
    slot(root, 'timeline')!.querySelector<HTMLButtonElement>(`[data-flight="${f}"]`)!.click();
  const expand = (root: HTMLElement, f: string) =>
    favs(root).querySelector<HTMLButtonElement>(`[data-favourite="${f}"] [data-action="expand"]`)!;
  const stored = () => JSON.parse(localStorage.getItem('favourites') ?? '[]') as string[];

  it('explains how to add a flight and where favourites are kept', () => {
    const t = text(favs(mount()));
    expect(t).toContain('رحلاتي');
    expect(t).toContain('اضغط على أي رحلة في الخط الزمني أو الخريطة، ثم على النجمة لتثبيتها هنا.');
    expect(t).toContain('تُحفظ على هذا الجهاز فقط دون حاجة إلى حساب، وتُحذف إذا مُسحت بيانات الموقع أو فُتح التطبيق من متصفح أو جهاز آخر.');
  });

  it('stars a flight from its sheet, lists it at the top and keeps it across reloads', () => {
    const persist = vi.fn(() => Promise.resolve(true));
    Object.defineProperty(navigator, 'storage', { value: { persist }, configurable: true });
    const root = mount();
    openSheet(root, 'SV310');
    const star = action(root, 'favourite');
    expect(text(star)).toBe('أضف إلى رحلاتي');
    expect(star.getAttribute('aria-pressed')).toBe('false');
    star.click();
    expect(text(action(root, 'favourite'))).toBe('في رحلاتي');
    expect(action(root, 'favourite').getAttribute('aria-pressed')).toBe('true');
    expect(favItems(root)).toEqual(['SV310']);
    expect(stored()).toEqual(['SV310']);

    openSheet(root, 'XY272');
    action(root, 'favourite').click();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(favItems(mount())).toEqual(['SV310', 'XY272']);

    openSheet(root, 'SV310');
    action(root, 'favourite').click();
    expect(stored()).toEqual(['XY272']);
  });

  it('shows only the favourites of the current route, in schedule order', () => {
    localStorage.setItem('favourites', JSON.stringify(['XY272', 'XY273', 'SV310']));
    const root = mount();
    expect(favItems(root)).toEqual(['SV310', 'XY272']);
    const item = text(favs(root).querySelector('[data-favourite="SV310"]'));
    expect(item).toContain('10:35 SV310 · السعودية');
    expect(item).toContain('منتظمة منذ 5 أيام');
    expect(item).toContain('عادةً +34 د');
    action(root, 'flip').click();
    expect(favItems(root)).toEqual(['XY273']);
  });

  it('puts favourites first in the heat map, starred', () => {
    localStorage.setItem('favourites', JSON.stringify(['SV312', 'XY270']));
    const rows = [...slot(mount(), 'heatmap')!.querySelectorAll<HTMLElement>('button[data-flight]')];
    expect(rows.map((r) => r.dataset.flight)).toEqual(['XY270', 'SV312', 'SV310', 'XY274', 'F3608', 'F3610', 'XY272', 'RX320', 'XY264', 'XY268']);
    expect(rows.map((r) => r.dataset.starred ?? 'false')).toEqual(['true', 'true', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false']);
  });

  it('expands one favourite at a time in place, with its days, without opening the sheet', () => {
    localStorage.setItem('favourites', JSON.stringify(['SV310', 'XY272']));
    const root = mount();
    expect(expand(root, 'SV310').getAttribute('aria-expanded')).toBe('false');
    expand(root, 'SV310').click();
    expect(expand(root, 'SV310').getAttribute('aria-expanded')).toBe('true');
    const item = favs(root).querySelector('[data-favourite="SV310"]')!;
    expect(text(item)).toContain('تقلع عادةً متأخرة 34 دقيقة عن موعدها');
    expect(text(item)).toContain('اسحب لعرض الأيام الأقدم');
    expect(item.querySelectorAll('[data-day]')).toHaveLength(16);
    expect(slot(root, 'sheet')).toBeNull();

    expand(root, 'XY272').click();
    expect(expand(root, 'SV310').getAttribute('aria-expanded')).toBe('false');
    expect(expand(root, 'XY272').getAttribute('aria-expanded')).toBe('true');
    expand(root, 'XY272').click();
    expect(expand(root, 'XY272').getAttribute('aria-expanded')).toBe('false');
  });

  it('shows an untracked favourite with its schedule as never observed', () => {
    localStorage.setItem('favourites', JSON.stringify(['RX320']));
    const root = mount();
    expect(text(favs(root).querySelector('[data-favourite="RX320"]'))).toContain('14:30 RX320 · طيران الرياض لم يُرصد إقلاعها مؤخرًا');
    expand(root, 'RX320').click();
    const item = favs(root).querySelector('[data-favourite="RX320"]')!;
    expect(text(item)).toContain('لا يتوفر حاليًا مصدر مجاني يتابع وقت إقلاع رحلات هذه الشركة');
    expect(item.querySelectorAll('[data-day]')).toHaveLength(16);
  });

  it('removes a favourite from its expanded item', () => {
    localStorage.setItem('favourites', JSON.stringify(['SV310']));
    const root = mount();
    expand(root, 'SV310').click();
    action(root, 'unfavourite').click();
    expect(favItems(root)).toEqual([]);
    expect(stored()).toEqual([]);
    expect(text(favs(root))).toContain('اضغط على أي رحلة');
  });

  it('keeps favourites for the visit when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const root = mount('ar', { storage: broken });
    openSheet(root, 'SV310');
    action(root, 'favourite').click();
    expect(favItems(root)).toEqual(['SV310']);
  });

  it('ignores a corrupted favourites entry', () => {
    localStorage.setItem('favourites', '{not json');
    expect(favItems(mount())).toEqual([]);
  });

  it('writes favourites in English', () => {
    localStorage.setItem('favourites', JSON.stringify(['SV310']));
    const root = mount('en');
    expect(text(favs(root))).toContain('My flights');
    expect(text(favs(root))).toContain('Regular for 5 days');
    expect(text(root)).not.toMatch(/[\u0600-\u06FF]/);
  });
});

describe('renderApp dormant flights', () => {
  it('leaves a flight no source saw take off out of the timeline, heat map and count', () => {
    const routes = snapshot.routes.map((r) => (r.id === 'CAI-RUH' ? { ...r, firstSeen: { ...r.firstSeen, XY264: '2026-09-01' } } : r));
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    renderApp(root, { ...snapshot, routes }, NOW, 'ar', {});
    expect(root.querySelector('[data-flight="XY264"]')).toBeNull();
    expect(text(root)).not.toContain('XY264');
  });
});

describe('renderApp not observed', () => {
  const sheet = (root: HTMLElement) => slot(root, 'sheet');
  const dot = (root: HTMLElement, f: string) => slot(root, 'timeline')!.querySelector<HTMLButtonElement>(`[data-flight="${f}"]`)!;
  const heatRows = (root: HTMLElement) =>
    [...slot(root, 'heatmap')!.querySelectorAll<HTMLElement>('button[data-flight]')].map((r) => r.dataset.flight);
  const favItems = (root: HTMLElement) =>
    [...slot(root, 'favourites')!.querySelectorAll<HTMLElement>('[data-favourite]')].map((x) => x.dataset.favourite);

  it('marks days with no observed takeoff in the heat map with their own look and legend entry', () => {
    const map = slot(mount(), 'heatmap')!;
    const cells = [...map.querySelectorAll<HTMLElement>('[data-flight="XY264"] [data-date]')];
    expect(cells).toHaveLength(16);
    expect(cells.every((c) => c.dataset.status === 'not-observed' && c.textContent === '–')).toBe(true);
    expect(map.querySelector('.swatch[data-key="not-observed"]')).not.toBeNull();
    expect(text(map)).toContain('لم يُرصد إقلاع');
  });

  it('puts flights with no observed takeoff last in the heat map, even when starred', () => {
    localStorage.setItem('favourites', JSON.stringify(['XY264', 'SV312']));
    expect(heatRows(mount())).toEqual(['SV312', 'SV310', 'XY274', 'XY270', 'F3608', 'F3610', 'XY272', 'XY264', 'RX320', 'XY268']);
  });

  it('puts a favourite with no observed takeoff last in رحلاتي, saying so', () => {
    localStorage.setItem('favourites', JSON.stringify(['XY264', 'SV312', 'SV310']));
    const root = mount();
    expect(favItems(root)).toEqual(['SV310', 'SV312', 'XY264']);
    expect(text(slot(root, 'favourites')!.querySelector('[data-favourite="XY264"]'))).toContain('16:45 XY264 · طيران ناس لم يُرصد إقلاعها مؤخرًا');
  });

  it('gives the timeline dot of a flight never seen taking off its own look', () => {
    const root = mount();
    expect(dot(root, 'XY264').dataset.observed).toBe('none');
    expect(dot(root, 'XY264').dataset.tracked).toBe('true');
    expect(dot(root, 'XY264').getAttribute('aria-label')).toContain('لم يُرصد إقلاعها');
    expect(dot(root, 'SV310').dataset.observed).toBeUndefined();
  });

  it('explains in the sheet that no takeoff was observed, with day cards', () => {
    const root = mount();
    dot(root, 'XY264').click();
    expect(text(sheet(root))).toContain(
      'لم يُرصد إقلاعها في أي يوم من آخر 16 يومًا رغم ظهورها في الجدول، فربما لا تُشغَّل فعلًا على هذا الخط. أرخص تذكرة على طيران ناس غدًا 879 ر.س.',
    );
    expect(text(sheet(root)!.querySelector('[data-day="2026-11-14"]'))).toBe('14 نوفمبر — لم يُرصد إقلاعها');
  });

  it('writes the same in English', () => {
    localStorage.setItem('favourites', JSON.stringify(['XY264']));
    const root = mount('en');
    expect(text(slot(root, 'favourites'))).toContain('No takeoff observed recently');
    expect(text(slot(root, 'heatmap'))).toContain('no takeoff observed');
    dot(root, 'XY264').click();
    expect(text(sheet(root))).toContain(
      'No takeoff was observed on any of the last 16 days although it is in the schedule, so it may not actually operate on this route.',
    );
    expect(text(sheet(root)!.querySelector('[data-day="2026-11-14"]'))).toBe('14 Nov — No takeoff observed');
    expect(text(root)).not.toMatch(/[\u0600-\u06FF]/);
  });
});

describe('renderApp flies elsewhere', () => {
  const sheet = (root: HTMLElement) => slot(root, 'sheet');
  const heatRow = (root: HTMLElement, f: string) => slot(root, 'heatmap')!.querySelector<HTMLButtonElement>(`[data-flight="${f}"]`)!;
  const heatRows = (root: HTMLElement) =>
    [...slot(root, 'heatmap')!.querySelectorAll<HTMLElement>('button[data-flight]')].map((r) => r.dataset.flight);
  const favItems = (root: HTMLElement) =>
    [...slot(root, 'favourites')!.querySelectorAll<HTMLElement>('[data-favourite]')].map((x) => x.dataset.favourite);

  it('says under the flight number where it really flies, with plain grey days and a legend entry', () => {
    const root = mount();
    const map = slot(root, 'heatmap')!;
    const row = heatRow(root, 'XY268');
    expect(text(row.querySelector('.heat-where'))).toBe('تتجه إلى القصيم');
    expect(row.getAttribute('aria-label')).toContain('تتجه إلى القصيم');
    const cells = [...row.querySelectorAll<HTMLElement>('[data-date]')];
    expect(cells).toHaveLength(16);
    expect(cells.every((c) => c.dataset.status === 'elsewhere' && c.textContent === '')).toBe(true);
    expect(map.querySelector('.swatch[data-key="elsewhere"]')).not.toBeNull();
    expect(text(map)).toContain('تتجه إلى مطار آخر');
  });

  it('says it departs from another airport when the origin differs', () => {
    const root = mount();
    action(root, 'flip').click();
    expect(text(heatRow(root, 'SV417').querySelector('.heat-where'))).toBe('تُقلع من المدينة المنورة');
    heatRow(root, 'SV417').click();
    expect(text(sheet(root))).toContain('تُدرَج هذه الرحلة في جداول الرياض، لكنها تُقلع فعليًا من المدينة المنورة (MED). آخر إقلاع رُصد: 14 نوفمبر 12:58 (+23 د)');
  });

  it('does not count it among the tracked flights of tomorrow', () => {
    expect(text(slot(mount(), 'summary'))).toContain('10 رحلات مباشرة، منها 8 يُتابَع إقلاعها');
  });

  it('puts it last in the heat map and in رحلاتي, after flights with no observed takeoff, even when starred', () => {
    localStorage.setItem('favourites', JSON.stringify(['XY268', 'XY264', 'SV310']));
    const root = mount();
    expect(heatRows(root).slice(0, 2)).toEqual(['SV310', 'XY274']);
    expect(heatRows(root).slice(-3)).toEqual(['XY264', 'RX320', 'XY268']);
    expect(favItems(root)).toEqual(['SV310', 'XY264', 'XY268']);
    expect(text(slot(root, 'favourites')!.querySelector('[data-favourite="XY268"]'))).toContain('تتجه إلى القصيم');
  });

  it('gives its timeline dot its own look', () => {
    const dot = slot(mount(), 'timeline')!.querySelector<HTMLElement>('[data-flight="XY268"]')!;
    expect(dot.dataset.observed).toBe('elsewhere');
    expect(dot.getAttribute('aria-label')).toContain('تتجه إلى القصيم');
  });

  it('explains in the sheet where it really flies and its last takeoff, with day cards', () => {
    const root = mount();
    heatRow(root, 'XY268').click();
    expect(text(sheet(root)!.querySelector('.sheet-text'))).toBe(
      'تُدرَج هذه الرحلة في جداول الرياض، لكنها تتجه فعليًا إلى القصيم (ELQ). آخر إقلاع رُصد: 14 نوفمبر 15:16 (+6 د)',
    );
    expect(text(sheet(root)!.querySelector('[data-day="2026-11-14"]'))).toBe('14 نوفمبر — على خط آخر');
    expect(root.textContent).not.toMatch(ARABIC_INDIC_DIGITS);
  });

  it('writes the same in English', () => {
    const root = mount('en');
    expect(text(heatRow(root, 'XY268').querySelector('.heat-where'))).toBe('Flies to Qassim');
    expect(text(slot(root, 'heatmap'))).toContain('flies to another airport');
    heatRow(root, 'XY268').click();
    expect(text(sheet(root)!.querySelector('.sheet-text'))).toBe(
      "Listed in Riyadh's schedules, but it actually flies to Qassim (ELQ). Last takeoff observed: 14 Nov 15:16 (+6 min)",
    );
    expect(text(root)).not.toMatch(/[\u0600-\u06FF]/);
  });
});

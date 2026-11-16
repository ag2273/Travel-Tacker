import { buildRouteView, localDateIn } from '../domain';
import type { FareRow, LocalDate, RouteId, RouteView, ScheduleRow } from '../domain';
import type { Snapshot } from '../snapshot';
import { STRINGS } from './i18n';
import type { Lang, Strings } from './i18n';
import { defaultStorage, prefs } from './prefs';
import type { StorageLike, Theme } from './prefs';

export interface AppOptions {
  /** Where route and theme are remembered; defaults to `localStorage`. */
  storage?: StorageLike;
  /** Shows the language switch in the header and is called when it is pressed. */
  onToggleLang?: () => void;
}

/** What the person changed on the page; everything else comes from the snapshot. */
interface UiState {
  route: RouteId;
  /** A manual theme choice; absent while the page follows the system setting. */
  theme?: Theme;
}

interface Ctx {
  t: Strings;
  view: RouteView;
  ui: UiState;
  generatedAt: string;
  fmt: (opts: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat;
  set: (change: Partial<UiState>) => void;
  effectiveTheme: Theme;
}

const THEME_COLOR: Record<Theme, string> = { light: '#F6F1E7', dark: '#14120E' };

/** The timeline spans 06:00–21:00 of tomorrow; dots closer than this share no lane. */
const TIMELINE_FROM = 6 * 60;
const TIMELINE_SPAN = 15 * 60;
const LANE_GAP_MINUTES = 40;

const ICON = {
  moon: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  sun: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  flip: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
};

// ---- DOM helpers ----

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function ltr(text: string, className = 'ltr'): HTMLElement {
  const node = el('bdi', text, className);
  node.dir = 'ltr';
  return node;
}

/** A trusted, constant SVG icon. */
function icon(svg: string): HTMLElement {
  const span = el('span', undefined, 'icon');
  span.innerHTML = svg;
  return span;
}

function button(className: string, actionName: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', undefined, className);
  b.type = 'button';
  b.dataset.action = actionName;
  b.addEventListener('click', onClick);
  return b;
}

function section(slot: string, label: string, className = 'block'): HTMLElement {
  const s = el('section', undefined, className);
  s.dataset.slot = slot;
  s.setAttribute('aria-label', label);
  return s;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const airlineName = (t: Strings, code: string, fallback?: string) => t.airline[code] ?? fallback ?? code;

// ---- formatting ----

const asUtcDate = (d: LocalDate) => new Date(`${d}T00:00:00Z`);
const dayMonth = (c: Ctx, d: LocalDate) => c.fmt({ day: 'numeric', month: c.t.monthStyle }).format(asUtcDate(d));

function localDateTime(c: Ctx, instant: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(c.t.locale, { timeZone: c.view.originTimeZone, ...opts }).format(new Date(instant));
}

function price(c: Ctx, n: number): string {
  return new Intl.NumberFormat(c.t.locale).format(n);
}

// ---- sections ----

function header(c: Ctx, onToggleLang?: () => void): HTMLElement {
  const { t, view } = c;
  const head = el('header', undefined, 'page-header');
  head.dataset.slot = 'header';

  const top = el('div', undefined, 'header-top');
  const generatedDate = localDateIn(view.originTimeZone, new Date(c.generatedAt));
  const time = localDateTime(c, c.generatedAt, { hour: 'numeric', minute: '2-digit' });
  const when = generatedDate === view.today ? time : `${dayMonth(c, generatedDate)} ${time}`;
  const weekday = c.fmt({ weekday: 'long' }).format(asUtcDate(view.today));
  top.append(el('span', `${weekday} ${dayMonth(c, view.today)} · ${t.updated(when)}`, 'meta'));

  const tools = el('div', undefined, 'header-tools');
  if (onToggleLang) {
    const lang = button('pill', 'lang', onToggleLang);
    lang.textContent = t.otherLanguage;
    lang.lang = t === STRINGS.ar ? 'en' : 'ar';
    tools.append(lang);
  }
  const dark = c.effectiveTheme === 'dark';
  const theme = button('round', 'theme', () => c.set({ theme: dark ? 'light' : 'dark' }));
  theme.setAttribute('aria-label', dark ? t.toLight : t.toDark);
  theme.append(icon(dark ? ICON.sun : ICON.moon));
  tools.append(theme);
  top.append(tools);

  const titleRow = el('div', undefined, 'header-title');
  const other: RouteId = view.id === 'CAI-RUH' ? 'RUH-CAI' : 'CAI-RUH';
  const flip = button('pill strong', 'flip', () => c.set({ route: other }));
  flip.append(icon(ICON.flip), el('span', t.flipLabel(t.city[view.destination], t.city[view.origin])));
  titleRow.append(el('h1', t.routeTitle(t.city[view.origin], t.city[view.destination])), flip);

  head.append(top, titleRow);
  return head;
}

function summaryRow(label: string, value: HTMLElement | string, note?: string): HTMLElement {
  const row = el('div', undefined, 'summary-row');
  const v = el('span', undefined, 'summary-value');
  v.append(typeof value === 'string' ? el('span', value, 'big') : value);
  if (note) v.append(el('span', note, 'summary-note'));
  row.append(el('span', label, 'summary-label'), v);
  return row;
}

function summary(c: Ctx): HTMLElement {
  const { t, view } = c;
  const s = section('summary', t.summaryLabel, 'summary');
  const cheapest = view.fares.find((f) => f.lowestPriceSar !== undefined);
  s.append(
    cheapest
      ? summaryRow(t.cheapestTomorrow, price(c, cheapest.lowestPriceSar!), `${t.sar} · ${airlineName(t, cheapest.airline, cheapest.airlineName)}`)
      : summaryRow(t.cheapestTomorrow, el('span', t.notAvailable, 'summary-note')),
  );
  const tracked = view.schedule.filter((r) => r.tracked).length;
  s.append(summaryRow(t.flightsTomorrow, String(view.schedule.length), t.flightsNote(view.schedule.length, tracked)));
  return s;
}

/** Assigns each flight the lowest lane whose previous dot is at least `LANE_GAP_MINUTES` earlier. */
function lanes(rows: (ScheduleRow & { scheduledDeparture: string })[]): number[] {
  const last: number[] = [];
  return rows.map((r) => {
    const m = minutesOf(r.scheduledDeparture);
    let lane = 0;
    while (last[lane] !== undefined && m - last[lane]! < LANE_GAP_MINUTES) lane++;
    last[lane] = m;
    return lane;
  });
}

function timeline(c: Ctx): HTMLElement {
  const { t, view } = c;
  const s = section('timeline', t.timelineTitle);
  s.append(el('h2', t.timelineTitle), el('p', t.timelineHint, 'hint'));
  if (view.schedule.length === 0) {
    s.append(el('p', t.noFlights, 'hint'));
    return s;
  }
  const timed = view.schedule.filter((r): r is ScheduleRow & { scheduledDeparture: string } => r.scheduledDeparture !== undefined);
  const laneOf = lanes(timed);
  const track = el('div', undefined, 'timeline');
  track.style.setProperty('--lanes', String(Math.max(1, ...laneOf.map((l) => l + 1))));
  track.append(el('div', undefined, 'timeline-axis'));
  for (const h of [6, 9, 12, 15, 18, 21]) {
    const tick = el('span', String(h), 'timeline-tick');
    tick.style.setProperty('--pos', `${((h * 60 - TIMELINE_FROM) * 100) / TIMELINE_SPAN}%`);
    track.append(tick);
  }
  timed.forEach((r, i) => {
    const pos = Math.max(0, Math.min(100, ((minutesOf(r.scheduledDeparture) - TIMELINE_FROM) * 100) / TIMELINE_SPAN));
    const dot = el('button', undefined, 'timeline-dot');
    dot.type = 'button';
    dot.dataset.flight = r.flightNumber;
    dot.dataset.tracked = String(r.tracked);
    dot.dataset.lane = String(laneOf[i]);
    dot.style.setProperty('--pos', `${pos}%`);
    dot.style.setProperty('--lane', String(laneOf[i]));
    dot.setAttribute('aria-label', `${r.flightNumber} ${r.scheduledDeparture} ${airlineName(t, r.airline, r.airlineName)}`);
    dot.append(el('span', undefined, 'dot'));
    track.append(dot);
  });
  s.append(track);
  const untimed = view.schedule.filter((r) => r.scheduledDeparture === undefined).map((r) => r.flightNumber);
  if (untimed.length) s.append(el('p', t.timeNotConfirmed(untimed), 'hint'));
  return s;
}

function fareCell(c: Ctx, f: FareRow, cheapest: boolean): HTMLElement {
  const row = el('div', undefined, 'fare');
  row.dataset.airline = f.airline;
  row.dataset.cheapest = String(cheapest);
  row.append(el('span', airlineName(c.t, f.airline, f.airlineName)));
  row.append(
    f.lowestPriceSar === undefined
      ? el('span', c.t.notAvailable, 'fare-price none')
      : el('span', price(c, f.lowestPriceSar), cheapest ? 'fare-price cheapest' : 'fare-price'),
  );
  return row;
}

function fares(c: Ctx): HTMLElement | null {
  const { t, view } = c;
  if (view.fares.length === 0) return null;
  const s = section('fares', t.faresTitle);
  s.append(el('h2', t.faresTitle), el('p', t.faresHint, 'hint'));
  const grid = el('div', undefined, 'fares-grid');
  const firstPriced = view.fares.findIndex((f) => f.lowestPriceSar !== undefined);
  grid.append(...view.fares.map((f, i) => fareCell(c, f, i === firstPriced)));
  s.append(grid);
  const checked = view.fares
    .map((f) => f.checkedAt)
    .filter((x): x is string => x !== undefined)
    .sort()
    .at(-1);
  if (checked) {
    const when = localDateTime(c, checked, { day: 'numeric', month: t.monthStyle, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    s.append(el('p', t.faresChecked(when), 'hint'));
  }
  return s;
}

function untracked(c: Ctx): HTMLElement | null {
  if (c.view.untrackedFlights.length === 0) return null;
  const p = el('p', c.t.untrackedNote(c.view.untrackedFlights), 'footnote');
  p.dataset.slot = 'untracked';
  return p;
}

// ---- theme ----

function systemTheme(): Theme {
  try {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(doc: Document, theme: Theme | undefined): Theme {
  const html = doc.documentElement;
  if (theme) html.dataset.theme = theme;
  else delete html.dataset.theme;
  const effective = theme ?? systemTheme();
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    if (theme) meta.content = THEME_COLOR[theme];
    else meta.content = meta.media.includes('dark') ? THEME_COLOR.dark : THEME_COLOR.light;
  }
  return effective;
}

// ---- entry ----

/**
 * Renders one route of the snapshot as seen at `now` (today = the local date at its origin)
 * and keeps it live: the flip and theme buttons re-render in place and are remembered.
 */
export function renderApp(root: HTMLElement, snapshot: Snapshot, now: Date, lang: Lang = 'ar', options: AppOptions = {}): void {
  const t = STRINGS[lang];
  const store = prefs(options.storage ?? defaultStorage());
  const doc = root.ownerDocument;
  const views = new Map(snapshot.routes.map((r) => [r.id, buildRouteView(r, localDateIn(r.originTimeZone, now))] as const));
  const first = snapshot.routes[0]?.id ?? 'CAI-RUH';
  const saved = store.route();
  const existing = doc.documentElement.dataset.theme;
  const ui: UiState = { route: saved && views.has(saved) ? saved : first };
  const theme = store.theme() ?? (existing === 'light' || existing === 'dark' ? existing : undefined);
  if (theme) ui.theme = theme;

  const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(t.locale, { timeZone: 'UTC', ...opts });

  const draw = (): void => {
    const view = views.get(ui.route);
    const effectiveTheme = applyTheme(doc, ui.theme);
    if (!view) {
      root.replaceChildren(el('p', t.loadError));
      return;
    }
    const c: Ctx = { t, view, ui, fmt, generatedAt: snapshot.generatedAt, effectiveTheme, set };
    const page = el('div', undefined, 'page');
    page.dataset.route = view.id;
    page.append(
      header(c, options.onToggleLang),
      summary(c),
      timeline(c),
      ...[fares(c), untracked(c)].filter((n) => n !== null),
      el('footer', t.footer, 'footer'),
    );
    root.replaceChildren(page);
  };

  function set(change: Partial<UiState>): void {
    if (change.route && change.route !== ui.route) {
      ui.route = change.route;
      store.setRoute(change.route);
    }
    if (change.theme) {
      ui.theme = change.theme;
      store.setTheme(change.theme);
    }
    draw();
  }

  draw();
}

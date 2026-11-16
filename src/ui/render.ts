import { buildRouteView, delayTier, localDateIn } from '../domain';
import type { FareRow, HistoryCell, LocalDate, RouteId, RouteView, ScheduleRow } from '../domain';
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
  /** The flight whose bottom sheet is open. */
  sheetFlight?: string;
  /** The element (a CSS selector) that opened the sheet, focused again when it closes. */
  sheetOpener?: string;
  /** Starred flight numbers, across both routes, in the order they were added. */
  favourites: string[];
  /** The favourite expanded in place under "رحلاتي". */
  openFavourite?: string;
}

/** A state change, and the element (a CSS selector) to focus once the page is redrawn. */
type Change = Partial<UiState> & { focus?: string; toggleFavourite?: string };

interface Ctx {
  t: Strings;
  view: RouteView;
  ui: UiState;
  generatedAt: string;
  fmt: (opts: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat;
  set: (change: Change) => void;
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
  close: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chevron: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  star: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>',
  caret: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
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
const airportName = (t: Strings, code: string) => t.airport[code] ?? t.city[code as keyof Strings['city']] ?? code;

const scheduleRow = (view: RouteView, f: string) => view.schedule.find((r) => r.flightNumber === f);
const historyDays = (view: RouteView) => view.history.flatMap((w) => w.rows);

/** One flight's history cells, newest first; empty for a flight without a history column. */
function daysOf(view: RouteView, f: string): { date: LocalDate; cell: HistoryCell }[] {
  if (!view.historyFlights.includes(f)) return [];
  return historyDays(view).flatMap((row) => {
    const cell = row.cells.find((c) => c.flightNumber === f);
    return cell ? [{ date: row.date, cell }] : [];
  });
}

/** Where a flight's sheet or row reads its time and airline: tomorrow's schedule, else its code. */
function flightInfo(c: Ctx, f: string): { time?: string; airline: string; airlineCode: string; tracked: boolean } {
  const r = scheduleRow(c.view, f);
  const code = r?.airline ?? f.slice(0, 2);
  return {
    ...(r?.scheduledDeparture && { time: r.scheduledDeparture }),
    airline: airlineName(c.t, code, r?.airlineName),
    airlineCode: code,
    tracked: c.view.historyFlights.includes(f),
  };
}

/** A star icon, filled when on. */
function star(on: boolean): HTMLElement {
  const s = icon(ICON.star);
  s.classList.add('star');
  if (on) s.classList.add('on');
  return s;
}

const isFavourite = (c: Ctx, f: string) => c.ui.favourites.includes(f);

/**
 * A flight whose takeoff the actuals source saw on none of its covered days, or
 * whose airline no actuals source reports at all.
 */
const neverObserved = (c: Ctx, f: string) =>
  c.view.punctuality[f]?.observedShare === 0 || c.view.untrackedFlights.includes(f);

/** A tracked flight that a check found flying to or from another airport (status `elsewhere`). */
const fliesElsewhere = (c: Ctx, f: string) => c.view.elsewhere[f];

/** The line saying where a flight that flies elsewhere really goes or comes from, e.g. "تتجه إلى القصيم". */
function elsewhereLine(c: Ctx, f: string): string | undefined {
  const e = fliesElsewhere(c, f);
  return e && c.t.elsewhereLine(e.end, airportName(c.t, e.airport));
}

/**
 * The same flights in the same order, except that those never observed taking
 * off go last, and after them those that fly elsewhere.
 */
function observedFirst(c: Ctx, flights: string[]): string[] {
  const rank = (f: string) => (fliesElsewhere(c, f) ? 2 : neverObserved(c, f) ? 1 : 0);
  return [0, 1, 2].flatMap((r) => flights.filter((f) => rank(f) === r));
}

/** The current route's favourites: tomorrow's in schedule order, then ones flown recently; never observed last. */
function routeFavourites(c: Ctx): string[] {
  const flights = [...new Set([...c.view.schedule.map((r) => r.flightNumber), ...c.view.historyFlights])];
  return observedFirst(c, flights.filter((f) => isFavourite(c, f)));
}

// ---- formatting ----

const asUtcDate = (d: LocalDate) => new Date(`${d}T00:00:00Z`);
const dayMonth = (c: Ctx, d: LocalDate) => c.fmt({ day: 'numeric', month: c.t.monthStyle }).format(asUtcDate(d));

function localDateTime(c: Ctx, instant: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(c.t.locale, { timeZone: c.view.originTimeZone, ...opts }).format(new Date(instant));
}

function price(c: Ctx, n: number): string {
  return new Intl.NumberFormat(c.t.locale).format(n);
}

function usually(c: Ctx, f: string): string | undefined {
  const typical = c.view.punctuality[f]?.typicalDelayMinutes;
  return typical === undefined ? undefined : c.t.usually(c.t.delay(typical));
}

/** The delay tier of a flight's typical delay; absent without delays. */
function typicalTier(c: Ctx, f: string) {
  const typical = c.view.punctuality[f]?.typicalDelayMinutes;
  return typical === undefined ? undefined : delayTier(typical);
}

function describe(c: Ctx, f: string): string {
  const { t, view } = c;
  const info = flightInfo(c, f);
  const fareRow = view.fares.find((x) => x.airline === info.airlineCode && x.lowestPriceSar !== undefined);
  const fare = fareRow && { airline: info.airline, price: price(c, fareRow.lowestPriceSar!) };
  const away = fliesElsewhere(c, f);
  if (info.tracked && away) {
    const last = away.lastTakeoff;
    return t.describeElsewhere({
      end: away.end,
      listedCity: t.city[away.end === 'origin' ? view.origin : view.destination],
      airport: airportName(t, away.airport),
      iata: away.airport,
      ...(last && { last: { date: dayMonth(c, last.date), time: last.time, delay: t.delay(last.delayMinutes) } }),
    });
  }
  const p = view.punctuality[f];
  const hasDelays = p?.typicalDelayMinutes !== undefined;
  if (!info.tracked || view.untrackedFlights.includes(f) || !p || (!hasDelays && !p.notObservedDays))
    return t.describeUntracked(fare);
  return t.describe({
    ...(hasDelays && {
      delays: { typical: p.typicalDelayMinutes!, onTimePercent: Math.round(p.onTimeShare! * 100), worst: p.worstDelayMinutes! },
    }),
    ...(p.notObservedDays && { notObserved: { days: p.notObservedDays, of: p.coveredDays! } }),
    streakDays: scheduleRow(view, f)?.streak.days ?? 0,
    ...(fare && { fare }),
  });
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

function favouriteItem(c: Ctx, f: string): HTMLElement {
  const { t, view } = c;
  const info = flightInfo(c, f);
  const open = c.ui.openFavourite === f;
  const p = view.punctuality[f];
  const box = el('div', undefined, 'fav');
  box.dataset.favourite = f;
  if (open) box.dataset.open = 'true';
  const head = button('fav-head', 'expand', () => c.set({ openFavourite: open ? undefined : f }));
  head.setAttribute('aria-expanded', String(open));
  const main = el('span', undefined, 'fav-main');
  const name = el('span', undefined, 'fav-name');
  name.append(ltr(f), document.createTextNode(` · ${info.airline}`));
  const sub = (info.tracked && elsewhereLine(c, f)) || t.favouriteSub({
    tracked: info.tracked,
    neverObserved: neverObserved(c, f),
    scheduled: info.time !== undefined,
    hasDelays: p?.typicalDelayMinutes !== undefined,
    streakDays: scheduleRow(view, f)?.streak.days ?? 0,
  });
  main.append(name, el('span', sub, 'fav-sub'));
  const chip = el('span', (info.tracked && usually(c, f)) || '—', 'chip');
  const tier = typicalTier(c, f);
  if (info.tracked && tier) chip.dataset.tier = tier;
  const caret = icon(ICON.caret);
  caret.classList.add('caret');
  head.append(el('span', info.time ?? '—', 'fav-time'), main, chip, caret);
  box.append(head);
  if (open) {
    const body = el('div', undefined, 'fav-body');
    const remove = button('pill small', 'unfavourite', () => c.set({ toggleFavourite: f, focus: '[data-slot="favourites"] h2' }));
    remove.append(star(true), el('span', t.removeFavourite));
    body.append(el('p', describe(c, f), 'fav-text'), ...dayCards(c, f), remove);
    box.append(body);
  }
  return box;
}

function favourites(c: Ctx): HTMLElement {
  const { t } = c;
  const s = section('favourites', t.favouritesTitle);
  const h = el('h2');
  h.tabIndex = -1;
  h.append(star(true), document.createTextNode(t.favouritesTitle));
  s.append(h);
  const list = routeFavourites(c);
  if (list.length) s.append(...list.map((f) => favouriteItem(c, f)));
  else s.append(el('p', t.favouritesEmpty, 'empty'));
  s.append(el('p', t.favouritesNote, 'footnote'));
  return s;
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
  const best = view.mostPunctual;
  if (best) {
    const value = ltr(best, 'big');
    s.append(summaryRow(t.mostPunctual, value, `${scheduleRow(view, best)?.scheduledDeparture ?? ''} · ${usually(c, best)}`));
  } else {
    s.append(summaryRow(t.mostPunctual, el('span', t.notEnoughData, 'summary-note')));
  }
  const tracked = view.schedule.filter((r) => r.tracked && !fliesElsewhere(c, r.flightNumber)).length;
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
    const selector = `[data-slot="timeline"] [data-flight="${r.flightNumber}"]`;
    const dot = button('timeline-dot', 'open', () => c.set({ sheetFlight: r.flightNumber, focus: selector }));
    dot.dataset.flight = r.flightNumber;
    dot.dataset.tracked = String(r.tracked);
    dot.dataset.lane = String(laneOf[i]);
    const tier = typicalTier(c, r.flightNumber);
    if (r.tracked && tier) dot.dataset.tier = tier;
    const never = r.tracked && neverObserved(c, r.flightNumber);
    const away = r.tracked ? elsewhereLine(c, r.flightNumber) : undefined;
    if (never) dot.dataset.observed = 'none';
    if (away) dot.dataset.observed = 'elsewhere';
    if (c.ui.sheetFlight === r.flightNumber) dot.dataset.selected = 'true';
    dot.style.setProperty('--pos', `${pos}%`);
    dot.style.setProperty('--lane', String(laneOf[i]));
    const status = !r.tracked ? t.dayStatus.unconfirmed : away ?? (never ? t.dayStatus['not-observed'] : usually(c, r.flightNumber));
    const label = [`${r.flightNumber} ${r.scheduledDeparture}`, airlineName(t, r.airline, r.airlineName), status];
    dot.setAttribute('aria-label', label.filter(Boolean).join('، '));
    dot.append(el('span', undefined, 'dot'));
    track.append(dot);
  });
  s.append(track);
  const untimed = view.schedule.filter((r) => r.scheduledDeparture === undefined).map((r) => r.flightNumber);
  if (untimed.length) s.append(el('p', t.timeNotConfirmed(untimed), 'hint'));
  return s;
}

/** The character inside a heat-map cell of a status that has one. */
const CELL_MARK: Partial<Record<HistoryCell['status'], string>> = { cancelled: '×', 'not-observed': '–' };

/** The tier or status a heat-map cell or day card is coloured by. */
function mark(node: HTMLElement, cell: HistoryCell): void {
  if (cell.delayMinutes !== undefined) node.dataset.tier = delayTier(cell.delayMinutes);
  node.dataset.status = cell.status;
}

function heatmap(c: Ctx): HTMLElement | null {
  const { t, view } = c;
  if (view.historyFlights.length === 0) return null;
  const s = section('heatmap', t.heatTitle(historyDays(view).length));
  s.append(el('h2', t.heatTitle(historyDays(view).length)), el('p', t.heatHint, 'hint'));
  const range = el('div', undefined, 'heat-range');
  range.append(el('span', dayMonth(c, view.range.from)), el('span', dayMonth(c, view.range.to)));
  const rows = el('div', undefined, 'heat-rows');
  // Favourites first, then the others; flights never observed taking off always last.
  const ordered = observedFirst(c, [
    ...view.historyFlights.filter((f) => isFavourite(c, f)),
    ...view.historyFlights.filter((f) => !isFavourite(c, f)),
  ]);
  for (const f of ordered) {
    const info = flightInfo(c, f);
    const selector = `[data-slot="heatmap"] [data-flight="${f}"]`;
    const row = button('heat-row', 'open', () => c.set({ sheetFlight: f, focus: selector }));
    row.dataset.flight = f;
    if (c.ui.sheetFlight === f) row.dataset.selected = 'true';
    const away = elsewhereLine(c, f);
    const status = away ?? (neverObserved(c, f) ? t.dayStatus['not-observed'] : usually(c, f));
    row.setAttribute('aria-label', [`${f} ${info.time ?? ''}`.trim(), status].filter(Boolean).join('، '));
    const name = el('span', undefined, 'heat-name');
    const label = el('span', undefined, 'heat-flight');
    if (isFavourite(c, f)) {
      row.dataset.starred = 'true';
      label.append(star(true));
    }
    label.append(ltr(f));
    name.append(label, el('span', info.time ?? '', 'heat-time'));
    const where = away ?? (view.untrackedFlights.includes(f) ? t.uncoveredLine : info.time ? undefined : t.notTomorrowLine);
    if (where) name.append(el('span', where, 'heat-where'));
    const cells = el('span', undefined, 'heat-cells');
    cells.setAttribute('aria-hidden', 'true');
    for (const { date, cell } of daysOf(view, f).reverse()) {
      const sq = el('span', CELL_MARK[cell.status], 'heat-cell');
      sq.dataset.date = date;
      mark(sq, cell);
      cells.append(sq);
    }
    row.append(name, cells);
    rows.append(row);
  }
  const legend = el('div', undefined, 'legend');
  const items: [string, string][] = [
    ['on-time', t.legend.onTime],
    ['moderate', t.legend.moderate],
    ['late', t.legend.late],
    ['very-late', t.legend.veryLate],
    ['cancelled', t.legend.cancelled],
    ['not-observed', t.legend.notObserved],
    ['elsewhere', t.legend.elsewhere],
    ['none', t.legend.noData],
  ];
  for (const [key, label] of items) {
    const item = el('span', undefined, 'legend-item');
    const sw = el('span', undefined, 'swatch');
    sw.dataset.key = key;
    item.append(sw, el('span', label));
    legend.append(item);
  }
  s.append(range, rows, legend);
  return s;
}

function dayCard(c: Ctx, date: LocalDate, cell: HistoryCell): HTMLElement {
  const card = el('div', undefined, 'day-card');
  card.dataset.day = date;
  mark(card, cell);
  card.append(el('span', dayMonth(c, date), 'day-date'));
  if (cell.takeoffTime) {
    card.append(ltr(cell.takeoffTime, 'ltr day-time'));
    if (cell.delayMinutes !== undefined) {
      const late = cell.delayMinutes > 45;
      card.append(el('span', c.t.delay(cell.delayMinutes), late ? 'day-delay deep' : 'day-delay'));
    }
    if (cell.status === 'diverted') card.append(el('span', c.t.dayStatus.diverted, 'day-delay muted'));
  } else {
    card.append(el('span', '—', 'day-time'), el('span', c.t.dayStatus[cell.status] ?? '', 'day-delay muted'));
  }
  return card;
}

/** The last days of a flight as horizontally scrolling cards, with the swipe hint. */
function dayCards(c: Ctx, f: string): HTMLElement[] {
  const days = daysOf(c.view, f);
  if (days.length === 0) return [];
  const head = el('div', undefined, 'days-head');
  const hint = el('span', c.t.swipeHint, 'swipe-hint');
  hint.append(icon(ICON.chevron));
  head.append(el('span', c.t.daysHeader(days.length)), hint);
  const wrap = el('div', undefined, 'days-wrap');
  const scroller = el('div', undefined, 'days');
  scroller.tabIndex = 0;
  scroller.setAttribute('aria-label', c.t.daysHeader(days.length));
  scroller.append(...days.map(({ date, cell }) => dayCard(c, date, cell)), el('span', undefined, 'days-end'));
  const fade = el('div', undefined, 'days-fade');
  fade.setAttribute('aria-hidden', 'true');
  fade.append(icon(ICON.chevron));
  wrap.append(scroller, fade);
  return [head, wrap];
}

function sheet(c: Ctx): HTMLElement[] {
  const f = c.ui.sheetFlight;
  if (!f) return [];
  const { t } = c;
  const close = () =>
    c.set({ sheetFlight: undefined, focus: c.ui.sheetOpener ?? `[data-flight="${f}"][data-action="open"]` });
  const backdrop = button('backdrop', 'backdrop', close);
  backdrop.setAttribute('aria-label', t.close);
  backdrop.tabIndex = -1;

  const s = el('section', undefined, 'sheet');
  s.dataset.slot = 'sheet';
  s.setAttribute('role', 'dialog');
  s.setAttribute('aria-modal', 'true');
  s.setAttribute('aria-label', t.sheetLabel);
  s.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  const info = flightInfo(c, f);
  const head = el('div', undefined, 'sheet-head');
  const title = el('div', undefined, 'sheet-title');
  const name = el('span', undefined, 'sheet-flight');
  name.append(ltr(f), document.createTextNode(info.time ? ` · ${info.time}` : ''));
  title.append(name, el('span', info.airline, 'sheet-airline'));
  const tools = el('div', undefined, 'sheet-tools');
  const on = isFavourite(c, f);
  const fav = button('pill strong-ink', 'favourite', () => c.set({ toggleFavourite: f, focus: '[data-slot="sheet"] [data-action="favourite"]' }));
  fav.setAttribute('aria-pressed', String(on));
  fav.append(star(on), el('span', on ? t.inFavourites : t.addFavourite));
  tools.append(fav);
  const x = button('round', 'close', close);
  x.setAttribute('aria-label', t.close);
  x.append(icon(ICON.close));
  tools.append(x);
  head.append(title, tools);
  s.append(el('span', undefined, 'grabber'), head, el('p', describe(c, f), 'sheet-text'), ...dayCards(c, f));
  return [backdrop, s];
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

/** Asks the browser not to evict site data once the first favourite exists (best effort). */
function requestPersistence(): void {
  try {
    void globalThis.navigator?.storage?.persist?.().catch(() => {});
  } catch {
    // Not supported or refused: favourites still work until site data is cleared.
  }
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
  const ui: UiState = { route: saved && views.has(saved) ? saved : first, favourites: store.favourites() };
  const theme = store.theme() ?? (existing === 'light' || existing === 'dark' ? existing : undefined);
  if (theme) ui.theme = theme;

  const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(t.locale, { timeZone: 'UTC', ...opts });

  const draw = (focus?: string): void => {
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
      favourites(c),
      summary(c),
      timeline(c),
      ...[heatmap(c), fares(c)].filter((n) => n !== null),
      el('footer', t.footer, 'footer'),
      ...sheet(c),
    );
    // Redrawing must never move the page: keep the scroll position, and focus without scrolling.
    const { scrollX, scrollY } = doc.defaultView ?? { scrollX: 0, scrollY: 0 };
    root.replaceChildren(page);
    if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    if (doc.defaultView && (doc.defaultView.scrollX !== scrollX || doc.defaultView.scrollY !== scrollY))
      doc.defaultView.scrollTo(scrollX, scrollY);
  };

  function set(change: Change): void {
    if (change.route && change.route !== ui.route) {
      ui.route = change.route;
      store.setRoute(change.route);
      delete ui.sheetFlight;
      delete ui.sheetOpener;
      delete ui.openFavourite;
    }
    if ('openFavourite' in change) {
      if (change.openFavourite) ui.openFavourite = change.openFavourite;
      else delete ui.openFavourite;
    }
    if (change.toggleFavourite) {
      const f = change.toggleFavourite;
      const wasEmpty = ui.favourites.length === 0;
      ui.favourites = ui.favourites.includes(f) ? ui.favourites.filter((x) => x !== f) : [...ui.favourites, f];
      if (ui.openFavourite === f && !ui.favourites.includes(f)) delete ui.openFavourite;
      store.setFavourites(ui.favourites);
      if (wasEmpty && ui.favourites.length) requestPersistence();
    }
    if ('sheetFlight' in change) {
      if (change.sheetFlight) {
        ui.sheetFlight = change.sheetFlight;
        if (change.focus) ui.sheetOpener = change.focus;
        else delete ui.sheetOpener;
      } else {
        delete ui.sheetFlight;
        delete ui.sheetOpener;
      }
    }
    if (change.theme) {
      ui.theme = change.theme;
      store.setTheme(change.theme);
    }
    draw(change.sheetFlight ? '[data-slot="sheet"] [data-action="close"]' : change.focus);
  }

  draw();
}

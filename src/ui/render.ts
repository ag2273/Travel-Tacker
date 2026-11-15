import { buildRouteView, localDateIn } from '../domain';
import type {
  FareRow,
  Footnote,
  HistoryCell,
  LocalDate,
  OperationStatus,
  RouteView,
  ScheduleRow,
  Streak,
} from '../domain';
import type { Snapshot } from '../snapshot';
import { STRINGS } from './i18n';
import type { Lang, Strings } from './i18n';

/** History symbol for every status that is not shown as a plain time. */
const SYMBOL: Partial<Record<OperationStatus, string>> = {
  unconfirmed: '—',
  'not-scheduled': '···',
  'arrival-pending': '?',
  cancelled: '×',
  'arrived-no-takeoff-time': '✓',
};
const LEGEND_ORDER: OperationStatus[] = [
  'unconfirmed',
  'not-scheduled',
  'arrival-pending',
  'cancelled',
  'arrived-no-takeoff-time',
];

// ---- language and formatting (Arabic-Indic digits in Arabic; times stay HH:MM) ----

// Set once at the start of each (synchronous) render.
let t: Strings = STRINGS.ar;
let fmt: (opts: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat;

const asUtcDate = (d: LocalDate) => new Date(`${d}T00:00:00Z`);
const dayMonth = (d: LocalDate) => fmt({ day: 'numeric', month: t.monthStyle }).format(asUtcDate(d));
const weekday = (d: LocalDate) => fmt({ weekday: 'long' }).format(asUtcDate(d));

function dateRange(from: LocalDate, to: LocalDate): string {
  const month = fmt({ month: 'long' });
  const sameMonth = month.format(asUtcDate(from)) === month.format(asUtcDate(to));
  return t.dateRange(dayMonth(from), dayMonth(to), sameMonth, fmt({ day: 'numeric' }).format(asUtcDate(from)));
}

function footnoteText(f: Footnote, view: RouteView): string {
  if (f.kind === 'takeoff-after-midnight') {
    return t.takeoffAfterMidnight(
      f.marker,
      f.flightNumber,
      dayMonth(f.scheduledDate),
      dayMonth(f.takeoffDate),
      Number(f.takeoffTime.slice(0, 2)) < 6,
    );
  }
  return t.diverted(
    f.marker,
    f.flightNumber,
    dayMonth(f.scheduledDate),
    f.divertedTo,
    f.arrived ? t.city[view.destination] : null,
  );
}

// ---- DOM helpers ----

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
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

function th(text: string, scope: 'col' | 'row' | 'rowgroup', className?: string): HTMLTableCellElement {
  const cell = el('th', text, className);
  cell.scope = scope;
  return cell;
}

// ---- sections ----

function streakCell(streak: Streak, tracked: boolean): HTMLTableCellElement {
  const td = el('td', undefined, 'streak');
  if (!tracked) {
    td.append(el('span', t.noTrackingData, 'muted'));
    return td;
  }
  if (streak.days === 0 || !streak.since) {
    td.append(el('span', '—', 'muted'));
    return td;
  }
  td.append(el('strong', t.streakDays(streak.days)), el('span', t.since(dayMonth(streak.since)), 'since'));
  return td;
}

function scheduleRow(r: ScheduleRow): HTMLTableRowElement {
  const tr = el('tr');
  const flight = th('', 'row', 'flight');
  flight.append(ltr(r.flightNumber, 'flight-number'), el('span', t.airline[r.airline] ?? r.airlineName ?? r.airline, 'airline'));
  if (r.isNew) flight.append(el('span', t.addedToday, 'badge'));
  const dep = el('td', undefined, 'time');
  dep.append(r.scheduledDeparture ? ltr(r.scheduledDeparture, 'ltr strong') : el('span', t.notConfirmed, 'muted'));
  tr.append(flight, dep, streakCell(r.streak, r.tracked));
  return tr;
}

function scheduleSection(view: RouteView): HTMLElement {
  const section = el('section', undefined, 'card-section schedule');
  const title = el('h3', t.tomorrowSchedule);
  title.append(el('span', `${weekday(view.tomorrow)} ${dayMonth(view.tomorrow)}`, 'sub'));
  section.append(title);
  if (view.schedule.length === 0) {
    section.append(el('p', t.noFlights, 'muted'));
    return section;
  }
  const table = el('table', undefined, 'schedule-table');
  const head = el('tr');
  head.append(th(t.colFlight, 'col'), th(t.colDeparture, 'col'), th(t.colStreak, 'col'));
  table.append(el('thead'), el('tbody'));
  table.tHead!.append(head);
  table.tBodies[0]!.append(...view.schedule.map(scheduleRow));
  section.append(table);
  return section;
}

function fareCard(f: FareRow, view: RouteView): HTMLElement {
  const card = el('li', undefined, 'fare-card');
  card.append(el('strong', t.airline[f.airline] ?? f.airlineName ?? f.airline, 'airline'));
  if (f.lowestPriceSar === undefined) {
    card.append(el('span', t.notConfirmed, 'muted'));
    return card;
  }
  const checked = new Intl.DateTimeFormat(t.locale, {
    timeZone: view.originTimeZone,
    day: 'numeric',
    month: t.monthStyle,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(f.checkedAt!));
  card.append(el('span', t.fareFrom(t.price(f.lowestPriceSar)), 'price'), el('span', t.fareChecked(checked), 'muted checked'));
  return card;
}

function faresSection(view: RouteView): HTMLElement | null {
  if (view.fares.length === 0) return null;
  const section = el('section', undefined, 'card-section fares');
  section.dataset.slot = 'fares';
  const list = el('ul', undefined, 'fare-cards');
  list.append(...view.fares.map((f) => fareCard(f, view)));
  section.append(el('h3', t.faresTitle), list);
  return section;
}

function historyCell(c: HistoryCell): HTMLTableCellElement {
  const td = el('td', undefined, `cell status-${c.status}`);
  const sym = SYMBOL[c.status];
  const label = t.legend[c.status];
  if (c.takeoffTime) {
    td.append(ltr(c.takeoffTime, 'ltr strong'));
    if (c.status === 'arrival-pending') td.append(el('span', '?', 'mark'));
  } else {
    td.append(el('span', sym ?? '—', 'symbol'));
  }
  if (c.footnote) td.append(el('sup', c.footnote, 'mark'));
  if (label) td.title = label;
  return td;
}

function historySection(view: RouteView): HTMLElement {
  const section = el('section', undefined, 'card-section history');
  const city = t.city[view.origin];
  section.append(
    el('h3', t.historyTitle),
    el('p', t.historySubtitle(city), 'subtitle'),
    el('p', dateRange(view.range.from, view.range.to), 'range'),
  );

  const scroller = el('div', undefined, 'table-scroll');
  scroller.tabIndex = 0;
  const table = el('table', undefined, 'history-table');
  table.append(el('caption', t.historyCaption(dateRange(view.range.from, view.range.to)), 'visually-hidden'));
  const head = el('tr');
  head.append(th(t.colDay, 'col', 'day'));
  for (const f of view.historyFlights) {
    const h = th('', 'col');
    h.append(ltr(f, 'flight-number'));
    head.append(h);
  }
  table.append(el('thead'));
  table.tHead!.append(head);

  for (const week of view.history) {
    const body = el('tbody');
    const bar = el('tr', undefined, 'week-bar');
    const barCell = th(dateRange(week.from, week.to), 'rowgroup');
    barCell.colSpan = view.historyFlights.length + 1;
    bar.append(barCell);
    body.append(bar);
    for (const row of week.rows) {
      const tr = el('tr');
      const day = th('', 'row', 'day');
      day.append(
        el('span', weekday(row.date), 'weekday'),
        el('span', dayMonth(row.date), 'date'),
      );
      tr.append(day, ...row.cells.map(historyCell));
      body.append(tr);
    }
    table.append(body);
  }
  scroller.append(table);
  section.append(scroller);

  const legend = el('div', undefined, 'legend');
  legend.append(el('h4', t.legendTitle));
  const list = el('ul');
  for (const s of LEGEND_ORDER) {
    const item = el('li');
    item.append(el('span', SYMBOL[s]!, 'symbol'), el('span', t.legend[s]));
    list.append(item);
  }
  legend.append(list);
  if (view.untrackedFlights.length) legend.append(el('p', t.untrackedFlights(view.untrackedFlights), 'muted untracked'));
  section.append(legend);

  if (view.footnotes.length) {
    const notes = el('ul', undefined, 'footnotes');
    for (const f of view.footnotes) notes.append(el('li', footnoteText(f, view)));
    section.append(notes);
  }
  section.append(el('p', t.note, 'note'));
  return section;
}

function renderRoute(view: RouteView, generatedAt: string): HTMLElement {
  const section = el('section', undefined, `route route-${view.id}`);
  section.dataset.route = view.id;
  section.setAttribute('aria-labelledby', `title-${view.id}`);

  const header = el('header', undefined, 'route-header');
  const h2 = el('h2', t.route(t.city[view.origin], t.city[view.destination]));
  h2.id = `title-${view.id}`;
  const updated = new Intl.DateTimeFormat(t.locale, {
    timeZone: view.originTimeZone,
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(generatedAt));
  header.append(
    h2,
    ltr(`${view.origin} → ${view.destination}`, 'route-code'),
    el('p', t.updated(updated), 'updated'),
  );

  section.append(header, scheduleSection(view), ...[faresSection(view)].filter((n) => n !== null), historySection(view));
  return section;
}

/** Renders every route of the snapshot as seen at `now` (today = the local date at each origin). */
export function renderApp(root: HTMLElement, snapshot: Snapshot, now: Date, lang: Lang = 'ar'): void {
  t = STRINGS[lang];
  fmt = (opts) => new Intl.DateTimeFormat(t.locale, { timeZone: 'UTC', ...opts });
  const views = snapshot.routes.map((r) => buildRouteView(r, localDateIn(r.originTimeZone, now)));
  root.replaceChildren(
    ...views.map((v) => renderRoute(v, snapshot.generatedAt)),
    el('footer', t.footer),
  );
}

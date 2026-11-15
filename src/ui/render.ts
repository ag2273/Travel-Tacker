import { buildRouteView, localDateIn } from '../domain';
import type {
  AirlineCode,
  AirportCode,
  Footnote,
  HistoryCell,
  LocalDate,
  OperationStatus,
  RouteView,
  ScheduleRow,
  Streak,
} from '../domain';
import type { Snapshot } from '../snapshot';

const CITY: Record<AirportCode, string> = { CAI: 'القاهرة', RUH: 'الرياض' };

const AIRLINE: Record<AirlineCode, string> = {
  SV: 'السعودية',
  XY: 'طيران ناس',
  F3: 'طيران أديل',
};

/** History symbol and its legend text for every status that is not shown as a plain time. */
const SYMBOL: Partial<Record<OperationStatus, { symbol: string; label: string }>> = {
  unconfirmed: { symbol: '—', label: 'بيانات غير موثّقة' },
  'not-scheduled': { symbol: '···', label: 'غير مجدولة' },
  'arrival-pending': { symbol: '?', label: 'أقلعت والوصول قيد التحقق' },
  cancelled: { symbol: '×', label: 'إلغاء مؤكَّد' },
  'arrived-no-takeoff-time': { symbol: '✓', label: 'وصلت، وقت المدرج غير موثّق' },
};
const LEGEND_ORDER: OperationStatus[] = [
  'unconfirmed',
  'not-scheduled',
  'arrival-pending',
  'cancelled',
  'arrived-no-takeoff-time',
];

// ---- formatting (Arabic-Indic digits for dates and counts; times stay HH:MM) ----

const asUtcDate = (d: LocalDate) => new Date(`${d}T00:00:00Z`);
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC', ...opts });
const dayMonthFmt = fmt({ day: 'numeric', month: 'long' });
const dayFmt = fmt({ day: 'numeric' });
const weekdayFmt = fmt({ weekday: 'long' });
const monthFmt = fmt({ month: 'long' });
const num = new Intl.NumberFormat('ar-EG');

const dayMonth = (d: LocalDate) => dayMonthFmt.format(asUtcDate(d));

function dateRange(from: LocalDate, to: LocalDate): string {
  const sameMonth = monthFmt.format(asUtcDate(from)) === monthFmt.format(asUtcDate(to));
  const start = sameMonth ? dayFmt.format(asUtcDate(from)) : dayMonth(from);
  return `من ${start} إلى ${dayMonth(to)}`;
}

/** Arabic count of days: ١ يوم، ٢ يومان، ٣–١٠ أيام، ١١+ يومًا. */
function daysCount(n: number): string {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  return `${num.format(n)} ${n <= 10 ? 'أيام' : 'يومًا'}`;
}

function divertedPhrase(place: string | undefined): string {
  if (!place) return 'حُوِّلت';
  return place.startsWith('ال') ? `حُوِّلت لل${place.slice(2)}` : `حُوِّلت إلى ${place}`;
}

function footnoteText(f: Footnote, view: RouteView): string {
  if (f.kind === 'takeoff-after-midnight') {
    const when = Number(f.takeoffTime.slice(0, 2)) < 6 ? 'فجر' : 'يوم';
    return `${f.marker} رحلة ${f.flightNumber} ليوم ${dayMonth(f.scheduledDate)} أقلعت ${when} ${dayMonth(f.takeoffDate)}.`;
  }
  const arrived = f.arrived ? ` ثم وصلت ${CITY[view.destination]}` : '';
  return `${f.marker} رحلة ${f.flightNumber} ليوم ${dayMonth(f.scheduledDate)} ${divertedPhrase(f.divertedTo)}${arrived}.`;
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

function streakCell(streak: Streak): HTMLTableCellElement {
  const td = el('td', undefined, 'streak');
  if (streak.days === 0 || !streak.since) {
    td.append(el('span', '—', 'muted'));
    return td;
  }
  td.append(el('strong', daysCount(streak.days)), el('span', `من ${dayMonth(streak.since)}`, 'since'));
  return td;
}

function scheduleRow(r: ScheduleRow): HTMLTableRowElement {
  const tr = el('tr');
  const flight = th('', 'row', 'flight');
  flight.append(ltr(r.flightNumber, 'flight-number'), el('span', AIRLINE[r.airline], 'airline'));
  if (r.isNew) flight.append(el('span', 'مضافة اليوم', 'badge'));
  const dep = el('td', undefined, 'time');
  dep.append(r.scheduledDeparture ? ltr(r.scheduledDeparture, 'ltr strong') : el('span', 'غير مؤكَّد', 'muted'));
  tr.append(flight, dep, streakCell(r.streak));
  return tr;
}

function scheduleSection(view: RouteView): HTMLElement {
  const section = el('section', undefined, 'card-section schedule');
  const title = el('h3', 'مواعيد الغد');
  title.append(el('span', `${weekdayFmt.format(asUtcDate(view.tomorrow))} ${dayMonth(view.tomorrow)}`, 'sub'));
  section.append(title);
  if (view.schedule.length === 0) {
    section.append(el('p', 'لا توجد رحلات مجدولة', 'muted'));
    return section;
  }
  const table = el('table', undefined, 'schedule-table');
  const head = el('tr');
  head.append(th('الرحلة', 'col'), th('الإقلاع المجدول', 'col'), th('تشغيل مباشر متتالٍ', 'col'));
  table.append(el('thead'), el('tbody'));
  table.tHead!.append(head);
  table.tBodies[0]!.append(...view.schedule.map(scheduleRow));
  section.append(table);
  return section;
}

function historyCell(c: HistoryCell): HTMLTableCellElement {
  const td = el('td', undefined, `cell status-${c.status}`);
  const sym = SYMBOL[c.status];
  if (c.takeoffTime) {
    td.append(ltr(c.takeoffTime, 'ltr strong'));
    if (c.status === 'arrival-pending') td.append(el('span', '?', 'mark'));
  } else {
    td.append(el('span', sym?.symbol ?? '—', 'symbol'));
  }
  if (c.footnote) td.append(el('sup', c.footnote, 'mark'));
  if (sym) td.title = sym.label;
  return td;
}

function historySection(view: RouteView): HTMLElement {
  const section = el('section', undefined, 'card-section history');
  const city = CITY[view.origin];
  section.append(
    el('h3', 'الإقلاع الفعلي من المدرج'),
    el('p', `بتوقيت ${city}، حسب يوم الرحلة المجدول`, 'subtitle'),
    el('p', dateRange(view.range.from, view.range.to), 'range'),
  );

  const scroller = el('div', undefined, 'table-scroll');
  scroller.tabIndex = 0;
  const table = el('table', undefined, 'history-table');
  table.append(el('caption', `سجل الإقلاع ${dateRange(view.range.from, view.range.to)}`, 'visually-hidden'));
  const head = el('tr');
  head.append(th('اليوم', 'col', 'day'));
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
        el('span', weekdayFmt.format(asUtcDate(row.date)), 'weekday'),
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
  legend.append(el('h4', 'حالات السجل'));
  const list = el('ul');
  for (const s of LEGEND_ORDER) {
    const item = el('li');
    item.append(el('span', SYMBOL[s]!.symbol, 'symbol'), el('span', SYMBOL[s]!.label));
    list.append(item);
  }
  legend.append(list);
  section.append(legend);

  if (view.footnotes.length) {
    const notes = el('ul', undefined, 'footnotes');
    for (const f of view.footnotes) notes.append(el('li', footnoteText(f, view)));
    section.append(notes);
  }
  section.append(el('p', 'التشغيل المباشر يُحسب بعد تأكيد الإقلاع والوصول للمطارين.', 'note'));
  return section;
}

function renderRoute(view: RouteView, generatedAt: string): HTMLElement {
  const section = el('section', undefined, `route route-${view.id}`);
  section.dataset.route = view.id;
  section.setAttribute('aria-labelledby', `title-${view.id}`);

  const header = el('header', undefined, 'route-header');
  const h2 = el('h2', `${CITY[view.origin]} إلى ${CITY[view.destination]}`);
  h2.id = `title-${view.id}`;
  const updated = new Intl.DateTimeFormat('ar-EG', {
    timeZone: view.originTimeZone,
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(generatedAt));
  header.append(
    h2,
    ltr(`${view.origin} → ${view.destination}`, 'route-code'),
    el('p', `تحديث ${updated}`, 'updated'),
  );

  // T4 fills this slot with the lowest fares.
  const fares = el('div', undefined, 'fares-slot');
  fares.dataset.slot = 'fares';
  fares.hidden = true;

  section.append(header, scheduleSection(view), fares, historySection(view));
  return section;
}

/** Renders every route of the snapshot as seen at `now` (today = the local date at each origin). */
export function renderApp(root: HTMLElement, snapshot: Snapshot, now: Date): void {
  const views = snapshot.routes.map((r) => buildRouteView(r, localDateIn(r.originTimeZone, now)));
  root.replaceChildren(
    ...views.map((v) => renderRoute(v, snapshot.generatedAt)),
    el('footer', 'البيانات: AeroDataBox'),
  );
}

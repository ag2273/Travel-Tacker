import type { AirlineCode, OperationStatus } from '../domain';

export type Lang = 'ar' | 'en';

export interface Strings {
  /** BCP 47 locale for dates and numbers. */
  locale: string;
  monthStyle: 'long' | 'short';
  city: { CAI: string; RUH: string };
  /** Known airlines; other codes fall back to the source's name. */
  airline: Partial<Record<AirlineCode, string>>;
  legend: Partial<Record<OperationStatus, string>>;
  route: (origin: string, destination: string) => string;
  updated: (when: string) => string;
  tomorrowSchedule: string;
  noFlights: string;
  faresTitle: string;
  fareFrom: (price: string) => string;
  fareChecked: (time: string) => string;
  /** Formats a SAR amount in this language's digits. */
  price: (n: number) => string;
  colFlight: string;
  colDeparture: string;
  colStreak: string;
  addedToday: string;
  notConfirmed: string;
  streakDays: (n: number) => string;
  since: (date: string) => string;
  historyTitle: string;
  historySubtitle: (city: string) => string;
  dateRange: (from: string, to: string, sameMonth: boolean, fromDay: string) => string;
  historyCaption: (range: string) => string;
  colDay: string;
  legendTitle: string;
  noTrackingData: string;
  untrackedFlights: (flights: string[]) => string;
  takeoffAfterMidnight: (marker: string, flight: string, scheduled: string, takeoff: string, early: boolean) => string;
  diverted: (marker: string, flight: string, scheduled: string, place: string | undefined, arrivedAt: string | null) => string;
  note: string;
  footer: string;
  loadError: string;
}

const num = new Intl.NumberFormat('ar-EG');

function arDivertedPhrase(place: string | undefined): string {
  if (!place) return 'حُوِّلت';
  return place.startsWith('ال') ? `حُوِّلت لل${place.slice(2)}` : `حُوِّلت إلى ${place}`;
}

const ar: Strings = {
  locale: 'ar-EG',
  monthStyle: 'long',
  city: { CAI: 'القاهرة', RUH: 'الرياض' },
  airline: {
    SV: 'السعودية',
    XY: 'طيران ناس',
    F3: 'طيران أديل',
    MS: 'مصر للطيران',
    NP: 'النيل للطيران',
    RX: 'طيران الرياض',
    SM: 'إير كايرو',
    E5: 'العربية للطيران مصر',
  },
  legend: {
    unconfirmed: 'بيانات غير موثّقة',
    'not-scheduled': 'غير مجدولة',
    'arrival-pending': 'أقلعت والوصول قيد التحقق',
    cancelled: 'إلغاء مؤكَّد',
    'arrived-no-takeoff-time': 'وصلت، وقت المدرج غير موثّق',
  },
  route: (o, d) => `${o} إلى ${d}`,
  updated: (w) => `تحديث ${w}`,
  tomorrowSchedule: 'مواعيد الغد',
  noFlights: 'لا توجد رحلات مجدولة',
  faresTitle: 'أسعار الذهاب الاقتصادي بالريال السعودي',
  fareFrom: (p) => `من ${p}`,
  fareChecked: (t) => `آخر رصد ${t}`,
  price: (n) => num.format(n),
  colFlight: 'الرحلة',
  colDeparture: 'الإقلاع المجدول',
  colStreak: 'تشغيل مباشر متتالٍ',
  addedToday: 'مضافة اليوم',
  notConfirmed: 'غير مؤكَّد',
  // Arabic count of days: ١ يوم، ٢ يومان، ٣–١٠ أيام، ١١+ يومًا.
  streakDays: (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : `${num.format(n)} ${n <= 10 ? 'أيام' : 'يومًا'}`),
  since: (d) => `من ${d}`,
  historyTitle: 'الإقلاع الفعلي من المدرج',
  historySubtitle: (city) => `بتوقيت ${city}، حسب يوم الرحلة المجدول`,
  dateRange: (from, to, sameMonth, fromDay) => `من ${sameMonth ? fromDay : from} إلى ${to}`,
  historyCaption: (r) => `سجل الإقلاع ${r}`,
  colDay: 'اليوم',
  legendTitle: 'حالات السجل',
  noTrackingData: 'لا توجد بيانات تتبّع',
  untrackedFlights: (f) => `رحلات بدون بيانات تتبّع: ${f.join('، ')}`,
  takeoffAfterMidnight: (m, f, s, t, early) => `${m} رحلة ${f} ليوم ${s} أقلعت ${early ? 'فجر' : 'يوم'} ${t}.`,
  diverted: (m, f, s, place, arrived) =>
    `${m} رحلة ${f} ليوم ${s} ${arDivertedPhrase(place)}${arrived ? ` ثم وصلت ${arrived}` : ''}.`,
  note: 'التشغيل المباشر يُحسب بعد تأكيد الإقلاع والوصول للمطارين.',
  footer: 'البيانات: AeroDataBox',
  loadError: 'تعذّر تحميل البيانات',
};

/** Places the data source reports in Arabic, shown in English when known. */
const EN_PLACES: Record<string, string> = { المدينة: 'Medina', جدة: 'Jeddah', الدمام: 'Dammam', الرياض: 'Riyadh', القاهرة: 'Cairo' };

const en: Strings = {
  locale: 'en-GB',
  monthStyle: 'short',
  city: { CAI: 'Cairo', RUH: 'Riyadh' },
  airline: {
    SV: 'Saudia',
    XY: 'flynas',
    F3: 'flyadeal',
    MS: 'EgyptAir',
    NP: 'Nile Air',
    RX: 'Riyadh Air',
    SM: 'Air Cairo',
    E5: 'Air Arabia Egypt',
  },
  legend: {
    unconfirmed: 'unconfirmed data',
    'not-scheduled': 'not scheduled',
    'arrival-pending': 'took off, arrival being verified',
    cancelled: 'cancellation confirmed',
    'arrived-no-takeoff-time': 'arrived, runway time unconfirmed',
  },
  route: (o, d) => `${o} to ${d}`,
  updated: (w) => `Updated ${w}`,
  tomorrowSchedule: "Tomorrow's schedule",
  noFlights: 'No scheduled flights',
  faresTitle: 'Lowest one-way economy fares (SAR)',
  fareFrom: (p) => `from ${p}`,
  fareChecked: (t) => `checked ${t}`,
  price: (n) => new Intl.NumberFormat('en-GB').format(n),
  colFlight: 'Flight',
  colDeparture: 'Scheduled departure',
  colStreak: 'Consecutive direct operation',
  addedToday: 'Added today',
  notConfirmed: 'Not confirmed',
  streakDays: (n) => `${n} ${n === 1 ? 'day' : 'days'}`,
  since: (d) => `since ${d}`,
  historyTitle: 'Actual runway takeoff',
  historySubtitle: (city) => `${city} time, by scheduled flight date`,
  dateRange: (from, to, sameMonth, fromDay) => `${sameMonth ? fromDay : from} to ${to}`,
  historyCaption: (r) => `Takeoff history ${r}`,
  colDay: 'Day',
  legendTitle: 'History key',
  noTrackingData: 'No tracking data',
  untrackedFlights: (f) => `Flights without tracking data: ${f.join(', ')}`,
  takeoffAfterMidnight: (m, f, s, t) => `${m} Flight ${f} of ${s} took off early on ${t}.`,
  diverted: (m, f, s, place, arrived) => {
    const where = place ? `diverted to ${EN_PLACES[place] ?? place}` : 'diverted';
    return `${m} Flight ${f} of ${s} was ${where}${arrived ? `, then reached ${arrived}` : ''}.`;
  },
  note: 'Direct operation counts only after takeoff and landing are confirmed at both airports.',
  footer: 'Data: AeroDataBox',
  loadError: 'Could not load data',
};

export const STRINGS: Record<Lang, Strings> = { ar, en };

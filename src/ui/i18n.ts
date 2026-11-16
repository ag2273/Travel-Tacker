import type { AirlineCode, OperationStatus } from '../domain';

export type Lang = 'ar' | 'en';

export interface Strings {
  /** BCP 47 locale for dates and numbers; Arabic uses Western digits (`nu-latn`). */
  locale: string;
  monthStyle: 'long' | 'short';
  city: { CAI: string; RUH: string };
  /** Known airlines; other codes fall back to the source's name. */
  airline: Partial<Record<AirlineCode, string>>;
  routeTitle: (origin: string, destination: string) => string;
  /** The flip button: the other direction. */
  flipLabel: (origin: string, destination: string) => string;
  updated: (when: string) => string;
  toDark: string;
  toLight: string;
  /** The language switch, written in the other language. */
  otherLanguage: string;
  summaryLabel: string;
  cheapestTomorrow: string;
  sar: string;
  notAvailable: string;
  flightsTomorrow: string;
  /** "8 رحلات مباشرة، منها 6 لها سجل إقلاع" without the leading count. */
  flightsNote: (count: number, tracked: number) => string;
  mostPunctual: string;
  /** "عادةً +23 د" */
  usually: (delay: string) => string;
  notEnoughData: string;
  /** Short delay vs schedule: "+39 د", "+2 س 19 د", "مبكرة 3 د", "في الموعد". */
  delay: (minutes: number) => string;
  /** A duration in words: "ساعتين و19 دقيقة". */
  duration: (minutes: number) => string;
  /** The flight sheet's paragraph for a flight with a delay record. */
  describe: (p: { typical: number; onTimePercent: number; worst: number; streakDays: number; fare?: { airline: string; price: string } }) => string;
  /** The same for a flight without one. */
  describeUntracked: (fare?: { airline: string; price: string }) => string;
  /** Day card text for a day without a takeoff time, and the diverted mark. */
  dayStatus: Partial<Record<OperationStatus, string>>;
  daysHeader: (days: number) => string;
  swipeHint: string;
  sheetLabel: string;
  close: string;
  heatTitle: (days: number) => string;
  heatHint: string;
  legend: { onTime: string; moderate: string; late: string; veryLate: string; cancelled: string; noData: string };
  favouritesTitle: string;
  favouritesEmpty: string;
  favouritesNote: string;
  addFavourite: string;
  inFavourites: string;
  removeFavourite: string;
  /** The line under a favourite: its regularity or why there is none. */
  favouriteSub: (f: { tracked: boolean; scheduled: boolean; hasDelays: boolean; streakDays: number }) => string;
  timelineTitle: string;
  timelineHint: string;
  timeNotConfirmed: (flights: string[]) => string;
  noFlights: string;
  faresTitle: string;
  faresHint: string;
  faresChecked: (when: string) => string;
  untrackedNote: (flights: string[]) => string;
  footer: string;
  loadError: string;
}

const LATN = 'ar-EG-u-nu-latn';

/** Arabic counted noun: 1 and 2 as words, 3–10 with the plural, 11+ with the singular. */
function arCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n} ${n <= 10 ? few : many}`;
}

function arDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const mins = arCount(m, 'دقيقة واحدة', 'دقيقتين', 'دقائق', 'دقيقة');
  if (h === 0) return mins;
  const hours = arCount(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
  return m ? `${hours} و${mins}` : hours;
}

function shortDelay(minutes: number, hour: string, minute: string): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} ${minute}`;
  return m ? `${h} ${hour} ${m} ${minute}` : `${h} ${hour}`;
}

const ar: Strings = {
  locale: LATN,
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
    E5: 'العربية مصر',
    NE: 'نسما',
  },
  routeTitle: (o, d) => `من ${o} إلى ${d}`,
  flipLabel: (o, d) => `${o} ← ${d}`,
  updated: (w) => `آخر تحديث ${w}`,
  toDark: 'الوضع الليلي',
  toLight: 'الوضع النهاري',
  otherLanguage: 'English',
  summaryLabel: 'خلاصة الغد',
  cheapestTomorrow: 'أرخص تذكرة غدًا',
  sar: 'ر.س',
  notAvailable: 'غير متاح',
  flightsTomorrow: 'رحلات الغد',
  flightsNote: (n, tracked) => {
    const noun = n === 1 ? 'رحلة مباشرة' : n === 2 ? 'رحلتان مباشرتان' : n <= 10 ? 'رحلات مباشرة' : 'رحلة مباشرة';
    if (tracked === 0) return `${noun}، لا سجل إقلاع لأي منها`;
    return `${noun}، منها ${tracked} لها سجل إقلاع`;
  },
  mostPunctual: 'أكثر الرحلات التزامًا',
  usually: (d) => `عادةً ${d}`,
  notEnoughData: 'لا توجد بيانات كافية',
  // The left-to-right mark keeps "+39" together in right-to-left text (otherwise it shows as "39+").
  delay: (m) => (m === 0 ? 'في الموعد' : m < 0 ? `مبكرة ${shortDelay(-m, 'س', 'د')}` : `\u200E+${shortDelay(m, 'س', 'د')}`),
  duration: arDuration,
  describe: ({ typical, onTimePercent, worst, streakDays, fare }) => {
    let s = typical > 0 ? `تقلع عادةً متأخرة ${arDuration(typical)} عن موعدها` : 'تقلع عادةً في موعدها';
    s += onTimePercent > 0 ? `، والتزمت بالموعد في ${onTimePercent}% من الأيام` : '، ولم تلتزم بالموعد في أي يوم';
    if (worst > 0) s += `، وكان أسوأ تأخير ${arDuration(worst)}`;
    s += '.';
    if (streakDays > 0)
      s += ` منتظمة منذ ${arCount(streakDays, 'يوم واحد', 'يومين متتاليين', 'أيام متتالية', 'يومًا متتاليًا')}.`;
    if (fare) s += ` أرخص تذكرة على ${fare.airline} غدًا ${fare.price} ر.س.`;
    return s;
  },
  describeUntracked: (fare) =>
    'لا يتوفر مصدر يتابع وقت إقلاعها الفعلي، لذا لا يوجد لها سجل تأخير.' +
    (fare ? ` أرخص تذكرة على ${fare.airline} غدًا ${fare.price} ر.س.` : ''),
  dayStatus: {
    cancelled: 'أُلغيت',
    'arrived-no-takeoff-time': 'وصلت',
    unconfirmed: 'غير موثّق',
    'not-scheduled': 'غير مجدولة',
    diverted: 'حُوِّلت',
  },
  daysHeader: (n) => `آخر ${n} يومًا، الأحدث أولاً`,
  swipeHint: 'اسحب لعرض الأيام الأقدم',
  sheetLabel: 'تفاصيل الرحلة',
  close: 'إغلاق',
  heatTitle: (n) => `آخر ${n} يومًا في نظرة واحدة`,
  heatHint: 'كل مربع يوم، ولونه يدل على دقائق التأخير عن الموعد المقرر. اضغط على أي صف لعرض تفاصيله.',
  legend: {
    onTime: 'حتى 15 د',
    moderate: '16–45 د',
    late: '46 د – 2 س',
    veryLate: 'أكثر من 2 س',
    cancelled: 'ملغاة',
    noData: 'لا بيانات',
  },
  favouritesTitle: 'رحلاتي',
  favouritesEmpty: 'اضغط على أي رحلة في الخط الزمني أو الخريطة، ثم على النجمة لتثبيتها هنا.',
  favouritesNote: 'تُحفظ على هذا الجهاز فقط دون حاجة إلى حساب، وتُحذف إذا مُسحت بيانات الموقع أو فُتح التطبيق من متصفح أو جهاز آخر.',
  addFavourite: 'أضف إلى رحلاتي',
  inFavourites: 'في رحلاتي',
  removeFavourite: 'إزالة من رحلاتي',
  favouriteSub: ({ tracked, scheduled, hasDelays, streakDays }) => {
    if (!tracked) return 'لا يوجد سجل إقلاع';
    if (!scheduled) return 'غير مجدولة غدًا';
    if (!hasDelays) return 'بدأ تتبعها حديثًا';
    if (streakDays === 0) return 'انقطع انتظامها مؤخرًا';
    return `منتظمة منذ ${arCount(streakDays, 'يوم واحد', 'يومين', 'أيام', 'يومًا')}`;
  },
  timelineTitle: 'رحلات الغد على خط زمني واحد',
  timelineHint: 'كل نقطة رحلة؛ المملوءة لها سجل، ولونها يدل على تأخيرها المعتاد. اضغط على أي نقطة لعرض تفاصيلها.',
  timeNotConfirmed: (f) => `لم يتأكد موعد إقلاعها بعد: ${f.join('، ')}`,
  noFlights: 'لا توجد رحلات مجدولة غدًا',
  faresTitle: 'أسعار الذهاب غدًا',
  faresHint: 'أرخص تذكرة مباشرة على الدرجة الاقتصادية لكل شركة، بالريال السعودي',
  faresChecked: (w) => `آخر رصد للأسعار ${w}`,
  untrackedNote: (f) => `رحلات لا يتوفر لها وقت إقلاع فعلي، فلا تظهر في الخريطة: ${f.join('، ')}`,
  footer: 'البيانات: AeroDataBox',
  loadError: 'تعذّر تحميل البيانات',
};

const enCount = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
function enDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return enCount(m, 'minute');
  return m ? `${enCount(h, 'hour')} ${enCount(m, 'minute')}` : enCount(h, 'hour');
}
const enFare = (fare?: { airline: string; price: string }) => (fare ? ` Cheapest ${fare.airline} fare tomorrow: ${fare.price} SAR.` : '');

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
    NE: 'Nesma Airlines',
  },
  routeTitle: (o, d) => `From ${o} to ${d}`,
  flipLabel: (o, d) => `${o} → ${d}`,
  updated: (w) => `Updated ${w}`,
  toDark: 'Dark mode',
  toLight: 'Light mode',
  otherLanguage: 'العربية',
  summaryLabel: "Tomorrow's summary",
  cheapestTomorrow: 'Cheapest fare tomorrow',
  sar: 'SAR',
  notAvailable: 'Not available',
  flightsTomorrow: "Tomorrow's flights",
  flightsNote: (n, tracked) => {
    const noun = n === 1 ? 'direct flight' : 'direct flights';
    return tracked === 0 ? `${noun}, none with a takeoff record` : `${noun}, ${tracked} with a takeoff record`;
  },
  mostPunctual: 'Most punctual',
  usually: (d) => `usually ${d}`,
  notEnoughData: 'Not enough data',
  delay: (m) => (m === 0 ? 'on time' : m < 0 ? `${shortDelay(-m, 'h', 'min')} early` : `+${shortDelay(m, 'h', 'min')}`),
  duration: enDuration,
  describe: ({ typical, onTimePercent, worst, streakDays, fare }) => {
    let s = typical > 0 ? `Usually takes off ${enDuration(typical)} late` : 'Usually takes off on time';
    s += onTimePercent > 0 ? `, was on time on ${onTimePercent}% of days` : ', was never on time';
    s += worst > 0 ? `, and its worst delay was ${enDuration(worst)}.` : '.';
    if (streakDays > 0) s += ` Regular for ${enCount(streakDays, 'day')} in a row.`;
    return s + enFare(fare);
  },
  describeUntracked: (fare) => 'No source tracks its actual takeoff time, so it has no delay record.' + enFare(fare),
  dayStatus: {
    cancelled: 'Cancelled',
    'arrived-no-takeoff-time': 'Arrived',
    unconfirmed: 'Unconfirmed',
    'not-scheduled': 'Not scheduled',
    diverted: 'Diverted',
  },
  daysHeader: (n) => `Last ${n} days, newest first`,
  swipeHint: 'Swipe for older days',
  sheetLabel: 'Flight details',
  close: 'Close',
  heatTitle: (n) => `The last ${n} days at a glance`,
  heatHint: 'Each square is a day, coloured by minutes of delay against the schedule. Tap a row for its details.',
  legend: {
    onTime: 'up to 15 min',
    moderate: '16–45 min',
    late: '46 min – 2 h',
    veryLate: 'over 2 h',
    cancelled: 'cancelled',
    noData: 'no data',
  },
  favouritesTitle: 'My flights',
  favouritesEmpty: 'Tap any flight on the timeline or the heat map, then the star to pin it here.',
  favouritesNote: 'Kept on this device only, with no account. They are erased if site data is cleared, and do not show in another browser or on another device.',
  addFavourite: 'Add to my flights',
  inFavourites: 'In my flights',
  removeFavourite: 'Remove from my flights',
  favouriteSub: ({ tracked, scheduled, hasDelays, streakDays }) => {
    if (!tracked) return 'No takeoff record';
    if (!scheduled) return 'Not scheduled tomorrow';
    if (!hasDelays) return 'Tracking started recently';
    if (streakDays === 0) return 'Recently irregular';
    return `Regular for ${enCount(streakDays, 'day')}`;
  },
  timelineTitle: "Tomorrow's flights on one timeline",
  timelineHint: 'Each dot is a flight; filled ones have a record, coloured by their usual delay. Tap a dot for its details.',
  timeNotConfirmed: (f) => `Departure time not confirmed yet: ${f.join(', ')}`,
  noFlights: 'No flights scheduled tomorrow',
  faresTitle: "Tomorrow's one-way fares",
  faresHint: 'Cheapest direct economy fare per airline, in Saudi riyals',
  faresChecked: (w) => `Fares checked ${w}`,
  untrackedNote: (f) => `Flights with no actual takeoff time, so not on the heat map: ${f.join(', ')}`,
  footer: 'Data: AeroDataBox',
  loadError: 'Could not load data',
};

export const STRINGS: Record<Lang, Strings> = { ar, en };

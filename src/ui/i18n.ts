import type { AirlineCode } from '../domain';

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
  timelineTitle: 'رحلات الغد على خط زمني واحد',
  timelineHint: 'كل نقطة رحلة؛ المملوءة لها سجل، والمتقطعة لا سجل لها. اضغط على أي نقطة لعرض تفاصيلها.',
  timeNotConfirmed: (f) => `لم يتأكد موعد إقلاعها بعد: ${f.join('، ')}`,
  noFlights: 'لا توجد رحلات مجدولة غدًا',
  faresTitle: 'أسعار الذهاب غدًا',
  faresHint: 'أرخص تذكرة مباشرة على الدرجة الاقتصادية لكل شركة، بالريال السعودي',
  faresChecked: (w) => `آخر رصد للأسعار ${w}`,
  untrackedNote: (f) => `رحلات لا يتوفر لها وقت إقلاع فعلي، فلا سجل لها: ${f.join('، ')}`,
  footer: 'البيانات: AeroDataBox',
  loadError: 'تعذّر تحميل البيانات',
};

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
  timelineTitle: "Tomorrow's flights on one timeline",
  timelineHint: 'Each dot is a flight; filled ones have a record, dashed ones have none. Tap a dot for its details.',
  timeNotConfirmed: (f) => `Departure time not confirmed yet: ${f.join(', ')}`,
  noFlights: 'No flights scheduled tomorrow',
  faresTitle: "Tomorrow's one-way fares",
  faresHint: 'Cheapest direct economy fare per airline, in Saudi riyals',
  faresChecked: (w) => `Fares checked ${w}`,
  untrackedNote: (f) => `Flights with no actual takeoff time, so no record: ${f.join(', ')}`,
  footer: 'Data: AeroDataBox',
  loadError: 'Could not load data',
};

export const STRINGS: Record<Lang, Strings> = { ar, en };

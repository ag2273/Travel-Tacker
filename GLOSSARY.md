# Glossary

- **Route**: one direction of travel, either CAI→RUH or RUH→CAI. The page shows one route at a time; the flip button switches to the other, and the choice is remembered on the device.
- **Flight**: a scheduled service on a route identified by its flight number (e.g. SV310, XY274, F3608). Every airline on the route is kept: Saudia (SV), flynas (XY), flyadeal (F3), EgyptAir (MS), Nile Air (NP), Riyadh Air (RX), Air Cairo (SM), Air Arabia Egypt (E5); others show the name the data source gives.
- **Scheduled departure**: the timetable departure time, in the origin airport's local time.
- **Runway takeoff**: the actual time the aircraft left the runway (not gate pushback), in origin local time.
- **Operation day**: one flight on one *scheduled* local calendar date at the origin. A flight scheduled for 7 Nov that takes off at 00:17 on 8 Nov belongs to 7 Nov (shown with a footnote).
- **Observation**: what one data source reported about one operation day at one moment (`observedAt`). Several observations of the same operation day are merged: per fact, the latest observation that states it wins; a missing fact never erases a known one, and a confirmed landing is never withdrawn.
- **Not operating**: an observation that a complete departures window for a date did not list a known flight whose usual departure falls in that window. A later schedule that lists the flight withdraws it.
- **First seen**: the local date a flight number first appeared in a schedule. Days before it are `not-scheduled`.
- **Operation status**: the state of an operation day:
  - `confirmed`: runway takeoff and landing confirmed.
  - `arrival-pending`: took off, landing not yet confirmed.
  - `arrived-no-takeoff-time`: landing confirmed, runway takeoff time unknown.
  - `diverted`: landed somewhere else first (even if it later reached the destination).
  - `cancelled`: cancellation confirmed.
  - `unconfirmed`: on or after first seen, but no reliable data.
  - `not-scheduled`: before the flight was first seen, or a day it is not operating.
- **Direct operation**: an operation day with status `confirmed` or `arrived-no-takeoff-time` (both airports confirmed, no diversion).
- **Streak**: the number of consecutive direct operations ending at the latest completed operation day: yesterday, or earlier while the most recent days are still `arrival-pending` (those neither count nor reset). Days the flight is not operating are skipped wherever they fall. Any other status resets it. Shown as "تشغيل مباشر متتالٍ" with its start date.
- **Untracked flight**: a flight with no observation from any *actuals* source (any source other than `aerodatabox`, today `aviationstack`) in the history window plus tomorrow, i.e. no runway takeoff, arrival or cancellation fact from such a source. It has no heat-map row and its sheet says it has no delay record; its timeline dot is a dashed outline. When the route has no actuals observations at all, nothing is untracked.
- **History**: the 16 operation days before today, in Sunday-to-Saturday weeks, newest first.
- **Delay** (delay vs schedule): runway takeoff minus scheduled departure of an operation day, in whole minutes; negative when early. A takeoff after midnight still counts against its scheduled day. Unknown unless both times are known. Shown as "+39 د", "+2 س 19 د", "مبكرة 3 د" or "في الموعد".
- **Typical delay**: the median delay of a flight over the history days that have one. With it: on-time share (days with a delay of at most 15 minutes), worst delay and sample days. The **most punctual** flight is tomorrow's flight with the lowest typical delay over at least 8 sample days (or else the one with the most days).
- **Delay tier**: on time (up to 15 min), moderate (16–45), late (46 min–2 h), very late (over 2 h); a negative delay is early and coloured as on time.
- **New flight**: a flight first seen today ("مضافة اليوم").
  On the first day of tracking (when every flight is first seen) nothing counts as new.
- **Lowest fare**: the cheapest one-way economy fare per airline for the next travel date, in SAR.
- **Snapshot**: a JSON file the collector writes and the PWA reads. There is no database.
- **Collector**: the scheduled GitHub Actions job that fetches data and commits snapshots. Each run fetches tomorrow's departures (origin local) at both airports; the 21:00 Cairo run also fetches fares, and the 00:30 Cairo run also fetches the actual times of the last two days.

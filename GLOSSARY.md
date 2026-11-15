# Glossary

- **Route**: one direction of travel, either CAI→RUH or RUH→CAI. The app always shows two routes.
- **Flight**: a scheduled service on a route identified by its flight number (e.g. SV310, XY274, F3608). Airlines: Saudia (SV), flynas (XY), flyadeal (F3).
- **Scheduled departure**: the timetable departure time, in the origin airport's local time.
- **Runway takeoff**: the actual time the aircraft left the runway (not gate pushback), in origin local time.
- **Operation day**: one flight on one local calendar date at the origin.
- **Operation status**: the state of an operation day: `confirmed` (takeoff and landing confirmed), `arrival-pending` (took off, landing not yet confirmed), `cancelled`, `diverted`, `unconfirmed` (no reliable data), `not-scheduled`.
- **Streak**: the number of consecutive operation days, ending at the latest one, with status `confirmed`. Anything else resets it. Shown as "تشغيل مباشر متتالٍ" with its start date.
- **New flight**: a flight that appears in the schedule for the first time today ("مضافة اليوم").
- **Lowest fare**: the cheapest one-way economy fare per airline for the next travel date, in SAR.
- **Snapshot**: a JSON file the collector writes and the PWA reads. There is no database.
- **Collector**: the scheduled GitHub Actions job that fetches data and commits snapshots.

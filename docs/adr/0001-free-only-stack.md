# 0001: Free-only stack

Status: accepted (2026-11-15).

## Context

The owner requires every part of the app to cost nothing.

## Decision

- **Schedules**: AeroDataBox Basic (free on RapidAPI): 400 API units/month, 12-hour FIDS window, non-commercial use only, attribution required. Budget: about two collector runs per day.
- **Actual runway takeoff, landing and cancellation**: AviationStack free plan, 100 requests/month. `/v1/flights?dep_iata=…&arr_iata=…` returns about the last two days of the route. One request per route on the 00:30 Cairo run only (about 62 a month, capped at 90 by `data/usage.json`). The same run spends at most 6 more on weekly per-flight checks (`/v1/flights?flight_iata=…`) of flights never observed taking off, about 4 a month per such flight (about 16 a month for four), skipped once the month's count plus 2 a day reserved for the rest of the month's route queries would pass 95. With about 8 such flights the checks can exceed this and are then cut late in the month.
- **Backup for actual takeoff**: AirLabs (free plan). It works for our airports, but its schedules endpoint is near-real-time only, so it would need runs around each departure. Untried; kept in reserve.
- **Fares**: SerpApi Google Flights, free plan of 250 searches/month. One search per route per day.
- **Compute**: GitHub Actions cron.
- **Storage**: JSON snapshots committed to this repo. No database.
- **Hosting**: static PWA on Cloudflare Pages (free plan) on the owner's domain. The repo stays private; GitHub Actions' free private-repo minutes cover the collector.

## Consequences

- The data updates twice a day (owner confirmed), not in real time.
- Any new data source must have a free tier that fits the budget above. Write a new ADR before adding one.
- The page must credit AeroDataBox.
- Probing (2026-11-15) showed AeroDataBox's free data for HECA and OERK is schedule-only (`quality: ["Basic"]`, no revised, runway or actual times). It tells us which flights are scheduled on a date and when; the collector spends 2 units per airport per run, 2 runs a day (about 248 units a month, capped at 360 by `data/usage.json`).
- OpenSky has no useful coverage at CAI or RUH, so it is dropped as the backup.
- AviationStack is the actual runway takeoff source (decided 2026-11-15, recorded here instead of a separate ADR). Its timestamps carry a fake `+00:00` offset: each is the wall-clock time at that end's airport (`departure.timezone`, `arrival.timezone`), and the collector converts it to real UTC. Its observations have no coverage, so they never mark a flight not operating. Flights of airlines it does not list at all (in our sample, Riyadh Air, Air Cairo, Air Arabia Egypt) are untracked; a flight of a listed airline that it does not report on a date it covered is `not-observed` (2026-11-16: a probe showed such flights were either not operating or wrongly placed on Riyadh by AeroDataBox, and telling them apart would cost extra requests).

# 0001: Free-only stack

Status: accepted (2026-11-15). Pending owner confirmation: update cadence and public repo.

## Context

The owner requires every part of the app to cost nothing.

## Decision

- **Schedules and actual takeoff times**: AeroDataBox Basic (free on RapidAPI): 400 API units/month, 12-hour FIDS window, non-commercial use only, attribution required. Budget: about two collector runs per day.
- **Backup for actual takeoff**: OpenSky Network REST API (free account, OAuth2 client credentials, 4,000 credits/day for /flights/*). Its departures data arrives in a nightly batch.
- **Fares**: SerpApi Google Flights, free plan of 250 searches/month. One search per route per day.
- **Compute**: GitHub Actions cron.
- **Storage**: JSON snapshots committed to this repo. No database.
- **Hosting**: static PWA on GitHub Pages (requires a public repo).

## Consequences

- The data updates about twice a day, not in real time.
- Any new data source must have a free tier that fits the budget above. Write a new ADR before adding one.
- The page must credit AeroDataBox.

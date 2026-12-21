"""One-off: apply the hand-read Flightradar24 corrections to the snapshot.

Usage: python3 scripts/backfill/apply_flightradar24.py data/backfill/flightradar24-2026-11.json

Each listed day replaces any earlier backfill (FlightAware) observation for that
flight and day with a `flightradar24` one that carries both the scheduled and
the actual departure, so its delay is exact. Days AviationStack reported stay
untouched. Running it again changes nothing.
"""
import datetime as dt
import json
import sys

SNAPSHOT = "public/data/snapshot.json"
OBSERVED_AT = "2026-11-16T14:00:00Z"
BACKFILL_SOURCES = {"flightaware", "flightradar24"}


def utc(date: str, hhmm: str, tz: dt.timezone) -> str:
    h, m = map(int, hhmm.split(":"))
    d = dt.datetime.fromisoformat(date).replace(hour=h, minute=m, tzinfo=tz)
    return d.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main(path: str) -> None:
    fixes = json.load(open(path))
    snapshot = json.load(open(SNAPSHOT))
    changed = 0
    for route in snapshot["routes"]:
        fix = fixes["routes"].get(route["id"])
        if not fix:
            continue
        tz = dt.timezone(dt.timedelta(hours=fix["utcOffsetHours"]))
        obs = route["observations"]
        live = {(o["flightNumber"], o["scheduledDate"]) for o in obs if o["source"] not in BACKFILL_SOURCES | {"aerodatabox"}}
        for flight, days in fix.get("flights", {}).items():
            for day, (std, atd) in days.items():
                date = f"2026-11-{day}"
                if (flight, date) in live:
                    continue
                obs[:] = [o for o in obs if not (o["flightNumber"] == flight and o["scheduledDate"] == date and o["source"] in BACKFILL_SOURCES)]
                obs.append({
                    "flightNumber": flight,
                    "scheduledDate": date,
                    "source": "flightradar24",
                    "observedAt": OBSERVED_AT,
                    "scheduledDepartureUtc": utc(date, std, tz),
                    "runwayTakeoffUtc": utc(date, atd, tz),
                    "arrived": True,
                })
                changed += 1
        checks = route.setdefault("flightChecks", {})
        for flight, e in fix.get("elsewhere", {}).items():
            last = e["last"]
            checks[flight] = {
                "checkedAt": OBSERVED_AT,
                "elsewhere": {
                    "depIata": e.get("dep", route["origin"]),
                    "arrIata": e.get("arr", route["destination"]),
                    "observedDate": last["date"],
                    "lastTakeoff": {"date": last["date"], "scheduled": last["scheduled"], "runway": last["runway"]},
                },
            }
    with open(SNAPSHOT, "w") as f:
        json.dump(snapshot, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"replaced or added {changed} observations")


if __name__ == "__main__":
    main(sys.argv[1])

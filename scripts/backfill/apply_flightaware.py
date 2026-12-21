"""One-off: fold the hand-read FlightAware history into the snapshot.

Usage: python3 scripts/backfill/apply_flightaware.py data/backfill/flightaware-<route>-2026-11.json

Adds one `flightaware` observation per listed day. A day that an actuals source
already reported (e.g. AviationStack on 14-15 Nov) is left untouched. Times are
origin local, at the file's `utcOffsetHours`. The scheduled departure is the flight's
earliest known schedule time; a day over an hour early or 8 hours late against it
(the schedule changed since) gets no scheduled time, so no delay is computed.
"""
import datetime as dt
import json
import sys

SNAPSHOT = "public/data/snapshot.json"
OBSERVED_AT = "2026-11-16T13:40:00Z"
def utc(date: str, hhmm: str, tz: dt.timezone) -> str:
    h, m = map(int, hhmm.split(":"))
    d = dt.datetime.fromisoformat(date).replace(hour=h, minute=m, tzinfo=tz)
    return d.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main(path: str) -> None:
    backfill = json.load(open(path))
    tz = dt.timezone(dt.timedelta(hours=backfill["utcOffsetHours"]))
    no_schedule = set(backfill.get("noSchedule", []))
    snapshot = json.load(open(SNAPSHOT))
    route = next(r for r in snapshot["routes"] if r["id"] == backfill["route"])
    obs = route["observations"]
    reported = {(o["flightNumber"], o["scheduledDate"]) for o in obs if o["source"] != "aerodatabox"}

    def schedule_utc_time(flight: str):
        known = sorted((o["scheduledDate"], o["scheduledDepartureUtc"]) for o in obs if o["flightNumber"] == flight and o.get("scheduledDepartureUtc"))
        return known[0][1][11:16] if known else None

    added = 0
    for flight, days in backfill["flights"].items():
        sched = None if flight in no_schedule else schedule_utc_time(flight)
        for day, value in days.items():
            date = f"2026-11-{day}"
            if (flight, date) in reported:
                continue
            o = {"flightNumber": flight, "scheduledDate": date, "source": "flightaware", "observedAt": OBSERVED_AT}
            if sched:
                o["scheduledDepartureUtc"] = f"{date}T{sched}:00Z"
            if value == "cancelled":
                o["cancelled"] = True
            else:
                o["runwayTakeoffUtc"] = utc(date, value.rstrip("?"), tz)
                if not value.endswith("?"):
                    o["arrived"] = True
                if sched:
                    delay = (dt.datetime.fromisoformat(o["runwayTakeoffUtc"][:-1]) - dt.datetime.fromisoformat(o["scheduledDepartureUtc"][:-1])).total_seconds() / 60
                    # Over an hour early or 8 hours late: the schedule changed since, so no delay.
                    if delay < -60 or delay > 8 * 60:
                        del o["scheduledDepartureUtc"]
            obs.append(o)
            added += 1

    checks = route.setdefault("flightChecks", {})
    for flight, e in backfill["elsewhere"].items():
        sched = schedule_utc_time(flight)
        last = e["last"]
        fact = {"depIata": e.get("dep", route["origin"]), "arrIata": e.get("arr", route["destination"]), "observedDate": last["date"]}
        if sched:
            local = dt.datetime.fromisoformat(f'{last["date"]}T{sched}:00+00:00').astimezone(tz).strftime("%H:%M")
            fact["lastTakeoff"] = {"date": last["date"], "scheduled": local, "runway": last["runway"]}
        checks[flight] = {"checkedAt": OBSERVED_AT, "elsewhere": fact}

    with open(SNAPSHOT, "w") as f:
        json.dump(snapshot, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"added {added} observations; elsewhere facts: {', '.join(backfill['elsewhere'])}")


if __name__ == "__main__":
    main(sys.argv[1])

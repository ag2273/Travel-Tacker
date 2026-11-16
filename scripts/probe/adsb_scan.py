"""One-off probe: find CAI<->RUH takeoffs in an adsb.lol globe_history day.

Usage: python3 adsb_scan.py <traces-dir>
Prints, per matching flight, the first airborne point within RADIUS_KM of HECA or
OERK (the takeoff estimate) and whether the trace starts low enough to trust it.
"""
import gzip
import json
import math
import os
import re
import sys

AIRPORTS = {"HECA": (30.1219, 31.4056), "OERK": (24.9576, 46.6988)}
RADIUS_KM = 15
# ICAO callsign prefixes of the route's airlines: Saudia, flynas, flyadeal, EgyptAir,
# Riyadh Air, Air Arabia Egypt, Nesma, Nile Air.
CALLSIGN = re.compile(r"^(SVA|KNE|FAD|MSR|RXI|RBG|NMA|NIA)\d+")


def km(a, b):
    (la1, lo1), (la2, lo2) = a, b
    p = math.pi / 180
    h = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def load(path):
    with open(path, "rb") as f:
        raw = f.read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return json.loads(raw)


def scan(root):
    hits = []
    files = 0
    for dirpath, _, names in os.walk(root):
        for n in names:
            if not n.startswith("trace_full_"):
                continue
            files += 1
            try:
                d = load(os.path.join(dirpath, n))
            except Exception:
                continue
            base = d.get("timestamp", 0)
            callsign = None
            for p in d.get("trace", []):
                if len(p) > 8 and isinstance(p[8], dict) and p[8].get("flight"):
                    callsign = p[8]["flight"].strip()
                    if CALLSIGN.match(callsign):
                        break
            if not callsign or not CALLSIGN.match(callsign):
                continue
            pts = d["trace"]
            for code, ap in AIRPORTS.items():
                near = [p for p in pts if p[1] is not None and km((p[1], p[2]), ap) <= RADIUS_KM]
                if not near:
                    continue
                air = [p for p in near if p[3] != "ground" and isinstance(p[3], (int, float))]
                low = [p for p in air if p[3] < 4000]
                first = (low or air or near)[0]
                hits.append({
                    "icao": d.get("icao"),
                    "callsign": callsign,
                    "airport": code,
                    "utc": base + first[0],
                    "alt_ft": first[3],
                    "points_near": len(near),
                    "low_points": len(low),
                })
    return files, hits


if __name__ == "__main__":
    import datetime as dt

    files, hits = scan(sys.argv[1])
    print(f"trace files scanned: {files}; route-airline traces near HECA/OERK: {len(hits)}")
    for h in sorted(hits, key=lambda h: h["utc"]):
        t = dt.datetime.fromtimestamp(h["utc"], dt.timezone.utc).strftime("%Y-%m-%d %H:%M")
        print(f'{h["callsign"]:<9} {h["airport"]} {t}Z alt={h["alt_ft"]} near={h["points_near"]} low={h["low_points"]} icao={h["icao"]}')

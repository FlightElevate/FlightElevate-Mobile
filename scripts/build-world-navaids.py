#!/usr/bin/env python3
"""Build src/modules/maps/aviation/world-navaids.json: VORs and NDBs outside the US and Canada.

  curl -L -o navaids.csv https://davidmegginson.github.io/ourairports-data/navaids.csv
  python3 scripts/build-world-navaids.py navaids.csv ../FlightElevate-FrontEnd/src/modules/map/navaids/indiaVors.js

The US and Canada are in the website's navaids.geojson (FAA, and OurAirports for Canada).
  India          the website's checked list (indiaVors.js: OpenStreetMap positions, ODbL). OurAirports'
                 other Indian navaids are left out: the website check could not confirm their position.
  everywhere else  OurAirports (public domain, kept by volunteers).
Not official data: the app adds "unofficial" to every name (worldNavaids.ts). Frequencies and
OurAirports' magnetic variation are left out on purpose: community ones have been wrong before.
"""
import csv, datetime, json, math, re, sys

DONE = {"US", "PR", "GU", "VI", "AS", "MP", "UM", "CA", "IN"}
KINDS = ["VORTAC", "VOR/DME", "VOR", "TACAN", "NDB/DME", "NDB", "DME"]  # best first, for duplicates
OA = {"VORTAC": 0, "VOR-DME": 1, "VOR": 2, "TACAN": 3, "NDB-DME": 4, "NDB": 5, "DME": 6}
SAME_NM = 5  # same ident this close together is one station (a VOR and its NDB or DME)


def nm(a, b):
    dlon = (a[3] - b[3] + 180) % 360 - 180
    return 60 * math.hypot(a[4] - b[4], dlon * math.cos(math.radians(a[4])))


rows = []
for r in csv.DictReader(open(sys.argv[1], encoding="utf-8")):
    if r["iso_country"] in DONE or r["type"] not in OA or not re.fullmatch(r"[A-Z0-9]{1,4}", r["ident"]):
        continue
    if not r["latitude_deg"] or not r["longitude_deg"]:
        continue
    lat, lon = float(r["latitude_deg"]), float(r["longitude_deg"])
    if abs(lat) > 90 or abs(lon) > 180 or (abs(lat) < 0.01 and abs(lon) < 0.01):
        continue
    rows.append([r["ident"], r["name"].strip(), OA[r["type"]], round(lon, 4), round(lat, 4), r["iso_country"]])

best = {}
for r in sorted(rows, key=lambda r: r[2]):
    kept = best.setdefault(r[0], [])
    if not any(nm(r, k) < SAME_NM for k in kept):
        kept.append(r)

india = re.findall(r"^  (\[.*\]),$", open(sys.argv[2], encoding="utf-8").read(), re.M)
for line in india:
    ident, name, lon, lat, var, _node = json.loads(line)
    best.setdefault(ident, []).append([ident, name, KINDS.index("VOR/DME"), lon, lat, "IN", var])

out = sorted(r for kept in best.values() for r in kept)
head = {
    "built": datetime.date.today().isoformat(),
    "source": "OurAirports (public domain). Indian VORs: positions © OpenStreetMap contributors, Open Database License (https://opendatacommons.org/licenses/odbl/). Not official.",
    "row": "ident, name, kind (index in kinds), lon, lat, country (ISO), calculated variation (India only, east +)",
    "kinds": KINDS,
}
with open("src/modules/maps/aviation/world-navaids.json", "w", encoding="utf-8") as f:
    f.write(json.dumps(head, ensure_ascii=False, indent=1)[:-2] + ',\n "rows": [\n')
    f.write(",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out))
    f.write("\n ]\n}\n")
print(len(out), "navaids,", len(india), "in India,", len(rows) + len(india) - len(out), "duplicates dropped")

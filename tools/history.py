"""Mark offers that are new today and keep the offer history.

Usage: python history.py data/ofertas.json data/historial.json
Adds field 10 to every row of ofertas.json: 1 if the offer is new today, else 0.

Business rules (per store):
  R1. Only "fresh" data counts: stores listed in ofertas.json "stale" are skipped (rows marked 0).
  R2. A day is "partial" when the store's offers with price are < 50% of the median of its fresh days
      in the previous 7 days; partial days are not recorded and mark nothing new.
  R3. An offer (store, product id, with both prices) is NEW on day D when it was not on offer in any
      fresh day of that store in the 7 days before D.
  R4. Nothing is new for a store with no fresh day in the previous 7 days (no basis to compare).
  R5. Re-running the same day gives the same result (idempotent).
History keeps 30 days.
"""
import datetime as dt
import json
import statistics
import sys

WINDOW, KEEP, PARTIAL = 7, 30, 0.5
data_path, hist_path = sys.argv[1], sys.argv[2]
data = json.load(open(data_path, encoding="utf-8"))
try:
    hist = json.load(open(hist_path, encoding="utf-8"))
except FileNotFoundError:
    hist = {"stores": {}}

D = dt.date.fromisoformat(data["date"])
days_ago = lambda s: (D - dt.date.fromisoformat(s)).days
stale = set(data.get("stale") or {})

ids_today = {}
for r in data["rows"]:
    if r[5] is not None:
        ids_today.setdefault(r[0], []).append(r[1])

new_keys, report = set(), {}
for store, ids in ids_today.items():
    if store in stale:
        report[store] = "stale"
        continue
    st = hist["stores"].setdefault(store, {"ids": {}, "days": []})
    prev = [c for d, c, _ in st["days"] if 0 < days_ago(d) <= WINDOW]
    covered = bool(prev)
    if covered and len(ids) < PARTIAL * statistics.median(prev):
        report[store] = f"partial ({len(ids)} vs median {statistics.median(prev):.0f})"
        continue
    st["days"] = [x for x in st["days"] if x[0] != data["date"]] + [[data["date"], len(ids), covered]]
    n_new = 0
    for i in ids:
        first, last = st["ids"].get(i, (None, None))
        if first is None or (last != data["date"] and days_ago(last) > WINDOW):
            first = data["date"]
        st["ids"][i] = [first, data["date"]]
        if covered and first == data["date"]:
            new_keys.add((store, i))
            n_new += 1
    st["ids"] = {k: v for k, v in st["ids"].items() if days_ago(v[1]) <= KEEP}
    st["days"] = [x for x in st["days"] if days_ago(x[0]) <= KEEP]
    report[store] = f"{n_new} new / {len(ids)}" if covered else f"baseline ({len(ids)})"

for r in data["rows"]:
    flag = 1 if (r[0], r[1]) in new_keys and r[5] is not None else 0
    if len(r) > 10:
        r[10] = flag
    else:
        r.extend([None] * (10 - len(r)) + [flag])

total_new = sum(1 for r in data["rows"] if r[10])
assert total_new == len(new_keys)
data["new_count"] = total_new
json.dump(data, open(data_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(hist, open(hist_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
for s in sorted(report):
    print(f"{s:10s} {report[s]}")
print("NEW TOTAL", total_new)

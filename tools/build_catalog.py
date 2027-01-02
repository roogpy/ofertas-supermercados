"""Build the barcode price catalogue: data/cat/00.json … 99.json (by the last two digits of the code) and data/cat/meta.json.

Usage: python build_catalog.py YYYY-MM-DD raw_dir data_dir
Shard: {code: [[store, id, name, price, old|0, unit, link, seen?], ...]}   ("seen" only when older than the store's date)
Rules:
  C1. Only products with a valid barcode are listed; codes never come from similar names.
  C2. A store read to the end replaces all its previous entries.
  C3. A store read in part, or not read, keeps its previous entries with the date they were last seen, up to 14 days.
"""
import datetime as dt
import glob
import json
import os
import sys

DATE, RAW, DATA = sys.argv[1:4]
OUT = f"{DATA}/cat"
KEEP_DAYS = 14
BASES = {
    "stock": "https://nuevo.stock.com.py", "superseis": "https://www.superseis.com.py", "arete": "https://www.arete.com.py",
    "casarica": "https://www.casarica.com.py", "biggie": "https://biggie.com.py", "granvia": "https://www.granviaonline.com.py",
    "copefull": "https://www.copefull.com.py",
}


def load(path, default):
    return json.load(open(path, encoding="utf-8")) if os.path.exists(path) else default


codes = load(f"{DATA}/ean.json", {})
meta = load(f"{OUT}/meta.json", {})
prev = {}  # (store, id) -> (codes, row, seen)
for f in glob.glob(f"{OUT}/[0-9][0-9].json"):
    for code, rows in load(f, {}).items():
        for r in rows:
            k = (r[0], r[1])
            prev.setdefault(k, (set(), r[:7], r[7] if len(r) > 7 else meta[r[0]]["date"]))[0].add(code)

entries, new_meta = {}, {}
for store, base in BASES.items():
    d = load(f"{RAW}/cat_{store}.json", {"ok": False, "rows": []})
    fresh = {}
    for i, name, price, old, unit, link, code in d["rows"]:
        code = code or codes.get(store, {}).get(str(i), "")
        if code:
            fresh[str(i)] = (set(code.split()), [store, str(i), name, price, old, unit, base + link])
    carried = 0
    for (s, i), (cs, row, seen) in prev.items():
        if s == store and i not in fresh and not d["ok"] and (dt.date.fromisoformat(DATE) - dt.date.fromisoformat(seen)).days <= KEEP_DAYS:
            entries[(s, i)] = (cs, row, seen)
            carried += 1
    for i, (cs, row) in fresh.items():
        entries[(store, i)] = (cs, row, DATE)
    if fresh or carried:
        new_meta[store] = {"date": DATE if fresh else meta[store]["date"], "products": len(d["rows"]) or meta.get(store, {}).get("products", 0),
                           "with_code": len(fresh) + carried, "ok": d["ok"]}
    print(f"CATALOG {store:10s} ok={d['ok']} read={len(d['rows'])} with_code={len(fresh)} carried={carried}")

shards = {f"{n:02d}": {} for n in range(100)}
for (store, i), (cs, row, seen) in sorted(entries.items()):
    for c in cs:
        shards[c[-2:]].setdefault(c, []).append(row + ([] if seen == new_meta[store]["date"] else [seen]))
os.makedirs(OUT, exist_ok=True)
for n, s in shards.items():  # one code per line: small daily differences in the repository
    body = ",\n".join(f"{json.dumps(c)}:{json.dumps(s[c], ensure_ascii=False, separators=(',', ':'))}" for c in sorted(s))
    open(f"{OUT}/{n}.json", "w", encoding="utf-8").write("{" + body + "}\n")
json.dump(new_meta, open(f"{OUT}/meta.json", "w", encoding="utf-8"), separators=(",", ":"))
total = sum(len(v) for s in shards.values() for v in s.values())
assert total == sum(len(cs) for cs, _, _ in entries.values())
multi = sum(1 for s in shards.values() for v in s.values() if len({r[0] for r in v}) > 1)
print(f"CATALOG codes={sum(map(len, shards.values()))} entries={total} in_2+_stores={multi}")

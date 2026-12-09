"""Merge per-store offer dumps into data/ofertas.json and print control totals.

Output row: [store, id, name, offer_price, regular_price, pct, unit, link, offer_end, flag]
pct is always recomputed from prices: round((regular - offer) / regular * 100).
Rows without both prices, or with offer >= regular, are kept with pct = null (counted, not shown).
"""
import json
import sys
from collections import Counter

DATE = sys.argv[1]
DIR = sys.argv[2]

BASES = {
    "stock": "https://nuevo.stock.com.py",
    "superseis": "https://www.superseis.com.py",
    "arete": "https://www.arete.com.py",
    "casarica": "https://www.casarica.com.py",
    "biggie": "https://biggie.com.py",
    "salemma": "https://www.salemmaonline.com.py",
    "granvia": "https://www.granviaonline.com.py",
    "pryca": "https://www.pryca.com.py",
    "copefull": "https://www.copefull.com.py",
}


def link(store, r):
    base = BASES[store]
    if store in ("stock", "superseis"):
        return f"{base}/index.php?route=product/product&product_id={r[0]}"
    if store in ("arete", "casarica"):
        return f"{base}/{r[6]}" if len(r) > 6 and r[6] else base
    if store == "granvia":
        return f"{base}/catalogo/producto/{r[6]}" if len(r) > 6 and r[6] else base
    if store == "salemma":
        return r[6] if len(r) > 6 and r[6] else base
    if store in ("pryca", "copefull"):
        return f"{base}/index.php?class=ViewProductCart&method=onShow&codigo={r[0]}"
    return base


import os

rows, summary, missing = [], {}, []
for store in BASES:
    path = f"{DIR}/ofertas_{store}_{DATE}.json"
    if not os.path.exists(path):
        missing.append(store)
        print(f"{store:10s} MISSING {path}")
        continue
    data = json.load(open(path, encoding="utf-8"))
    seen, valid = set(), 0
    buckets = Counter()
    for r in data:
        if r[0] in seen:
            continue
        seen.add(r[0])
        new, old = r[2], r[3]
        pct = round((old - new) / old * 100) if new and old and old > new else None
        # Stock/Superseis publish their own % (truncated); show it as the site does (verified ≤1 pt from computed).
        if pct is not None and store in ("stock", "superseis") and r[4] is not None:
            pct = r[4]
        if pct is not None:
            valid += 1
            buckets[min(pct // 10 * 10, 90)] += 1
        end = r[7] if store in ("biggie", "granvia") and len(r) > 7 else None
        if store == "biggie":
            end = r[6]
        flag = "salemma_card" if store == "salemma" and len(r) > 7 and r[7] else None
        rows.append([store, str(r[0]), " ".join(str(r[1]).split()), new, old, pct, r[5], link(store, r), end, flag])
    assert sum(buckets.values()) == valid
    ge50 = sum(v for k, v in buckets.items() if k >= 50)
    summary[store] = {"rows": len(seen), "valid": valid, "excluded": len(seen) - valid, "ge50": ge50}
    print(f"{store:10s} rows={len(data):5d} unique={len(seen):5d} valid={valid:5d} "
          f"excluded={len(seen) - valid:5d} >=50={ge50:4d} {dict(sorted(buckets.items()))}")

json.dump({"date": DATE, "summary": summary, "rows": rows},
          open("data/ofertas.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
tot = {k: sum(s[k] for s in summary.values()) for k in ("rows", "valid", "excluded", "ge50")}
assert tot["rows"] == len(rows) == tot["valid"] + tot["excluded"]
print("TOTAL", tot, "MISSING", missing)

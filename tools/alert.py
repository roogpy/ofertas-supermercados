"""Build the morning alert text from data/ofertas.json (run after build_data.py).

Usage: python alert.py YYYY-MM-DD [top_n_per_store]
Rules: highlight offers with pct >= 50; list the top N per store by pct (ties: lower price first);
show today's bank refunds per store (copied from the user's reintegros calendar, valid until 31/12/2026).
"""
import calendar
import datetime as dt
import json
import sys

DATE = dt.date.fromisoformat(sys.argv[1])
TOP = int(sys.argv[2]) if len(sys.argv) > 2 else 5
PAGE = "https://claude.ai/artifact/3GUSB3wjsq66tdeMSeczsj"
NAMES = {"stock": "Stock", "superseis": "Superseis", "arete": "Areté", "casarica": "Casa Rica", "biggie": "Biggie",
         "salemma": "Salemma", "granvia": "Gran Vía", "pryca": "Pryca", "copefull": "CopeFull"}
CARDS = {"conti": "Continental", "itau": "Itaú", "fpj": "FPJ", "gnb": "GNB"}
# weekday: Python Monday=0 ... Sunday=6
PROMOS = [
    (["stock", "superseis", "biggie", "granvia", "pryca"], "conti", "20%", 2, None),
    (["salemma"], "conti", "30%", 2, None),
    (["stock", "superseis"], "itau", "15%", 5, None),
    (["arete"], "itau", "15%", 6, None),
    (["salemma"], "itau", "10% caja + 15%", 3, None),
    (["arete"], "gnb", "15%", "daily", None),
    (["stock", "superseis"], "fpj", "20%", 3, "not_last"),
    (["stock", "superseis"], "fpj", "30%", 3, "last"),
]
PROMO_END = dt.date(2026, 12, 31)


def is_last_weekday(d):
    return d.day + 7 > calendar.monthrange(d.year, d.month)[1]


def promos_today(d):
    if d > PROMO_END:
        return {}
    out = {}
    for stores, card, label, wd, cond in PROMOS:
        if wd != "daily" and d.weekday() != wd:
            continue
        if cond == "last" and not is_last_weekday(d):
            continue
        if cond == "not_last" and is_last_weekday(d):
            continue
        for s in stores:
            out.setdefault(s, []).append(f"{CARDS[card]} {label}")
    return out


def gs(n):
    return "Gs. " + f"{n:,}".replace(",", ".")


data = json.load(open("data/ofertas.json", encoding="utf-8"))
rows = [r for r in data["rows"] if r[5] is not None]
dias = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
lines = [f"**Ofertas ≥50% — {dias[DATE.weekday()]} {DATE:%d/%m/%Y}**", ""]
pt = promos_today(DATE)
lines.append("Reintegros hoy: " + ("; ".join(f"{NAMES[s]} ({', '.join(v)})" for s, v in pt.items()) if pt else "ninguno con tus tarjetas") + ".")
lines.append("")
total = 0
for s, name in NAMES.items():
    hi = sorted((r for r in rows if r[0] == s and r[5] >= 50), key=lambda r: (-r[5], r[3]))
    total += len(hi)
    if not hi:
        continue
    lines.append(f"**{name}** — {len(hi)} ofertas ≥50%")
    for r in hi[:TOP]:
        lines.append(f"- {r[5]}% | {r[2]} | {gs(r[3])} (antes {gs(r[4])})")
    lines.append("")
n_rows = f"{len(rows):,}".replace(",", ".")
lines.append(f"Total: {total} ofertas ≥50% en {len({r[0] for r in rows})} supermercados, de {n_rows} ofertas con precio.")
lines.append(f"Consultá todas en la página: {PAGE}")
print("\n".join(lines))

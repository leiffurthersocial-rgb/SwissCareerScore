"""
Fill missing/German-only occupation names from the official SECO AVAM job-title list (which has EN,
FR and IT titles per CH-ISCO-19 code) and the CH-ISCO-19 classification (FR/IT group names).
Only touches names that are missing or where the English name is still German. Prints changes;
--write applies them to data/entities/occ-*.json.   Run: python3 scripts/authoring/occupation_names.py [--write]
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
avam = json.loads((ROOT / "data/ingested/seco-avam.json").read_text())
titles = {}
for t in avam["titles"]:
    titles.setdefault(t["code"].zfill(5), []).append(t)
cls = avam["classification"]
GERMAN = re.compile(r"[äöüß]|kräfte|Fachfrau|Fachmann|Bediener|Hilfsarbeiter|beruf|und verwandte|arbeiter|leiter|techniker|/in\b|innen\b", re.I)


def norm(s):
    return re.sub(r"[^a-z]", "", (s or "").lower())


def pick(code, de):
    """Title matching the German name, else the first titles of the code."""
    ts = titles.get(code, [])
    for t in ts:
        if norm(de) in (norm(t["de_m"]), norm(t["de_f"])) or norm(de).startswith(norm(t["de_m"])):
            return [t]
    return ts[:2]


EN = json.loads((ROOT / "scripts/authoring/occupation_names_en.json").read_text()) if (ROOT / "scripts/authoring/occupation_names_en.json").exists() else {}
changes = 0
for f in sorted((ROOT / "data/entities").glob("occ-*.json")):
    e = json.loads(f.read_text())
    code = e["codes"].get("chIsco19")
    n = e["name"]
    ts = pick(code, n["de"])
    new = dict(n)
    exact = len(ts) == 1 and norm(n["de"]) in (norm(ts[0]["de_m"]), norm(ts[0]["de_f"]))
    german_en = not n.get("en") or n["en"] == n["de"] or bool(GERMAN.search(n["en"]))
    if german_en and n["de"] in EN:
        new["en"] = EN[n["de"]]
    elif german_en and exact and ts[0].get("en"):
        new["en"] = ts[0]["en"].strip()
    for lang in ("fr", "it"):
        if not n.get(lang):
            if exact and ts[0].get(f"{lang}_m"):
                new[lang] = ts[0][f"{lang}_m"] if ts[0][f"{lang}_m"] == ts[0][f"{lang}_f"] else f'{ts[0][f"{lang}_m"]} / {ts[0][f"{lang}_f"]}'
            elif code in cls and cls[code].get(lang):
                new[lang] = cls[code][lang]
    if new != n:
        changes += 1
        if "--write" not in sys.argv and changes <= 40:
            print(f'{e["id"]}: {n["en"]!r} -> {new["en"]!r} | fr {new.get("fr")!r} | it {new.get("it")!r}')
        e["name"] = new
        if "--write" in sys.argv:
            f.write_text(json.dumps(e, ensure_ascii=False, indent=2) + "\n")
print("changed:", changes)

if "--missing" in sys.argv:
    for f in sorted((ROOT / "data/entities").glob("occ-*.json")):
        n = json.loads(f.read_text())["name"]
        if not n.get("en") or n["en"] == n["de"] or GERMAN.search(n["en"]):
            print(n["de"])

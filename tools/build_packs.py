"""Rebuild web/data/brands.json and web/data/ddi.json.
usage: python tools/build_packs.py <egyptian-drugs.json> <ddi_knowledge_base.json>
Sources: github.com/karem505/egyptian-drug-database, github.com/pbiondich/openmrs-ddi-knowledge-base"""
import collections, json, os, re, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "data")
brands, kb = (json.load(open(p, encoding="utf-8")) for p in sys.argv[1:3])
dump = lambda n, o: json.dump(o, open(os.path.join(OUT, n), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

# ---- interactions: drugs[i] = [name, [aliases]], pairs[i] = [j, severity, mechanism, j, severity, mechanism...] with j > i
SEV = {"Major": 0, "Moderate": 1, "Minor": 2, "Unknown": 3}
ids = {d["id"]: i for i, d in enumerate(kb["drugs"])}
mk = {k: i for i, k in enumerate(kb["mechanisms"])}
pairs = [[] for _ in ids]
for a, b, s, m in kb["interactions"]:
    i, j = sorted((ids[a], ids[b]))
    pairs[i] += [j, SEV[s], mk[m]]
# Canonical name = the RxNorm (US) name, because openFDA is searched with it. Kept distinct where
# DDInter files different substances under one RxNorm ingredient (e.g. atropine / hyoscyamine).
base = lambda n: re.sub(r"\s*\(.*?\)", "", n).strip().lower()
share = collections.defaultdict(set)
for d in kb["drugs"]:
    share[(d.get("rxnorm_name") or d["name"]).lower()].add(base(d["name"]))
drugs, known = [], {}
for d in kb["drugs"]:
    rx = (d.get("rxnorm_name") or d["name"]).lower()
    own = d["name"].lower()
    c = rx if len(share[rx]) == 1 else base(d["name"])
    if own != base(own):
        drugs.append([own, []])          # "(topical)" etc.: reachable only by its own name
        continue
    names = {own, c} | ({rx} if len(share[rx]) == 1 else set()) | {n.lower() for n in d["international_names"]}
    drugs.append([c, sorted(names - {c})])
    for n in names:
        known.setdefault(n, c)
dump("ddi.json", {"drugs": drugs, "mech": [m["text"] for m in kb["mechanisms"].values()], "pairs": pairs})

# ---- brands: [brand, arabic alias, [ingredients], manufacturer, class, [packs]]
SALT = re.compile(r"\b(hydrochloride|hcl|sodium|potassium|calcium|maleate|fumarate|hemifumarate|besylate|besilate|mesylate|tartrate|sulfate|sulphate|phosphate|acetate|succinate|citrate|trihydrate|monohydrate|dihydrate|anhydrous|hydrobromide|bromide|nitrate|diethylamine|epolamine|magnesium|bisulfate|dipropionate|valerate|furoate|propionate|axetil|proxetil|medoxomil|micronized)\b")
COSMETIC = re.compile(r"SKIN|HAIR|COSMETIC|SHAMPOO|SOAP|LUBRICANT|TOOTH|MOUTH|SUN|WHITEN|MOISTUR|BABY|DEVICE|DIAPER|PERFUM", re.I)
FORM = re.compile(r"\s+(\d|\(|F\.C|TABS?\b|CAPS?\b|SYRUP|SUSP|AMPS?\b|VIAL|CREAM|OINT|GEL\b|DROPS|SPRAY|SACHET|SUPP|INJ|E\.C|S\.R|PD\.|I\.V|I\.M|ORAL|LOTION|SOL\b|EFF)")


def ing(p):
    p = re.sub(r"\s+", " ", re.sub(r"\(.*?\)", "", p)).strip(" .)(").lower()
    s = re.sub(r"\s+", " ", SALT.sub("", p)).strip()
    return known.get(p) or known.get(s) or p, (p in known or s in known)


groups, dropped = collections.OrderedDict(), 0
for r in brands:
    parts = [ing(p) for p in r["scientific_name"].split("+") if p.strip()]
    if not parts or (COSMETIC.search(r["drug_class"] or "") and not any(k for _, k in parts)) or (len(parts) > 6 and not any(k for _, k in parts)):
        dropped += 1
        continue
    name = r["commercial_name_en"].strip()
    m = FORM.search(name)
    brand = (name[:m.start()] if m else name).strip(" .-") or name
    comp = tuple(sorted({n for n, _ in parts if n}))
    g = groups.setdefault((brand, comp), [brand, r["commercial_name_ar"], list(comp), r["manufacturer"], r["drug_class"], []])
    g[5].append(name[len(brand):].strip())
dump("brands.json", list(groups.values()))
print(f"ddi: {len(drugs)} drugs, {len(kb['interactions'])} pairs | brands: {len(groups)} from {len(brands) - dropped} packs, dropped {dropped}")

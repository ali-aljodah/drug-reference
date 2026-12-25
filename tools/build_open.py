"""Build livertox.json, lactmed.json and who.json from the official downloads.
usage: python3 tools/build_open.py LIVERTOX_DIR LACTMED_DIR EEML.xlsx   (needs openpyxl)
LiverTox, LactMed: https://ftp.ncbi.nlm.nih.gov/pub/litarch/file_list.csv    WHO eEML: https://list.essentialmeds.org/print?format=xlsx
"""
import glob, json, os, re, sys
import xml.etree.ElementTree as ET
import openpyxl
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "data")
ddi = json.load(open(os.path.join(OUT, "ddi.json"), encoding="utf-8"))
IX = {}
for n, al in ddi["drugs"]:
    for x in (n, *al): IX.setdefault(x, n)
FIX = {"acetylsalicylic acid": "aspirin", "clavulanic acid": "clavulanate", "glyceryl trinitrate": "nitroglycerin", "salbutamol": "albuterol", "paracetamol": "acetaminophen", "epinephrine (adrenaline)": "epinephrine"}
def canon(s):
    s = re.sub(r"\s+", " ", s).strip().lower(); s = re.sub(r"^paracetamol \(.*\)$|^paracetamol.*acetaminophen.*$", "acetaminophen", s); m = re.match(r"(.+?) \(.*\)$", s); s = m[1] if m and m[1] in IX and m[1] != "insulin" else s; s = FIX.get(s, s); return FIX.get(IX.get(s, s), IX.get(s, s))
def combo(t):
    """'Trimethoprim-Sulfamethoxazole', 'Amoxicillin and Clavulanic Acid' -> 'sulfamethoxazole + trimethoprim' style key"""
    parts = [canon(x) for x in re.split(r"\s*(?:/|,| and |-| \+ )\s*", t.strip().lower()) if x]
    return " + ".join(sorted(parts)) if len(parts) > 1 and all(x in IX or x in FIX.values() for x in parts) and t.strip().lower() not in IX else canon(t)
def text(el):
    ps = [re.sub(r"\s+", " ", "".join(p.itertext())).strip() for p in el.iter() if p.tag in ("p", "li") and not (p.tag == "li")]
    return re.sub(r"\s*\[(?:\d+(?:[-,\u2013 ]+)?)+\]", "", "\n\n".join(p for p in ps if p))
def secs(root):
    return {(s.findtext("title") or "").strip().lower(): s for s in root.iter("sec")}
def when(root):
    d = root.find(".//book-part-meta/pub-history/date"); g = lambda k: (d.findtext(k) or "") if d is not None else ""
    return f"{g('year')}-{g('month').zfill(2)}-{g('day').zfill(2)}" if g("year") else ""
def dump(n, d):
    json.dump(d, open(os.path.join(OUT, n), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":")); print(n, len(d), os.path.getsize(os.path.join(OUT, n)) // 1024, "KB")
free = lambda raw: not re.search(r"<(license|copyright-statement)\b", raw)

lt = {}
for f in sorted(glob.glob(os.path.join(sys.argv[1], "*.nxml"))):
    raw = open(f, encoding="utf-8").read()
    if not free(raw): continue
    r = ET.fromstring(raw); s = secs(r); title = r.findtext(".//book-part-meta/title-group/title") or ""
    if "hepatotoxicity" not in s: continue
    h = text(s["hepatotoxicity"]); m = re.search(r"likelihood score:?\s*([A-E]\*?)\s*(\[H?D?\])?", h, re.I)
    o = next((v for k, v in s.items() if k.startswith("outcome")), None)
    lt[combo(title)] = {"t": title, "f": os.path.basename(f)[:-5], "d": when(r), "g": m[1].upper().replace("D*", "D") if m else "", "hd": bool(m and m[2]), "h": h, "o": text(o) if o is not None else ""}
ws = openpyxl.load_workbook(glob.glob(os.path.join(sys.argv[1], "masterlist*.xlsx"))[0], read_only=True).worksheets[0]
diff = []
for r in ws.iter_rows(min_row=4, values_only=True):
    g = re.match(r"([A-E]\*?)\s*(\[HD\])?$", str(r[3] or "").strip())
    if not r[1] or not g: continue
    k = combo(str(r[1])); e = lt.get(k)
    if e is None: lt[k] = {"t": str(r[1]).strip(), "g": g[1], "hd": bool(g[2])}      # graded in the master list, no chapter of its own
    elif not e["g"]: e["g"], e["hd"] = g[1], bool(g[2])
    elif e["g"] != g[1]: diff.append((k, e["g"], g[1])); e["m"] = g[1]                 # the two official files disagree: show both
print("grade differs between chapter and master list:", len(diff), diff[:8])
dump("livertox.json", lt)

lm = {}
for f in sorted(glob.glob(os.path.join(sys.argv[2], "LM*.nxml"))):
    raw = open(f, encoding="utf-8").read()
    if not free(raw): print("skipped, licensed:", os.path.basename(f)); continue
    r = ET.fromstring(raw); s = secs(r); title = r.findtext(".//book-part-meta/title-group/title") or ""
    g = lambda k: text(s[k]) if k in s else ""
    if not g("summary of use during lactation"): continue
    alt = s.get("alternate drugs to consider"); none = lambda x: "" if x.startswith("Relevant published information was not found") else x
    lm[combo(title)] = {"t": title, "f": os.path.basename(f)[:-5], "d": when(r), "s": g("summary of use during lactation"), "e": none(g("effects in breastfed infants")), "m": none(g("effects on lactation and breastmilk")), "a": text(alt) if alt is not None else ""}
dump("lactmed.json", lm)

wh = {}
for r in list(openpyxl.load_workbook(sys.argv[3], read_only=True).active.iter_rows(values_only=True))[1:]:
    if r[6] != "Added": continue
    k = " + ".join(sorted(canon(x) for x in r[0].split(" + "))); e = wh.setdefault(k, {"n": r[0], "atc": [], "sec": {}})
    for a in (r[4] or "").split(", "):
        if a and a not in e["atc"]: e["atc"].append(a)
    s = e["sec"].setdefault(r[1].strip(), {"f": [], "i": []})
    for x in re.sub(r" +", " ", r[2] or "").split("\n"):
        if x and x not in s["f"]: s["f"].append(x)
    i = (r[3] or "").strip()
    if i and i not in s["i"]: s["i"].append(i)
dump("who.json", wh)

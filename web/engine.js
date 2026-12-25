// Data engine: runs entirely in the page (browser or Android WebView), so no backend is needed.
const FDA = 'https://api.fda.gov/drug/label.json', RX = 'https://rxnav.nlm.nih.gov/REST';
export const SPL = 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=';
const TTL = 30 * 864e5;
export class SourceDown extends Error {}

// ---- cache: IndexedDB in the page, memory elsewhere (tests)
const mem = new Map();
let dbp;
const idb = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('drugref', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('c');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (mode, fn) => { const s = (await idb()).transaction('c', mode).objectStore('c'); return new Promise((ok, no) => { const r = fn(s); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const hasIdb = typeof indexedDB !== 'undefined';
const cget = async k => { try { return hasIdb ? await tx('readonly', s => s.get(k)) : mem.get(k); } catch { return mem.get(k); } };
const cset = async (k, v) => { mem.set(k, v); try { if (hasIdb) await tx('readwrite', s => s.put(v, k)); } catch { /* private mode: memory only */ } };

// null = the source answered "no match". A stale copy is used when the source is unreachable.
export async function get(url, slim = x => x) {
  const hit = await cget(url);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  let v;
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (r.status === 404) v = null; else if (!r.ok) throw new Error('HTTP ' + r.status); else v = slim(await r.json());
  } catch (e) { if (hit) return hit.v; throw new SourceDown(new URL(url).host + ': ' + e.message); }
  await cset(url, { v, t: Date.now() });
  return v;
}
const files = {};
export const load = n => files[n] ??= fetch(`data/${n}.json`).then(r => { if (!r.ok) throw new Error(n + '.json ' + r.status); return r.json(); });
export const setData = (n, v) => { files[n] = Promise.resolve(v); };

export const norm = s => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');

// ---- local packs: trade names (brands.json) and DDInter 2.0 (ddi.json)
const once = f => { let p; return () => p ??= f().catch(e => { p = undefined; throw e; }); };
export const brandIndex = once(async () => { const m = new Map(); for (const b of await load('brands')) { const k = b[0].toLowerCase(); m.has(k) ? m.get(k).push(b) : m.set(k, [b]); } return m; });
export const ddi = once(async () => { const d = await load('ddi'), ix = new Map(); d.drugs.forEach(([n, al], i) => { for (const x of [n, ...al]) if (!ix.has(x)) ix.set(x, i); }); return { ...d, ix }; });
export const canon = async n => { const d = await ddi(), i = d.ix.get(n); return i == null ? null : d.drugs[i][0]; };
export const alternatives = async comp => { const k = comp.join('|'); return (await load('brands')).filter(b => b[2].join('|') === k); };
const SEV = ['major', 'moderate', 'minor', 'mention'];
export async function ddiPair(x, y) {
  const d = await ddi(); let i = d.ix.get(x), j = d.ix.get(y); if (i == null || j == null || i === j) return null;
  if (i > j) [i, j] = [j, i];
  const p = d.pairs[i]; for (let k = 0; k < p.length; k += 3) if (p[k] === j) return { a: x, b: y, severity: SEV[p[k + 1]], text: d.mech[p[k + 2]] };
  return null;
}
// Local first (works offline), then RxNorm. Trade names differ between countries, so the result is always shown to the user.
export async function ingredients(name) {
  const c = await canon(name); if (c) return [{ name: c, via: 'generic' }];
  const b = (await brandIndex()).get(name); if (b) return b[0][2].map(n => ({ name: n, via: 'brand' }));
  const r = await get(`${RX}/rxcui.json?name=${encodeURIComponent(name)}&search=2`);
  const id = r?.idGroup?.rxnormId?.[0];
  if (!id) return [];
  const rel = await get(`${RX}/rxcui/${id}/related.json?tty=IN`);
  return (rel?.relatedGroup?.conceptGroup || []).flatMap(g => g.conceptProperties || []).map(p => ({ name: p.name.toLowerCase(), rxcui: p.rxcui }));
}

let namesP;
export const names = () => namesP ??= (async () => {
  const m = new Map();
  for (const [n, al] of (await ddi()).drugs) for (const x of [n, ...al]) m.set(x, { n: x });
  for (const [k, l] of await brandIndex()) if (!m.has(k)) m.set(k, { n: l[0][0], ar: l[0][1], g: l[0][2] });
  try { for (const n of (await get(`${RX}/displaynames.json`))?.displayTermsList?.term || []) if (!m.has(n.toLowerCase())) m.set(n.toLowerCase(), { n }); }
  catch { namesP = undefined; }
  return m;
})();
export async function suggest(q) {
  q = norm(q); if (q.length < 2) return [];
  const out = []; for (const [k, n] of await names()) if (k.includes(q) || n.ar?.includes(q)) out.push(n);
  const st = x => !(x.n.toLowerCase().startsWith(q) || x.ar?.startsWith(q));
  return out.sort((a, b) => st(a) - st(b) || a.n.length - b.n.length || a.n.localeCompare(b.n)).slice(0, 12);
}

export const SECTIONS = ['boxed_warning', 'indications_and_usage', 'dosage_and_administration', 'dosage_forms_and_strengths', 'contraindications', 'warnings_and_cautions', 'warnings', 'precautions', 'drug_interactions', 'adverse_reactions', 'use_in_specific_populations', 'pregnancy', 'lactation', 'nursing_mothers', 'pregnancy_or_breast_feeding', 'pediatric_use', 'geriatric_use', 'overdosage', 'mechanism_of_action', 'clinical_pharmacology', 'description', 'how_supplied'];

export const ROUTES = ['oral', 'injection', 'inhalation', 'topical', 'eye_ear', 'other'];
export const routeOf = r => { const x = (r.openfda?.route || []).join(' '); return /INTRAVEN|INTRAMUSC|SUBCUT|EPIDUR|INTRATHEC|PARENTER/.test(x) ? 'injection' : /ORAL/.test(x) ? 'oral' : /INHAL/.test(x) ? 'inhalation' : /TOPIC|CUTAN|DERMAL|VAGIN/.test(x) ? 'topical' : /OPHTH|OTIC|AURIC/.test(x) ? 'eye_ear' : 'other'; };
// One label per route. Prefer: same number of ingredients, prescription label, most complete, newest.
export function pickLabels(results, want) {
  const n = r => (r.openfda?.substance_name || []).length;
  const exact = results.filter(r => n(r) === want), pool = exact.length ? exact : results, best = {};
  const key = r => [(r.openfda?.product_type || []).includes('HUMAN PRESCRIPTION DRUG'), SECTIONS.filter(s => r[s]).length, +(r.effective_time || 0)].map(Number);
  const beats = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
  for (const r of pool) { const k = routeOf(r); if (!best[k] || beats(r, best[k])) best[k] = r; }
  return Object.fromEntries(ROUTES.filter(k => best[k]).map(k => [k, best[k]]));
}
export async function label(name, route) {
  name = norm(name);
  let ings = []; try { ings = await ingredients(name); } catch (e) { if (!(e instanceof SourceDown)) throw e; }
  const gens = ings.length ? ings.map(i => i.name) : [name];
  const slim = res => ({ brands: [...new Set((res.results || []).flatMap(r => r.openfda?.brand_name || []).map(x => x.toLowerCase()))].sort().slice(0, 12), byRoute: Object.fromEntries(Object.entries(pickLabels(res.results || [], gens.length)).map(([k, b]) => [k, Object.fromEntries(['set_id', 'effective_time', 'openfda', ...SECTIONS].filter(x => b[x]).map(x => [x, b[x]]))])) });
  const all = f => gens.map(g => `${f}:"${g}"`).join(' AND ');
  for (const t of [all('openfda.generic_name'), all('openfda.substance_name'), `openfda.brand_name:"${name}"`]) {
    let res = await get(`${FDA}?search=${encodeURIComponent(t)}&limit=100`, slim);
    if (route === 'injection' && res && !res.byRoute.injection) {      // rare route: not among the first 100 labels
      const inj = await get(`${FDA}?search=${encodeURIComponent(t + ' AND openfda.route:"INTRAVENOUS"')}&limit=50`, slim);
      if (inj?.byRoute.injection) res = { ...res, byRoute: { ...res.byRoute, injection: inj.byRoute.injection } };
    }
    const routes = ROUTES.filter(k => res?.byRoute[k]);
    if (!routes.length) continue;
    const rt = routes.includes(route) ? route : routes[0], b = res.byRoute[rt], o = b.openfda || {}, setid = b.set_id || '';
    return {
      query: name, generic: gens, rxcui: ings.map(i => i.rxcui).filter(Boolean), epc: o.pharm_class_epc || [], brands: res.brands, routeKey: rt, routes,
      manufacturer: o.manufacturer_name?.[0] || '', setid, url: SPL + setid, effective: b.effective_time || '',
      sections: Object.fromEntries(SECTIONS.filter(s => b[s]).map(s => [s, b[s].join('\n\n')])),
    };
  }
  return null;
}

// ---- scanning label text
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const sentences = t => t.split(/(?<=[.;])\s+(?=[A-Z[(•])|\n+/).map(s => s.trim()).filter(Boolean);
export function mentions(text, terms, limit = 3) {
  const rx = new RegExp(`(?<![a-z])(${terms.map(esc).join('|')})(?![a-z])`, 'i'), out = [];
  for (const s of sentences(text || '')) if (rx.test(s)) { out.push(s.length < 700 ? s : s.slice(0, 700) + ' …'); if (out.length === limit) break; }
  return out;
}
// FDA pharmacologic class -> how labels name that class
const CLASS_TERMS = {
 "nonsteroidal anti-inflammatory": [
  "NSAIDs",
  "NSAID",
  "nonsteroidal anti-inflammatory drugs",
  "nonsteroidal anti-inflammatory agents"
 ],
 "penicillin-class": [
  "penicillins",
  "penicillin"
 ],
 "cephalosporin": [
  "cephalosporins"
 ],
 "macrolide": [
  "macrolides",
  "macrolide antibiotics"
 ],
 "quinolone": [
  "fluoroquinolones",
  "quinolones",
  "quinolone antibiotics"
 ],
 "tetracycline-class": [
  "tetracyclines"
 ],
 "aminoglycoside": [
  "aminoglycosides"
 ],
 "azole antifungal": [
  "azole antifungals",
  "azoles"
 ],
 "angiotensin converting enzyme": [
  "ACE inhibitors",
  "angiotensin converting enzyme inhibitors"
 ],
 "angiotensin 2 receptor": [
  "angiotensin receptor blockers",
  "angiotensin II receptor blockers",
  "ARBs"
 ],
 "beta-adrenergic blocker": [
  "beta-blockers",
  "beta blockers",
  "beta-adrenergic blocking agents"
 ],
 "calcium channel blocker": [
  "calcium channel blockers"
 ],
 "loop diuretic": [
  "diuretics",
  "loop diuretics"
 ],
 "thiazide": [
  "diuretics",
  "thiazide diuretics",
  "thiazides"
 ],
 "aldosterone antagonist": [
  "potassium-sparing diuretics",
  "potassium sparing diuretics"
 ],
 "hmg-coa reductase": [
  "statins",
  "HMG-CoA reductase inhibitors"
 ],
 "serotonin reuptake inhibitor": [
  "SSRIs",
  "selective serotonin reuptake inhibitors",
  "serotonergic drugs"
 ],
 "norepinephrine reuptake": [
  "SNRIs",
  "serotonergic drugs"
 ],
 "tricyclic antidepressant": [
  "tricyclic antidepressants",
  "TCAs"
 ],
 "monoamine oxidase inhibitor": [
  "MAOIs",
  "monoamine oxidase inhibitors",
  "MAO inhibitors"
 ],
 "benzodiazepine": [
  "benzodiazepines",
  "CNS depressants"
 ],
 "opioid agonist": [
  "opioids",
  "opioid analgesics",
  "CNS depressants"
 ],
 "proton pump": [
  "proton pump inhibitors",
  "PPIs"
 ],
 "histamine-2": [
  "H2 blockers",
  "H2-receptor antagonists",
  "H2 antagonists"
 ],
 "corticosteroid": [
  "corticosteroids"
 ],
 "sulfonylurea": [
  "sulfonylureas"
 ],
 "platelet aggregation": [
  "antiplatelet agents",
  "antiplatelet drugs",
  "platelet inhibitors"
 ],
 "vitamin k antagonist": [
  "oral anticoagulants",
  "anticoagulants",
  "coumarin anticoagulants"
 ],
 "factor xa inhibitor": [
  "anticoagulants"
 ],
 "thrombin inhibitor": [
  "anticoagulants"
 ],
 "barbiturate": [
  "barbiturates",
  "CNS depressants"
 ],
 "nitrate vasodilator": [
  "nitrates",
  "organic nitrates"
 ]
};
export const classTerms = lab => [...new Set(lab.epc.flatMap(e => Object.entries(CLASS_TERMS).filter(([k]) => e.toLowerCase().includes(k)).flatMap(([, v]) => v)))];

// Tier = WHERE the label mentions the other agent. The rule is shown to the user.
export const TIERS = [['contraindicated', ['contraindications']], ['major', ['boxed_warning']], ['moderate', ['warnings_and_cautions', 'warnings', 'precautions', 'drug_interactions']], ['mention', ['dosage_and_administration', 'clinical_pharmacology', 'use_in_specific_populations']]];
export const ORDER = ['contraindicated', 'major', 'moderate', 'minor', 'mention', 'none'];
export const scan = (lab, terms, via) => TIERS.flatMap(([tier, secs]) => secs.map(s => ({ tier, section: s, via, drug: lab.query, url: lab.url, effective: lab.effective, quotes: mentions(lab.sections[s], terms) }))).filter(h => h.quotes.length);

export async function interactions({ drugs = [], herbs = [], allergies = [] }) {
  const items = [], missing = [], down = [];
  await Promise.all(drugs.map(async (n, i) => {
    let generic = [], lab = null;
    try { generic = (await ingredients(n)).map(x => x.name); } catch (e) { if (!(e instanceof SourceDown)) throw e; }
    try { lab = await label(n); } catch (e) { if (!(e instanceof SourceDown)) throw e; down.push({ drug: n, error: e.message }); }
    if (!generic.length && lab) generic = lab.generic;
    if (generic.length) items[i] = { query: n, generic, lab }; else if (!down.some(d => d.drug === n)) missing.push(n);
  }));
  const L = items.filter(Boolean), [cur, H, G] = await Promise.all([load('interactions'), load('herbs'), load('allergy_groups')]);
  const curated = (x, y) => cur.filter(c => (x.includes(c.a) && y.includes(c.b)) || (x.includes(c.b) && y.includes(c.a)));
  const pair = (a, b, kind, hits, c, dd = [], dup = []) => ({ a, b, kind, ddi: dd, dup, hits: hits.sort((p, q) => ORDER.indexOf(p.tier) - ORDER.indexOf(q.tier)), curated: c, severity: ORDER[Math.min(5, ...(dup.length ? [1] : []), ...hits.map(h => ORDER.indexOf(h.tier)), ...[...c, ...dd].map(x => ORDER.indexOf(x.severity)))] });
  const pairs = [];
  for (const [i, a] of L.entries()) for (const b of L.slice(i + 1)) {
    const hits = [], dd = [];
    for (const [x, y] of [[a, b], [b, a]]) if (x.lab) {
      const direct = scan(x.lab, [...new Set([...y.generic, y.query])], 'name'), seen = new Set(direct.map(h => h.section)), ct = y.lab ? classTerms(y.lab) : [];
      hits.push(...direct, ...(ct.length ? scan(x.lab, ct, 'class').filter(h => !seen.has(h.section)) : []));
    }
    for (const x of a.generic) for (const y of b.generic) { const r = await ddiPair(x, y); if (r) dd.push(r); }
    pairs.push(pair(a.query, b.query, 'drug', hits, curated(a.generic, b.generic), dd, a.generic.filter(x => b.generic.includes(x))));
  }
  for (const h of H.filter(h => herbs.includes(h.id))) for (const a of L) {
    const hits = a.lab ? scan(a.lab, h.terms, 'name') : [], dd = [];
    if (a.lab && h.cls) hits.push(...scan(a.lab, h.cls, 'class').filter(x => !hits.some(y => y.section === x.section)));
    for (const x of a.generic) {                       // several salts of one supplement: keep the most severe
      const r = (await Promise.all((h.ddi || []).map(y => ddiPair(x, y)))).filter(Boolean).sort((p, q) => ORDER.indexOf(p.severity) - ORDER.indexOf(q.severity))[0];
      if (r) dd.push(r);
    }
    pairs.push(pair(a.query, h.name, 'herb', hits, curated(a.generic, [h.name]), dd));
  }
  const allergy = G.filter(g => allergies.includes(g.id)).flatMap(g => L.map(a => {
    const text = ((a.lab?.epc || []).join(' ') + ' | ' + a.generic.join(' ')).toLowerCase(), has = l => (l || []).some(t => text.includes(t.toLowerCase()));
    const hits = a.lab ? scan(a.lab, g.terms, 'name').filter(h => h.tier !== 'mention') : [], same = has(g.match), cross = has(g.cross);
    return { drug: a.query, group: g.id, same, cross, hits, checked: !!a.lab, level: same ? 'contraindicated' : hits[0]?.tier || (cross ? 'moderate' : a.lab ? 'none' : 'unk') };
  }));
  allergy.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  return { pairs: pairs.sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity)), allergy, missing, down, resolved: L };
}

export const TOPICS = {
  renal: ['creatinine clearance', 'CrCl', 'CLcr', 'renal impairment', 'renal insufficiency', 'renal function', 'eGFR', 'hemodialysis'],
  g6pd: ['G6PD', 'G-6-PD', 'glucose-6-phosphate dehydrogenase', 'glucose-6-phosphate'],
  preg: ['pregnancy', 'pregnant', 'lactation', 'breastfeeding', 'breast-feeding', 'nursing', 'nursing mothers', 'human milk', 'fetal harm', 'fetal toxicity', 'fetus', 'teratogenic'],
  sulfa: ['sulfonamide', 'sulfonamides', 'sulfa'], pediatric: ['mg/kg', 'mg per kg', 'mcg/kg', 'pediatric patients'],
  iv: ['incompatible', 'incompatibility', 'compatible', 'admixture', 'admixed', 'same intravenous line', 'same syringe', 'Y-site', 'sodium chloride injection', 'dextrose injection', "lactated ringer's", "ringer's"],
};
export const excerpts = (lab, topic) => SECTIONS.map(s => ({ section: s, quotes: mentions(lab.sections[s], TOPICS[topic], 6) })).filter(x => x.quotes.length);

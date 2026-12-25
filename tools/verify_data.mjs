// Re-downloads every cited label from openFDA and checks that each quote is still in it, word for word.
// run: node tools/verify_data.mjs
import fs from 'node:fs';
const dir = new URL('../web/data/', import.meta.url), sq = s => s.replace(/\s+/g, ' ').trim(), by = new Map();
const walk = (o, f) => { if (o && typeof o === 'object') { if (o.setid && o.quote) (by.get(o.setid) || by.set(o.setid, []).get(o.setid)).push({ ...o, f }); else Object.values(o).forEach(v => walk(v, f)); } };
for (const f of ['drugs', 'interactions', 'peds', 'renal', 'hypersens', 'tox', 'iv', 'moa']) walk(JSON.parse(fs.readFileSync(new URL(f + '.json', dir))), f);
let ok = 0, bad = 0; const ids = [...by.keys()];
await Promise.all(Array.from({ length: 6 }, async () => { for (let id; (id = ids.pop());) {
  const r = await fetch(`https://api.fda.gov/drug/label.json?search=set_id:"${id}"&limit=1`), l = (await r.json()).results?.[0];
  for (const e of by.get(id)) if (l?.[e.section] && sq(l[e.section].join(' ')).includes(e.quote)) ok++; else { bad++; console.log('MISMATCH', e.f, e.url, e.section, '|', e.quote.slice(0, 80)); }
} }));
console.log(`${ok} quotes match, ${bad} do not, ${by.size} labels`); process.exit(bad ? 1 : 0);

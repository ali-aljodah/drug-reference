import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import * as e from '../web/engine.js';
// Synthetic labels: they test the logic only and contain no clinical facts.
const lab = (g, epc, s) => ({ set_id: g, effective_time: '20260101', openfda: { generic_name: [g], substance_name: [g], pharm_class_epc: epc, product_type: ['HUMAN PRESCRIPTION DRUG'] }, ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [v]])) });
const DB = { drugaa: lab('drugaa', ['Penicillin-class Antibacterial [EPC]'], { contraindications: 'Do not use with drugbb.' }), drugbb: lab('drugbb', [], { drug_interactions: 'Penicillins may alter levels. Avoid garlic.' }), drugcc: lab('drugcc', [], { warnings: 'None.' }) };
globalThis.fetch = async u => {
  u = decodeURIComponent(String(u)); if (u.includes('down')) throw new Error('offline');
  if (u.includes('rxnav')) return new Response('{}');
  const k = Object.keys(DB).find(k => u.includes(`"${k}"`)); return k ? new Response(JSON.stringify({ results: [DB[k]] })) : new Response('', { status: 404 });
};
for (const f of ['interactions', 'herbs', 'allergy_groups', 'drugs', 'brands', 'ddi']) e.setData(f, JSON.parse(fs.readFileSync(new URL(`../web/data/${f}.json`, import.meta.url))));
test('tier comes from label section; class and herb mentions are found', async () => {
  const r = await e.interactions({ drugs: ['drugaa', 'drugbb', 'drugcc'], herbs: ['garlic'], allergies: ['penicillin'] });
  const p = (a, b) => r.pairs.find(x => x.a === a && x.b === b);
  assert.equal(p('drugaa', 'drugbb').severity, 'contraindicated'); assert.ok(p('drugaa', 'drugbb').hits.some(h => h.via === 'class'));
  assert.equal(p('drugaa', 'drugcc').severity, 'none'); assert.equal(p('drugbb', 'garlic').severity, 'moderate');
  assert.equal(r.allergy.find(a => a.drug === 'drugaa').level, 'contraindicated');
});
test('unknown drug and dead source are reported, not hidden', async () => {
  const r = await e.interactions({ drugs: ['nosuch', 'downdrug'] });
  assert.deepEqual(r.missing, ['nosuch']); assert.equal(r.down[0].drug, 'downdrug');
});
test('word boundaries', () => assert.equal(e.mentions('Ironwood trial.', ['iron']).length, 0));
test('offline: trade names, DDInter and duplicate ingredients still work', async () => {
  const f = globalThis.fetch; globalThis.fetch = async () => { throw new Error('offline'); };
  const r = await e.interactions({ drugs: ['marevan', 'aspirin', 'panadol advance', 'paracetamol'] }); globalThis.fetch = f;
  const p = (a, b) => r.pairs.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  assert.equal(p('marevan', 'aspirin').severity, 'major'); assert.deepEqual(p('panadol advance', 'paracetamol').dup, ['acetaminophen']); assert.equal(r.down.length, 4);
  assert.ok((await e.suggest('augm'))[0].g.includes('clavulanate')); assert.ok((await e.suggest('بروفين')).length);
});
test('herbs are graded from DDInter even when the label does not name them', async () => {
  const f = globalThis.fetch; globalThis.fetch = async () => { throw new Error('offline'); };
  const r = await e.interactions({ drugs: ['warfarin', 'sertraline'], herbs: ['sjw'] }); globalThis.fetch = f;
  assert.equal(r.pairs.find(x => x.a === 'warfarin' && x.kind === 'herb').severity, 'moderate');
  assert.equal(r.pairs.find(x => x.a === 'sertraline' && x.kind === 'herb').severity, 'major');
});
test('open data: known grades and keys', () => {
  const d = n => JSON.parse(fs.readFileSync(new URL(`../web/data/${n}.json`, import.meta.url))), L = d('livertox'), W = d('who'), M = d('lactmed');
  assert.equal(L.isoniazid.g, 'A'); assert.ok(L.acetaminophen.hd); assert.ok(Object.values(L).every(x => ['A', 'B', 'C', 'D', 'E*', 'E', ''].includes(x.g)));
  for (const k of ['acetaminophen', 'amoxicillin + clavulanate', 'sulfamethoxazole + trimethoprim', 'metformin']) assert.ok(L[k] && W[k] && M[k], k);
});

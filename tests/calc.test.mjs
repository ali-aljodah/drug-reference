import test from 'node:test'; import assert from 'node:assert/strict';
import * as c from '../web/calc.js';
const near = (a, b, t = 0.05) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
test('peds per-day dose is divided and converted to mL', () => {
  const r = c.pedsDose({ weight: 10, rule: { basis: 'day', min: 40, max: 40, doses: 2 }, conc: { mg: 200, ml: 5 } });
  near(r.lo.dose, 200); near(r.lo.ml, 5);
});
test('peds caps apply to dose and to day', () => {
  near(c.pedsDose({ weight: 60, rule: { basis: 'dose', min: 15, max: 15, doses: 4, maxDose: 500 } }).hi.dose, 500);
  near(c.pedsDose({ weight: 60, rule: { basis: 'dose', min: 15, max: 15, doses: 6, maxDay: 3000 } }).hi.dose, 500);
  assert.throws(() => c.pedsDose({ weight: 0, rule: {} }));
});
test('Cockcroft-Gault', () => { near(c.crcl({ age: 40, sex: 'm', weight: 72, scr: 1 }).value, 100); near(c.crcl({ age: 40, sex: 'f', weight: 72, scr: 1 }).value, 85); });
test('CG picks adjusted weight in obesity', () => assert.equal(c.crcl({ age: 50, sex: 'm', weight: 120, height: 175, scr: 1 }).basis, 'adjusted'));
test('CKD-EPI 2021 at the kappa point', () => { near(c.ckdepi2021({ age: 50, sex: 'm', scr: 0.9 }), 142 * 0.9938 ** 50); near(c.ckdepi2021({ age: 50, sex: 'f', scr: 0.7 }), 142 * 1.012 * 0.9938 ** 50); });
test('bedside Schwartz', () => near(c.schwartz({ height: 100, scr: 0.413 }), 100));
const P = { weight: 70, volume: 2000, hours: 24, protein: 1.5, lipid: 1, gir: 3, na: 100, k: 70, ca: 10, mg: 10, phos: 30, phosSalt: 'k', aaStock: 10, dexStock: 70, additives: 100 };
test('TPN macros, volumes and rate', () => {
  const r = c.tpn(P); near(r.aa, 105); near(r.dex, 302.4); near(r.total, 420 + 1028.16 + 700); near(r.rate, 83.33);
  near(r.vol.aa + r.vol.dex + r.vol.fat + r.vol.additives + r.vol.water, 2000); near(r.product, 75); assert.equal(r.peripheral, false);
});
test('TPN osmolarity sums its parts', () => near(c.tpn(P).osm, (1512 + 1050 + 105 + 200 + 140 + 14 + 10) / 2, 0.5));
test('Ca-P screen never says safe', () => {
  assert.equal(c.caPhos({ caL: 5, pL: 15, aaPct: 5, salt: 'gluconate' }).level, 'noflag');
  assert.equal(c.caPhos({ caL: 20, pL: 15, aaPct: 5, salt: 'gluconate' }).level, 'high');
  assert.equal(c.caPhos({ caL: 5, pL: 5, aaPct: 5, salt: 'chloride' }).level, 'high');
});

// Pure calculation engines. No drug facts live here: only arithmetic and published equations.
export const round = (x, d = 1) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d;

// ---- Paediatric dose. rule: {basis:'day'|'dose', min, max, doses, maxDose, maxDay}  (mg/kg, mg)
export function pedsDose({ weight, rule, conc }) {
  if (!(weight > 0)) throw new Error('weight');
  const n = rule.doses, steps = [], capped = [];
  const one = (perKg) => {
    let dose;
    if (rule.basis === 'day') {
      let day = perKg * weight;
      steps.push({ k: 'day', a: perKg, w: weight, r: round(day, 2) });
      if (rule.maxDay && day > rule.maxDay) { day = rule.maxDay; capped.push('day'); steps.push({ k: 'capDay', r: rule.maxDay }); }
      dose = day / n; steps.push({ k: 'split', a: round(day, 2), n, r: round(dose, 2) });
    } else {
      dose = perKg * weight; steps.push({ k: 'dose', a: perKg, w: weight, r: round(dose, 2) });
    }
    if (rule.maxDose && dose > rule.maxDose) { dose = rule.maxDose; capped.push('dose'); steps.push({ k: 'capDose', r: rule.maxDose }); }
    if (rule.basis === 'dose' && rule.maxDay && dose * n > rule.maxDay) { dose = rule.maxDay / n; capped.push('day'); steps.push({ k: 'capDay', r: rule.maxDay }); }
    let ml = null;
    if (conc && conc.mg > 0 && conc.ml > 0) { ml = dose / conc.mg * conc.ml; steps.push({ k: 'ml', a: round(dose, 2), mg: conc.mg, v: conc.ml, r: round(ml, 2) }); }
    return { dose, ml };
  };
  const lo = one(rule.min), hi = rule.max && rule.max !== rule.min ? one(rule.max) : lo;
  return { lo, hi, steps, capped: [...new Set(capped)], doses: n };
}

// ---- Renal
export const ibw = (sex, cm) => (sex === 'f' ? 45.5 : 50) + 2.3 * (cm / 2.54 - 60);
export function crcl({ age, sex, weight, height, scr }) {
  let used = weight, basis = 'actual', i = null;
  if (height >= 152.4) {
    i = ibw(sex, height);
    if (weight > 1.2 * i) { used = i + 0.4 * (weight - i); basis = 'adjusted'; }
    else if (weight > i) { used = i; basis = 'ideal'; }
  }
  return { value: (140 - age) * used / (72 * scr) * (sex === 'f' ? 0.85 : 1), used, basis, ibw: i };
}
export function ckdepi2021({ age, sex, scr }) {
  const k = sex === 'f' ? 0.7 : 0.9, a = sex === 'f' ? -0.241 : -0.302;
  return 142 * Math.min(scr / k, 1) ** a * Math.max(scr / k, 1) ** -1.2 * 0.9938 ** age * (sex === 'f' ? 1.012 : 1);
}
export const schwartz = ({ height, scr }) => 0.413 * height / scr;

// ---- TPN. Amounts are per day. Electrolytes in mEq except phosphate in mmol.
export function tpn(p) {
  const kg = p.weight, L = p.volume / 1000;
  const aa = p.protein * kg, fat = p.lipid * kg;
  const dex = p.gir * kg * 1440 / 1000;
  const kcal = { aa: aa * 4, dex: dex * 3.4, fat: fat * 10 };           // 20% emulsion = 2 kcal/mL = 10 kcal/g
  const total = kcal.aa + kcal.dex + kcal.fat, nitrogen = aa / 6.25;
  const naPhos = p.phosSalt === 'na';
  const phosCation = p.phos * (naPhos ? 4 / 3 : 4.4 / 3);               // mEq Na or K carried by the phosphate salt
  const naLeft = p.na - (naPhos ? phosCation : 0), kLeft = p.k - (naPhos ? 0 : phosCation);
  const mOsm = { dex: dex * 5, aa: aa * 10, fat: fat * 1.5, na: p.na * 2, k: p.k * 2, ca: p.ca * 1.4, mg: p.mg * 1 };
  const osm = Object.values(mOsm).reduce((a, b) => a + b, 0) / L;
  const vol = { aa: aa / (p.aaStock / 100), dex: dex / (p.dexStock / 100), fat: fat / 0.2, additives: p.additives };
  vol.water = p.volume - vol.aa - vol.dex - vol.fat - vol.additives;
  const caL = p.ca / L, pL = p.phos / L;
  return {
    aa, dex, fat, kcal, total, kcalKg: total / kg, nitrogen, npcn: nitrogen ? (kcal.dex + kcal.fat) / nitrogen : null,
    rate: p.volume / p.hours, cyclicGir: p.gir * 24 / p.hours, osm, vol, naLeft, kLeft, phosCation,
    dexPct: dex / p.volume * 100, aaPct: aa / p.volume * 100, fatPct: fat / p.volume * 100,
    caL, pL, product: caL * pL, peripheral: osm <= 900,
  };
}
// Screening only: never returns "safe".
export function caPhos({ caL, pL, aaPct, salt }) {
  const f = [];
  if (salt === 'chloride') f.push('chloride');
  if (caL * pL >= 200) f.push('product');
  if (aaPct < 2.5) f.push('lowAA');
  return { flags: f, level: f.includes('chloride') || f.includes('product') ? 'high' : f.length ? 'caution' : 'noflag' };
}

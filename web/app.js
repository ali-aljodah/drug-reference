import { T } from './i18n.js'; import * as E from './engine.js'; import * as C from './calc.js';
const root = document.documentElement, $ = (s, el = document) => el.querySelector(s);
let lang = root.lang === 'en' ? 'en' : 'ar';
const t = k => T[k]?.[lang === 'ar' ? 0 : 1] ?? k, L = o => o == null ? '' : typeof o === 'string' ? o : o[lang] ?? o.en ?? '';
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const en = s => `<bdi class="en">${h(s)}</bdi>`, date = d => /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d;
const save = (k, v) => { try { localStorage[k] = v; } catch { /* private mode */ } };
const TC = { contraindicated: 't0', major: 't1', moderate: 't2', mention: 't3', minor: 't3', high: 't0', medium: 't1', low: 't2', no: 't0', cond: 't2', ok: 't3' };
const tag = k => `<span class="tag ${TC[k] || ''}">${t(k)}</span>`;
const quotes = q => q.map(x => `<blockquote class="q">${h(x)}</blockquote>`).join('');
const link = (u, l) => /^https:\/\//.test(u || '') ? `<a href="${h(u)}" target="_blank" rel="noopener">${l}</a>` : l;
const ev = list => (list || []).map(e => `<details><summary>${t('src')}: ${en(e.src)}${e.section ? ' · ' + t(e.section) : ''}</summary>${e.quote ? quotes([e.quote]) : ''}<p class="src">${link(e.url, en(e.url || ''))}</p></details>`).join('');
const failMsg = e => { if (!(e instanceof E.SourceDown)) console.error(e); return `<div class="err">${t('down')}<br><span class="en src">${h(e.message)}</span></div>`; };
const labSrc = l => `<p class="src">${t('src')}: ${link(l.url, 'DailyMed / openFDA')} · ${t('rev')} ${en(date(l.effective))}</p>`;
const num = (id, k, v = '', x = '') => `<label class="f">${t(k)}<input id="${id}" type="number" inputmode="decimal" step="any" min="0" value="${v}" ${x}></label>`;
const sel = (id, k, opts, v) => `<label class="f">${t(k)}<select id="${id}">${opts.map(([a, b]) => `<option value="${h(a)}" ${String(a) === String(v) ? 'selected' : ''}>${h(b)}</option>`).join('')}</select></label>`;
const val = id => { const v = $('#' + id)?.value; return v === '' || v == null ? NaN : +v; };
const live = (el, fn) => { el.oninput = fn; el.onchange = fn; fn(); };

// ---- drug picker with instant suggestions
function picker(box, onPick, big, ph = 'ph') {
  box.className = 'pick' + (big ? ' big' : '');
  box.innerHTML = `<input dir="ltr" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-label="${t('drug')}" placeholder="${t(ph)}"><ul class="sug" role="listbox" hidden></ul>`;
  const inp = $('input', box), ul = $('ul', box); let items = [], i = -1, seq = 0;
  const draw = () => { ul.hidden = !items.length; inp.setAttribute('aria-expanded', !!items.length); ul.innerHTML = items.map((n, j) => `<li role="option" data-j="${j}" aria-selected="${j === i}">${h(n.n)}${n.g ? `<small class="src"> ${h(n.g.join(' + '))}</small>` : ''}</li>`).join(''); };
  const go = n => { n = n.trim(); if (!n) return; items = []; i = -1; seq++; draw(); inp.value = big ? n : ''; onPick(n.toLowerCase()); };
  inp.oninput = async () => { const s = ++seq, r = await E.suggest(inp.value).catch(() => []); if (s === seq) { items = r; i = -1; draw(); } };
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(items[i]?.n ?? inp.value); } else if (e.key === 'Escape') { items = []; draw(); }
  };
  ul.onmousedown = e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); go(items[+li.dataset.j].n); } };
  inp.onblur = () => { items = []; draw(); };
  return { go, focus: () => inp.focus() };
}
// run an async render, ignoring results that a newer one replaced
async function into(el, fn) {
  const k = el._k = Symbol(); el.innerHTML = `<p class="lead">${t('loading')}</p>`;
  let html; try { html = await fn(); } catch (e) { html = failMsg(e); }
  if (el._k === k) el.innerHTML = html;
}
function lookupBox(el, topic) {
  el.innerHTML = `<h2>${t('lookup')}</h2><div></div><div class="out"></div>`;
  picker(el.children[1], n => into($('.out', el), async () => {
    const l = await E.label(n, topic === 'iv' ? 'injection' : undefined); if (!l) return `<p>${t('nf')}</p>`;
    const x = E.excerpts(l, topic);
    return `<h3>${en(n)} · ${t('r_' + l.routeKey)}</h3>${labSrc(l)}${x.length ? x.map(s => `<h3>${t(s.section)}</h3>${quotes(s.quotes)}`).join('') : `<p>${t('noex')}</p>`}`;
  }));
}
const key = g => [...g].map(x => x.replace(/^clavulan.*/, 'clavulanate')).sort().join(' + ');
const has = (file, k) => E.load(file).then(R => R.filter(x => (x.drug || x.name || x.agent) === k));
// typed or trade name -> the ingredient key the local files use
const keyOf = async n => { if (n.includes(' + ')) return key(n.split(' + ')); const i = await E.ingredients(n).catch(() => []); return i.length ? key(i.map(x => x.name)) : n; };

// ---- local open data: exact combination first, otherwise each ingredient
const openData = async (file, k) => { const D = await E.load(file); return D[k] ? [[k, D[k]]] : k.split(' + ').filter(x => D[x]).map(x => [x, D[x]]); };
const GC = { A: 't0', B: 't1', C: 't2', D: 't3', 'E*': 't3', E: '' }, NB = 'https://www.ncbi.nlm.nih.gov/books/';
const grade = g => GC[g] == null ? `<span class="tag">${t('lgx')}</span>` : `<span class="tag ${GC[g]}">${en(g)} · ${t('lg' + g[0] + (g[1] ? 's' : ''))}</span>`;
const orig = (b, x, name) => `<p class="src">${t('src')}: ${link(x.f ? `${NB}n/${b}/${x.f}/` : NB + 'NBK547852/', name)}${x.d ? ` · ${t('upd')} ${en(x.d)}` : ''} · ${t('origen')}</p>`;
const liverCards = async (k, open) => (await openData('livertox', k)).map(([n, x]) => `<div class="card"><div class="hd"><h2>${t('liver')}: ${en(n)}</h2>${grade(x.g)}</div>${x.hd ? `<p>${t('lhd')}</p>` : ''}${x.m ? `<div class="warn">${t('ldiff')} ${en(x.m)}</div>` : ''}${x.h ? `<details ${open ? 'open' : ''}><summary>${t('lhep')}</summary><div class="q">${h(x.h)}</div></details>${x.o ? `<details><summary>${t('lout')}</summary><div class="q">${h(x.o)}</div></details>` : ''}` : `<p class="src">${t('lonly')}</p>`}${orig('livertox', x, 'LiverTox, NIDDK')}</div>`).join('');
const lactCards = async (k, open) => (await openData('lactmed', k)).map(([n, x]) => `<div class="card"><h2>${t('lactation')}: ${en(n)}</h2><details ${open ? 'open' : ''}><summary>${t('summary')}</summary><div class="q">${h(x.s)}</div></details>${[['e', 'lme'], ['m', 'lmm']].map(([f, l]) => x[f] ? `<details><summary>${t(l)}</summary><div class="q">${h(x[f])}</div></details>` : '').join('')}${x.a ? `<p><b>${t('lma')}:</b> ${en(x.a)}</p>` : ''}${orig('lactmed', x, 'LactMed®, NICHD / NLM')}</div>`).join('');
const aware = s => /^(Access|Watch|Reserve) group/.exec(s)?.[1];
const whoCards = async k => (await openData('who', k)).map(([n, x]) => { const a = [...new Set(Object.keys(x.sec).map(aware).filter(Boolean))]; return `<div class="card"><div class="hd"><h2>${t('who')}: ${en(n)}</h2><span class="tag t3">${t('essential')}</span></div>${a.map(g => `<p><span class="tag ${{ Access: 't3', Watch: 't2', Reserve: 't0' }[g]}">${en(g)}</span> ${t('aw' + g)}</p>`).join('')}${Object.entries(x.sec).map(([s, v]) => `<details><summary>${en(s)}</summary>${v.i.length ? `<p><b>${t('indications_and_usage')}:</b></p><ul>${v.i.map(i => `<li>${en(i)}</li>`).join('')}</ul>` : ''}${v.f.length ? `<p><b>${t('dosage_forms_and_strengths')}:</b></p><ul>${v.f.map(i => `<li>${en(i)}</li>`).join('')}</ul>` : ''}</details>`).join('')}<p class="src">${x.atc.length ? `${en('ATC: ' + x.atc.join(', '))} · ` : ''}${t('src')}: ${link('https://list.essentialmeds.org/', 'WHO eEML')} (CC BY 3.0 IGO)</p></div>`; }).join('');
const V = {
  async search(el, arg) {
    el.innerHTML = `<div id="p"></div><div id="o" style="margin-top:16px"></div>`;
    let cur = ''; const show = (n, route) => into($('#o'), async () => {
      const B = (await E.brandIndex()).get(n) || [];
      let l = null, bad = ''; try { l = await E.label(n, route); } catch (e) { bad = failMsg(e); }
      const comp = B[0]?.[2] || (l?.generic ?? (await E.ingredients(n).catch(() => [])).map(x => x.name)), alt = comp.length ? await E.alternatives([...comp].sort()) : [];
      const market = `${B.map(b => `<div class="card"><h2>${en(b[0])}</h2><p>${t('comp')}: ${en(b[2].join(' + '))}</p><p>${t('maker')}: ${en(b[3])}</p><p>${t('packs')}: ${en(b[5].join(' | '))}</p></div>`).join('')}${alt.length ? `<div class="card"><details><summary>${t('alts')} (${alt.length})</summary><p class="src">${t('altnote')}</p><div class="scroll"><table>${alt.slice(0, 200).map(b => `<tr><td>${en(b[0])}</td><td>${en(b[3])}</td><td>${en(b[5].slice(0, 4).join(' | '))}</td></tr>`).join('')}</table></div></details></div>` : ''}`;
      const k = comp.length ? key(comp) : n, tools = (await Promise.all([['peds', 'peds'], ['renal', 'renal'], ['allergy', 'hypersens'], ['tox', 'tox'], ['moa', 'moa']].map(async ([v, f]) => (await has(f, k)).length ? v : ''))).filter(Boolean);
      if ((await E.load('iv')).some(x => k.split(' + ').some(g => x.a === g || x.b === g))) tools.push('iv');
      const more = `<div class="card"><h3>${t('more')}</h3><div class="chips">${['inter', 'preg', ...tools].map(v => `<a class="chip" href="#/${v}/${encodeURIComponent(k)}">${t(v)}</a>`).join('')}</div></div>`;
      const open = (await liverCards(k)) + (await lactCards(k)) + (await whoCards(k));
      if (!l) return market + more + open + (bad || `<div class="card">${t('nf')}</div>`);
      const c = (await has('drugs', k))[0];
      return `<div class="card"><h2>${en(n)} ${l.generic.join() !== n ? '· ' + en(l.generic.join(' + ')) : ''}</h2>
        ${l.epc.length ? `<p>${t('cls')}: ${en(l.epc.join(', ').replace(/ \[EPC\]/g, ''))}</p>` : ''}${l.brands.length ? `<p>${t('brands')}: ${en(l.brands.join(', '))}</p>` : ''}${labSrc(l)}${l.routes.length > 1 ? `<div class="chips">${l.routes.map(x => `<button class="chip ${x === l.routeKey ? 'on' : ''}" data-r="${x}">${t('r_' + x)}</button>`).join('')}</div>` : `<p class="src">${t('r_' + l.routeKey)}</p>`}</div>
        ${more}${market}${c ? `<div class="card"><h2>${t('summary')}</h2>${c.points.map(x => `<h3>${t(x.k)}</h3><p>${h(L(x.t))}</p>${ev(x.ev)}`).join('')}</div>` : `<div class="warn">${t('nocur')}</div>`}
        ${open}<div class="card"><h2>${t('label')}</h2><p class="src">${t('labelen')}</p>${E.SECTIONS.filter(s => l.sections[s]).map(s => `<details ${s === 'boxed_warning' ? 'open' : ''}><summary>${t(s)}</summary><div class="q">${h(l.sections[s])}</div></details>`).join('')}</div>`;
    });
    const p = picker($('#p'), n => { cur = n; history.replaceState(null, '', '#/search/' + encodeURIComponent(n)); show(n); }, true);
    $('#o').onclick = e => { const b = e.target.closest('[data-r]'); if (b) show(cur, b.dataset.r); };
    if (arg) p.go(arg); else p.focus();
  },
  async inter(el, arg) {
    const [H, G] = await Promise.all([E.load('herbs'), E.load('allergy_groups')]), S = V.inter.s ??= { drugs: [], herbs: [], allergies: [] };
    for (const n of arg?.split(' + ') || []) if (!S.drugs.includes(n)) S.drugs.push(n);
    const box = (list, key) => list.map(x => `<label class="chip"><input type="checkbox" data-k="${key}" value="${x.id}" ${S[key].includes(x.id) ? 'checked' : ''}>${lang === 'ar' ? h(x.ar) : en(x.en || x.name)}</label>`).join('');
    el.innerHTML = `<div class="card"><h2>${t('drugs')}</h2><div id="p"></div><div class="chips" id="d"></div><h2>${t('herbs')}</h2><div class="chips">${box(H, 'herbs')}</div><h2>${t('allergies')}</h2><div class="chips">${box(G, 'allergies')}</div><button class="btn pri" id="go">${t('check')}</button></div><div id="o" aria-live="polite"></div>`;
    const draw = () => { $('#d').innerHTML = S.drugs.map(d => `<button class="chip on" data-d="${h(d)}" aria-label="${t('remove')} ${h(d)}">${en(d)} ×</button>`).join(''); };
    picker($('#p'), n => { if (!S.drugs.includes(n)) S.drugs.push(n); draw(); $('#o').innerHTML = ''; }, false, 'add'); draw();
    $('#d').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { S.drugs = S.drugs.filter(x => x !== b.dataset.d); draw(); $('#o').innerHTML = ''; } };
    el.onchange = e => { const k = e.target.dataset?.k; if (k) { S[k] = S[k].filter(x => x !== e.target.value).concat(e.target.checked ? e.target.value : []); $('#o').innerHTML = ''; } };
    const hit = x => `<h3>${en(x.drug)} · ${t(x.section)} ${x.via === 'class' ? `<span class="tag">${t('viaclass')}</span>` : ''}</h3>${quotes(x.quotes)}<p class="src">${link(x.url, 'DailyMed / openFDA')} ${en(date(x.effective))}</p>`;
    $('#go').onclick = () => {
      if (!S.drugs.length || (S.drugs.length < 2 && !S.herbs.length && !S.allergies.length)) { $('#o').innerHTML = `<div class="warn">${t('need2')}</div>`; return; }
      into($('#o'), async () => {
        const r = await E.interactions(S), g = Object.fromEntries(G.map(x => [x.id, x]));
        return `${r.down.length ? `<div class="err">${t('down')} ${r.down.map(x => en(x.drug)).join('، ')}</div>` : ''}${r.missing.length ? `<div class="err">${t('nf')} ${r.missing.map(en).join('، ')}</div>` : ''}<div class="warn">${t('tiernote')}</div><p class="src">${r.resolved.map(x => en(x.query + ' = ' + x.generic.join(' + '))).join('<br>')}<br>${t('checkcomp')}</p>
        ${r.allergy.map(a => `<div class="card"><div class="hd"><h3>${en(a.drug)} + ${t('allergies')}: ${h(L(g[a.group]))}</h3>${tag(a.level)}</div>${a.same ? `<p>${t('same')}</p>` : a.cross ? `<p>${t('cross')}</p>` : ''}${a.level === 'none' ? `<p class="src">${t('nonenote')}</p>` : ''}${a.hits.length ? `<details><summary>${t('label')}</summary>${a.hits.map(hit).join('')}</details>` : ''}</div>`).join('')}
        ${r.pairs.map(p => `<div class="card"><div class="hd"><h3>${en(p.a)} + ${en(p.b)}</h3>${tag(p.severity)}</div>${p.dup.length ? `<p><b>${t('dup')}:</b> ${en(p.dup.join(', '))}</p>` : ''}${p.ddi.map(d => `<h3>${en(d.a + ' + ' + d.b)} ${tag(d.severity)}</h3>${d.text ? quotes([d.text]) : ''}<p class="src">${t('src')}: ${link('https://ddinter2.scbdd.com/', 'DDInter 2.0')}</p>`).join('')}${p.curated.map(c => `<p><b>${t('effect')}:</b> ${h(L(c.effect))}</p><p><b>${t('action')}:</b> ${h(L(c.action))}</p>${ev(c.ev)}`).join('')}${p.severity === 'none' ? `<p class="src">${t('nonenote')}</p>` : ''}${p.hits.length ? `<details ${p.curated.length || p.ddi.length ? '' : 'open'}><summary>${t('label')} (${p.hits.length})</summary>${p.hits.map(hit).join('')}</details>` : ''}</div>`).join('')}`;
      });
    };
  },
  async peds(el, arg) {
    const R = await E.load('peds');
    el.innerHTML = `<div class="card">${sel('r', 'pick', [...R.map((x, i) => [i, `${x.drug} (${x.route}) - ${L(x.indication)}`]), ['m', t('manual')]], Math.max(0, R.findIndex(x => x.drug === arg)))}<div class="row" style="margin-top:12px">${num('w', 'wt')}${num('y', 'agey')}${num('mo', 'agem')}</div><div id="x"></div></div><div id="o" aria-live="polite"></div><div class="card" id="lk"></div>`;
    lookupBox($('#lk'), 'pediatric');
    const line = { day: s => `${s.a} mg/kg × ${s.w} kg = ${s.r} mg/day`, dose: s => `${s.a} mg/kg × ${s.w} kg = ${s.r} mg`, split: s => `${s.a} mg ÷ ${s.n} = ${s.r} mg`, ml: s => `${s.a} mg ÷ ${s.mg} mg × ${s.v} mL = ${s.r} mL`, capDay: s => `max/day → ${s.r} mg`, capDose: s => `max/dose → ${s.r} mg` };
    const calc = () => {
      const man = $('#r').value === 'm', x = man ? null : R[+$('#r').value], w = val('w'), y = val('y'), m = (y || 0) * 12 + (val('mo') || 0), aged = !isNaN(y) || !isNaN(val('mo'));
      const rule = man ? { basis: $('#ba').value, min: val('mi'), max: val('ma') || val('mi'), doses: val('ti') || 1, maxDose: val('xd') || 0, maxDay: val('xy') || 0 } : x;
      const conc = man || $('#co').value === 'c' ? { mg: val('cm'), ml: val('cv') } : x.conc[+$('#co').value];
      if (!(w > 0) || !(rule.min > 0)) { $('#o').innerHTML = `<div class="card">${t('enterw')}</div>`; return; }
      const r = C.pedsDose({ weight: w, rule, conc }), rg = (a, b, u) => a == null ? '' : en((C.round(a) === C.round(b) ? C.round(a) : `${C.round(a)} - ${C.round(b)}`) + ' ' + u);
      const heavy = x?.maxKg && w >= x.maxKg, bad = heavy ? 'heavy' : 'agebad', off = x && aged && ((x.minMonths != null && m < x.minMonths) || (x.maxMonths != null && m > x.maxMonths)), out = off || heavy, est = m < 12 ? m / 2 + 4 : m / 12 * 2.5 + 8;
      $('#o').innerHTML = `${out ? `<div class="err">${t(bad)}${heavy ? ' ' + en(`(≥ ${x.maxKg} kg)`) : ''}</div>` : ''}${x && !out && !x.maxDose && !x.maxDay ? `<div class="warn">${t('nomax')}</div>` : ''}${x && !aged ? `<div class="warn">${t('noage')}</div>` : ''}${aged && m <= 144 && (w > est * 2 || w < est * 0.5) ? `<div class="warn">${t('wsan')}</div>` : ''}<div class="card"><h2>${t('each')}</h2>${out ? '' : `<div class="num"><bdi class="en">${rg(r.lo.dose, r.hi.dose, 'mg')}${r.lo.ml == null ? '' : ` = ${rg(r.lo.ml, r.hi.ml, 'mL')}`}</bdi></div><p>${t('times')}: ${r.doses}</p>${r.capped.length ? `<p>${tag('moderate').replace(t('moderate'), t('capped'))}</p>` : ''}<h3>${t('steps')}</h3><ol class="steps">${r.steps.map(s => `<li>${en(line[s.k](s))}</li>`).join('')}</ol>`}${x ? `${x.note ? `<p>${h(L(x.note))}</p>` : ''}${ev(x.ev)}` : ''}</div>`;
    };
    const form = () => {
      const man = $('#r').value === 'm', x = R[+$('#r').value], own = num('cm', 'cmg') + num('cv', 'cml');
      $('#x').innerHTML = man ? `<div class="row">${sel('ba', 'basis', [['day', t('perday')], ['dose', t('perdose')]], 'day')}${num('mi', 'min')}${num('ma', 'max')}${num('ti', 'times', 2)}</div><div class="row">${num('xd', 'mxd')}${num('xy', 'mxday')}${own}</div>` : `<div class="row">${sel('co', 'conc', [...(x.conc || []).map((c, i) => [i, `\u2066${c.mg} mg / ${c.ml} mL\u2069`]), ['c', t('owncon')]], 0)}<div id="own" class="row" ${x.conc?.length ? 'hidden' : ''}>${own}</div></div>`;
    };
    form(); el.oninput = e => { if (e.target.id === 'r') form(); if (e.target.id === 'co') $('#own').hidden = e.target.value !== 'c'; if (!e.target.closest('#lk')) calc(); }; calc();
  },
  async renal(el, arg) {
    const R = await E.load('renal');
    el.innerHTML = `<div class="card"><div class="row">${sel('g', 'group', [['a', t('adult')], ['c', t('child')]], 'a')}${sel('s', 'sex', [['m', t('m')], ['f', t('f')]], 'm')}${num('a', 'agey')}${num('w', 'wt')}${num('ht', 'ht')}${num('c', 'scr')}</div><div id="k" aria-live="polite"></div><p class="src">${t('unstable')}</p></div><div class="card">${R.length ? sel('r', 'drug', R.map((x, i) => [i, x.drug + (x.route ? ` (${x.route})` : '')]), Math.max(0, R.findIndex(x => x.drug === arg))) : t('empty')}<div id="o"></div></div><div class="card" id="lk"></div>`;
    lookupBox($('#lk'), 'renal');
    const calc = () => {
      const a = val('a'), w = val('w'), ht = val('ht'), c = val('c'), sex = $('#s').value, st = (l, v, u, x = '') => `<div class="stat"><small>${l}</small><b class="num">${en(C.round(v, 0))}</b> ${en(u)}${x}</div>`; let cg = null, gf = null, s = '';
      if ($('#g').value === 'c') { if (ht > 0 && c > 0) s = st('eGFR (bedside Schwartz)', C.schwartz({ height: ht, scr: c }), 'mL/min/1.73m²'); }
      else if (a >= 18 && c > 0) {
        gf = C.ckdepi2021({ age: a, sex, scr: c }); s = st('eGFR (CKD-EPI 2021)', gf, 'mL/min/1.73m²');
        if (w > 0) { const r = C.crcl({ age: a, sex, weight: w, height: ht || 0, scr: c }); cg = r.value; s = st('CrCl (Cockcroft-Gault)', cg, 'mL/min', `<small>${t('usedw')}: ${t(r.basis)} ${en(C.round(r.used) + ' kg')}</small>`) + s; }
      }
      $('#k').innerHTML = `<div class="grid">${s}</div>`;
      const x = R[+$('#r')?.value]; const v = x?.metric === 'CrCl' ? cg : gf; if (x) $('#o').innerHTML = `<p class="src">${t('adultband')}</p><div class="scroll"><table><tr><th>${t('band')} ${en(x.metric + (x.metric === 'CrCl' ? ' mL/min' : ' mL/min/1.73m²'))}</th><th>${t('dose')}</th></tr>${x.bands.map(b => `<tr><td>${en(b.label)}</td><td>${v != null && v >= (b.min ?? -1) && v < (b.max ?? 1e9) ? `<span class="tag t3">${t('yourband')}</span> ` : ''}${h(L(b.dose))}</td></tr>`).join('')}</table></div>${x.note ? `<p>${h(L(x.note))}</p>` : ''}${ev(x.ev)}`;
    };
    el.oninput = e => { if (!e.target.closest('#lk')) calc(); }; calc();
  },
  async allergy(el, arg) {
    const R = await E.load('hypersens');
    el.innerHTML = ['sulfa', 'g6pd'].map(k => `<div class="card"><h2>${k === 'sulfa' ? (lang === 'ar' ? 'حساسية السلفا' : 'Sulfonamide allergy') : (lang === 'ar' ? 'نقص G6PD' : 'G6PD deficiency')}</h2><input data-f="${k}" dir="ltr" placeholder="${t('filter')}" aria-label="${t('filter')}">${R.some(x => x.kind === k) ? R.filter(x => x.kind === k).sort((a, b) => ['high', 'medium', 'low'].indexOf(a.risk) - ['high', 'medium', 'low'].indexOf(b.risk)).map(x => `<div data-n="${h(x.drug)}" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="hd"><h3>${en(x.drug)}</h3>${tag(x.risk)}</div><p>${h(L(x.note))}</p>${ev(x.ev)}</div>`).join('') : `<p>${t('empty')}</p>`}<div class="lk" data-t="${k}" style="margin-top:14px"></div></div>`).join('');
    el.querySelectorAll('.lk').forEach(b => lookupBox(b, b.dataset.t));
    el.oninput = e => { if (e.target.dataset.f) e.target.closest('.card').querySelectorAll('[data-n]').forEach(d => { d.hidden = !d.dataset.n.includes(e.target.value.toLowerCase()); }); };
    if (arg) el.querySelectorAll('[data-f]').forEach(i => { i.value = arg; i.dispatchEvent(new Event('input', { bubbles: true })); });
  },
  async tox(el, arg) {
    const R = await E.load('tox');
    el.innerHTML = `<div class="err">${t('emerg')}</div><p><input id="q" placeholder="${t('filter')}" aria-label="${t('filter')}" value="${h(arg || '')}"></p>${R.map(x => `<div class="card" data-n="${h(x.agent)}"><h2>${en(x.agent)}${x.name ? ' · ' + h(L(x.name)) : ''}</h2><h3>${t('signs')}</h3><p>${h(L(x.signs))}</p><h3>${t('manage')}</h3><ol class="steps">${x.steps.map(s => `<li>${h(L(s))}</li>`).join('')}</ol>${x.antidote ? `<h3>${t('antidote')}</h3><p>${h(L(x.antidote))}</p>` : ''}${ev(x.ev)}</div>`).join('') || `<div class="card">${t('empty')}</div>`}<div class="card"><h2>${t('odlabel')}</h2><div id="p"></div><div id="o"></div></div>`;
    const flt = () => { const q = $('#q').value.trim().toLowerCase(); el.querySelectorAll('[data-n]').forEach(d => { d.hidden = !$('h2', d).textContent.toLowerCase().includes(q); }); }; $('#q').oninput = flt; flt();
    picker($('#p'), n => into($('#o'), async () => { const l = await E.label(n); return !l ? t('nf') : `<h3>${en(n)}</h3>${labSrc(l)}${l.sections.overdosage ? `<div class="q">${h(l.sections.overdosage)}</div>` : t('noex')}`; }));
  },
  async iv(el, arg) {
    const R = await E.load('iv'), S = V.iv.s ??= { d: [], f: 'NS', k: {} }, rank = ['no', 'cond', 'ok'];
    const addD = async n => { S.k[n] = [...new Set([n, ...(await keyOf(n)).split(' + ')])]; if (!S.d.includes(n)) S.d.push(n); };
    if (arg) await addD(arg);
    el.innerHTML = `<div class="card"><div id="p"></div><div class="chips" id="d"></div>${sel('f', 'fluid', [['NS', 'Sodium chloride 0.9% (NS)'], ['D5W', 'Dextrose 5% (D5W)'], ['LR', "Lactated Ringer's (LR)"]], S.f)}</div><div id="o"></div><div class="card" id="lk"></div>`;
    lookupBox($('#lk'), 'iv');
    const row = (a, b, x) => `<div class="card"><div class="hd"><h3>${en(a)} + ${en(b)}</h3>${tag(x?.result || 'unk')}</div>${x ? `<p>${h(L(x.note))}</p>${ev(x.ev)}` : `<p class="src">${t('unknote')}</p>`}</div>`;
    // worst result across the ingredients of both
    const find = (a, b) => { const A = S.k[a] || [a], B = S.k[b] || [b]; return R.filter(x => (A.includes(x.a) && B.includes(x.b)) || (A.includes(x.b) && B.includes(x.a))).sort((p, q) => rank.indexOf(p.result) - rank.indexOf(q.result))[0]; };
    const draw = () => { S.f = $('#f').value; $('#d').innerHTML = S.d.map(d => `<button class="chip on" data-d="${h(d)}">${en(d)} ×</button>`).join(''); $('#o').innerHTML = S.d.map(a => row(a, S.f, find(a, S.f))).join('') + S.d.flatMap((a, i) => S.d.slice(i + 1).map(b => row(a, b, find(a, b)))).join(''); };
    picker($('#p'), async n => { await addD(n); if ($('#f')) draw(); }, false, 'add'); $('#f').onchange = draw;
    $('#d').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { S.d = S.d.filter(x => x !== b.dataset.d); draw(); } }; draw();
  },
  async tpn(el) {
    const sm = (id, l, v) => `<label class="f"><bdi class="en">${l}</bdi><input id="${id}" type="number" inputmode="decimal" step="any" min="0" value="${v}"></label>`;
    el.innerHTML = `<div class="card"><h2>${t('macro')}</h2><div class="row">${sel('ag', 'group', [['a', t('adult')], ['c', t('child')]], 'a')}${num('w', 'wt', 70)}${num('v', 'vol', 2000)}${num('hr', 'hrs', 24)}${sel('ln', 'line', [['c', t('central')], ['p', t('periph')]], 'c')}</div><div class="row">${num('pr', 'prot', 1.2)}${num('li', 'lip', 0.8)}${num('gi', 'gir', 2.5)}${num('as', 'aas', 10)}${num('ds', 'dxs', 70)}</div>
      <h2>${t('lytes')}</h2><div class="row">${sm('na', 'Na mEq', 100)}${sm('k', 'K mEq', 70)}${sm('ca', 'Ca mEq', 10)}${sm('mg', 'Mg mEq', 10)}${sm('ph', 'Phosphate mmol', 25)}</div><div class="row">${sel('ps', 'psalt', [['k', 'Potassium phosphate'], ['na', 'Sodium phosphate']], 'k')}${sel('cs', 'csalt', [['gluconate', 'Calcium gluconate'], ['chloride', 'Calcium chloride']], 'gluconate')}${sel('vi', 'vits', [['1', t('included')], ['0', t('notinc')]], '1')}${sel('tr', 'trace', [['1', t('included')], ['0', t('notinc')]], '1')}${num('ad', 'addv', 80)}</div></div><div id="o" aria-live="polite"></div>`;
    live(el, () => {
      const p = { weight: val('w'), volume: val('v'), hours: val('hr'), protein: val('pr'), lipid: val('li'), gir: val('gi'), na: val('na'), k: val('k'), ca: val('ca'), mg: val('mg'), phos: val('ph'), phosSalt: $('#ps').value, aaStock: val('as'), dexStock: val('ds'), additives: val('ad') };
      if (Object.values(p).some(x => typeof x === 'number' && isNaN(x)) || ![p.weight, p.volume, p.hours, p.aaStock, p.dexStock].every(x => x > 0)) { $('#o').innerHTML = ''; return; }
      const r = C.tpn(p), cp = C.caPhos({ caL: r.caL, pL: r.pL, aaPct: r.aaPct, salt: $('#cs').value }), ad = $('#ag').value === 'a', gl = ad ? 5 : 14, ll = ad ? 1 : 3, W = [];
      if (r.vol.water < 0) W.push(t('eneg')); if ($('#ln').value === 'p' && !r.peripheral) W.push(t('eosm')); if (r.cyclicGir > gl) W.push(`${t('egir')} (${gl})`); if (p.lipid > ll) W.push(`${t('elip')} (${ll} g/kg)`); if (r.naLeft < 0 || r.kLeft < 0) W.push(t('ephos')); if ($('#vi').value === '0') W.push(t('novit')); if ($('#tr').value === '0') W.push(t('notr'));
      const s = (l, v, u, d = 0) => `<div class="stat"><small>${l}</small><b>${en(C.round(v, d) + ' ' + u)}</b></div>`;
      $('#o').innerHTML = `${W.map(x => `<div class="err">${x}</div>`).join('')}<div class="card"><div class="grid">${s(t('kcal'), r.total, 'kcal/day')}${s(t('kcal'), r.kcalKg, 'kcal/kg', 1)}${s(t('rate'), r.rate, 'mL/h', 1)}${s(t('osm'), r.osm, 'mOsm/L')}${s(t('girload'), r.cyclicGir, 'mg/kg/min', 1)}${r.npcn ? s(t('npc'), r.npcn, ': 1') : ''}${s(t('aa'), r.aa, `g · ${C.round(r.aaPct)}%`)}${s(t('dex'), r.dex, `g · ${C.round(r.dexPct)}%`)}${s(t('fat'), r.fat, `g · ${C.round(r.fatPct)}%`)}</div></div>
      <div class="card"><h2>${t('cap')}</h2><p><span class="tag ${{ high: 't0', caution: 't2', noflag: 't3' }[cp.level]}">${t({ high: 'caphigh', caution: 'capmid', noflag: 'capno' }[cp.level])}</span></p>${cp.flags.map(f => `<p>${t('f' + f)}</p>`).join('')}<p>${en(`Ca ${C.round(r.caL)} mEq/L × P ${C.round(r.pL)} mmol/L = ${C.round(r.product, 0)}`)}</p><p class="src">${t('mixorder')}</p></div>
      <div class="card"><h2>${t('volumes')}</h2><table>${[['aa', r.vol.aa], ['dex', r.vol.dex], ['fat', r.vol.fat], ['addv', r.vol.additives], ['water', r.vol.water]].map(([k, v]) => `<tr><td>${t(k)}</td><td>${en(C.round(v) + ' mL')}</td></tr>`).join('')}</table></div>
      <div class="card"><h2>${t('basisref')}</h2><p class="en q">Dextrose 3.4 kcal/g, 5 mOsm/g. Amino acids 4 kcal/g, 10 mOsm/g. Lipid 20% 10 kcal/g, 1.5 mOsm/g. Na and K salts 2 mOsm/mEq, Ca gluconate 1.4, Mg sulfate 1.
Nitrogen = protein / 6.25. K phosphate 4.4 mEq K per 3 mmol, Na phosphate 4 mEq Na per 3 mmol.
Guidance to consult: ASPEN Safe Practices for Parenteral Nutrition; ASPEN PN Safety Consensus Recommendations (2014); ESPGHAN/ESPEN/ESPR/CSPEN paediatric PN guidelines (2018).</p></div>`;
    });
  },
  async preg(el, arg) {
    el.innerHTML = `<div id="p"></div><div id="o" style="margin-top:16px"></div>`;
    const p = picker($('#p'), n => into($('#o'), async () => {
      const lm = await lactCards(await keyOf(n), true); let l = null, bad = ''; try { l = await E.label(n); } catch (e) { bad = failMsg(e); }
      if (!l) return lm + (bad || `<div class="card">${t('nf')}</div>`);
      const S = ['pregnancy', 'lactation', 'nursing_mothers', 'pregnancy_or_breast_feeding'].filter(s => l.sections[s]), al = ['boxed_warning', 'contraindications'].map(s => [s, E.mentions(l.sections[s], E.TOPICS.preg, 6)]).filter(x => x[1].length), rest = S.length ? [] : E.excerpts(l, 'preg');
      return `<div class="card"><h2>${en(n)}</h2>${labSrc(l)}${al.length ? `<div class="err">${t('pregal')}</div>${al.map(([s, q]) => `<h3>${t(s)}</h3>${quotes(q)}`).join('')}` : `<p class="src">${t('pregno')}</p>`}</div>${lm}${S.map(s => `<div class="card"><h2>${t(s)}</h2><div class="q">${h(l.sections[s])}</div></div>`).join('')}${rest.map(s => `<div class="card"><h2>${t(s.section)}</h2>${quotes(s.quotes)}</div>`).join('')}${S.length || rest.length ? '' : `<div class="card">${t('noex')}</div>`}`;
    }), true);
    if (arg) p.go(arg); else p.focus();
  },
  async liver(el, arg) {
    const D = await E.load('livertox');
    el.innerHTML = `<div id="p"></div><div id="o" style="margin-top:16px"></div><div class="card"><h2>${t('lscale')}</h2>${['A', 'B', 'C', 'D', 'E*', 'E'].map(g => `<p>${grade(g)} <button class="btn" data-g="${g}">${t('look')} (${Object.values(D).filter(x => x.g === g).length})</button></p>`).join('')}<div id="gl"></div></div>`;
    const p = picker($('#p'), n => into($('#o'), async () => (await liverCards(await keyOf(n), true)) || `<div class="card">${t('lnone')}</div>`), true);
    el.onclick = e => { const g = e.target.closest('[data-g]'), n = e.target.closest('[data-n]'); if (g) $('#gl').innerHTML = `<div class="chips">${Object.entries(D).filter(x => x[1].g === g.dataset.g).map(x => x[0]).sort().map(x => `<button class="chip" data-n="${h(x)}">${en(x)}</button>`).join('')}</div>`; if (n) { p.go(n.dataset.n); scrollTo(0, 0); } };
    if (arg) p.go(arg); else p.focus();
  },
  async who(el, arg) {
    const D = await E.load('who'), secs = [...new Set(Object.values(D).flatMap(x => Object.keys(x.sec)))].sort();
    el.innerHTML = `<div id="p"></div><div id="o" style="margin-top:16px"></div><div class="card">${sel('sc', 'whosec', secs.map(s => [s, s]), 'Access group antibiotics')}<div class="chips" id="gl"></div></div>`;
    const p = picker($('#p'), n => into($('#o'), async () => (await whoCards(await keyOf(n))) || `<div class="card">${t('whonone')}</div>`), true);
    const list = () => { $('#gl').innerHTML = Object.entries(D).filter(x => x[1].sec[$('#sc').value]).map(x => x[0]).sort().map(x => `<button class="chip" data-n="${h(x)}">${en(x)}</button>`).join(''); };
    $('#sc').onchange = list; list();
    el.onclick = e => { const n = e.target.closest('[data-n]'); if (n) { p.go(n.dataset.n); scrollTo(0, 0); } };
    if (arg) p.go(arg); else p.focus();
  },
  async moa(el, arg) {
    const R = await E.load('moa');
    el.innerHTML = `<div id="p"></div><div class="chips">${R.map(x => `<button class="chip" data-n="${h(x.drug)}">${en(x.drug)}</button>`).join('')}</div><div id="o"></div>`;
    const p = picker($('#p'), n => into($('#o'), async () => {
      const k = await keyOf(n), x = R.find(x => x.drug === k); let l = null, bad = ''; try { l = await E.label(n); } catch (e) { bad = failMsg(e); }
      if (!x && !l) return bad || `<div class="card">${t('nf')}</div>`;
      const txt = l?.sections.mechanism_of_action || (l && E.mentions(l.sections.clinical_pharmacology, ['mechanism', 'inhibits', 'binds', 'blocks', 'acts by'], 5).join('\n\n'));
      return `${x ? `<div class="card"><h2>${en(x.drug)}</h2><p><b>${t('target')}:</b> ${h(L(x.target))}</p><p>${h(L(x.summary))}</p><h3>${t('pathway')}</h3><div class="flow">${x.path.map(s => `<div class="${s.stop ? 'stop' : ''}">${h(L(s))}</div>`).join('')}</div>${ev(x.ev)}</div>` : `<div class="warn">${t('nocur')}</div>`}${l ? `<div class="card"><h2>${t('moalabel')}</h2>${txt ? `<div class="q">${h(txt)}</div>` : t('noex')}${labSrc(l)}</div>` : bad}`;
    }), true);
    el.onclick = e => { const b = e.target.closest('[data-n]'); if (b) p.go(b.dataset.n); };
    if (arg) p.go(arg);
  },
  async about(el) {
    const n = await Promise.all(['drugs', 'interactions', 'peds', 'renal', 'hypersens', 'tox', 'iv', 'moa', 'livertox', 'lactmed', 'who'].map(async f => { const d = await E.load(f); return [f, d.length ?? Object.keys(d).length]; }));
    const A = await E.load('about');
    el.innerHTML = `<div class="card scroll"><h2>${t('src')}</h2><table>${A.sources.map(s => `<tr><td>${link(s.url, en(s.name))}</td><td>${h(L(s.use))}</td><td>${h(L(s.license))}</td></tr>`).join('')}</table></div><div class="card"><h2>${t('about')}</h2>${A.limits.map(x => `<h3>${t(x.k)}</h3><p>${h(L(x.t))}</p>`).join('')}</div><div class="card scroll"><table>${n.map(([f, c]) => `<tr><td>${en(f + '.json')}</td><td>${c}</td></tr>`).join('')}</table></div>`;
  },
};
const order = ['search', 'inter', 'peds', 'renal', 'allergy', 'tox', 'iv', 'tpn', 'moa', 'preg', 'liver', 'who', 'about'];
async function render() {
  const [, v0, a] = location.hash.split('/'), v = order.includes(v0) ? v0 : 'search', dark = root.dataset.theme === 'dark';
  root.lang = lang; root.dir = lang === 'ar' ? 'rtl' : 'ltr'; document.title = `${t(v)} · ${t('app')}`;
  $('#app').innerHTML = `<div class="shell"><aside class="side"><a class="logo" href="#/search"><img src="icon.svg" alt="">${t('app')}</a><nav>${order.map(k => `<a href="#/${k}" class="${k === v ? 'on' : ''}" ${k === v ? 'aria-current="page"' : ''}>${t(k)}</a>`).join('')}</nav></aside><main class="main"><div class="top"><button class="btn" id="th">${t(dark ? 'light' : 'dark')}</button><button class="btn" id="lg" lang="${lang === 'ar' ? 'en' : 'ar'}">${t('lang')}</button></div><h1>${t(v)}</h1><p class="lead">${t('l' + v)}</p><div class="err" role="note"><b>${t('beta')}</b></div><div class="warn" role="note">${t('disc')}</div><section id="view"></section></main></div>`;
  $('nav a.on').scrollIntoView({ block: 'nearest', inline: 'center' });
  $('#lg').onclick = () => { lang = lang === 'ar' ? 'en' : 'ar'; save('lang', lang); render(); };
  $('#th').onclick = () => { root.dataset.theme = dark ? 'light' : 'dark'; save('theme', root.dataset.theme); render(); };
  try { await V[v]($('#view'), a && decodeURIComponent(a)); } catch (e) { console.error(e); if ($('#view')) $('#view').innerHTML = failMsg(e); }
}
addEventListener('hashchange', render); render(); E.names().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

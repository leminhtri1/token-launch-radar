// Token Launch Radar model: main.ts runs it for board.json; the page reruns it and checks every figure. No names,
// no clock; one fixed-seed PRNG. REVIEWER'S MAP (numbers as in the screenshots):
// 1 Radar  ledger(): 758 protocols, one group each; 209 ranked (40/40 watchlist), 93 traded tokens price the
//          multiple; build() ranks by value; audit() = check chips; boot(): rank P10-P90 over 200 refits (#1: 1-9).
// 2 Value  fitValue(), predict(): TVL × multiple(size, chains, family, category) × momentum(7d) × track(no-token
//          days). Walk-forward miss ×2.70 vs ×5.16 flat; bands hold 53% · 82% (stated 50 · 80); noise control
//          ×2.78 · ×2.82 vs ×2.85 · ×2.70, not kept. fitOdds(): Brier 0.227 vs 0.314; noise not kept.
// 3 Farm   lib/model.ts buildPlan(): 8-9 steps, cost and time each; econ(): net = value × share ×
//          deposit/(TVL + deposit) × odds − fees; FARM beats a 4% T-bill and $25/h (14 of 209).
// 4 Page   app.js filtered(): sort, filter, search, scenario; detail(): walk, record, peers, plan table.
// 5 Made   app.css: one palette, no framework.
(function () {
'use strict';
const A = {
  mom_scale: 20, mom_weeks: 4, mom_ref: 20, track_days: 365, track_ref: 1095, prior_sd: 0.5,
  folds: 5, blocks: 5, backfit: 10, irls: 40, lambdas: [0.5, 2, 8, 32], related: 0.25, boots: 200,
  share: 0.07, tbill: 0.04, floor_h: 25, deposits: [1000, 5000, 10000, 25000]
};
const PIN = 1e12;

// == numerics
const sum = (xs) => xs.reduce((a, v) => a + v, 0);
function quantile(xs, q) { const a = xs.slice().sort((x, y) => x - y), p = (a.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return a[lo] + (a[hi] - a[lo]) * (p - lo); }
const median = (xs) => quantile(xs, 0.5);
const r4 = (n) => Math.round(n * 1e4) / 1e4;
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
const foldOf = (slug) => fnv(slug) % A.folds;
/** Control: a slug hash, unit variance, no information. */
const noise = (p) => (fnv('noise:' + p.slug) / 2147483648 - 1) * Math.sqrt(3);
/** Seeded PRNG (mulberry32). */
function prng(s) { return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Whole days from listed_at to as_of (null: no date). */
function ageDays(asOf, listed) {
  if (!listed) return null;
  const d = Math.floor((Date.parse(asOf + 'T00:00:00Z') - Date.parse(listed + 'T00:00:00Z')) / 864e5);
  return isFinite(d) ? Math.max(0, d) : null;
}
function solve(M, b) {
  const n = b.length, a = M.map((r, i) => r.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < n; r++) { const f = a[r][c] / a[c][c]; if (f) for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = a[r][n]; for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k]; x[r] = s / a[r][r]; }
  return x;
}
const gram = (X, R) => R.map((r, j) => { const row = new Array(R.length).fill(0); X.forEach((x) => { for (let k = 0; k < R.length; k++) row[k] += x[j] * x[k]; }); row[j] += r; return row; });
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// == the ledger: every snapshot protocol in exactly one group
const GROUPS = [['watchlist', 'Ranked · watchlist'], ['early', 'Ranked · early'], ['related', 'Ranked · related token'], ['peer', 'Token trades · priced peer'],
  ['nocap', 'Token recorded · no usable cap'], ['exch', 'Out · exchange'], ['bridge', 'Out · bridge'], ['lst', 'Out · liquid staking'], ['wrap', 'Out · wrapped/versioned']];
const OUT = { CEX: 'exch', Bridge: 'bridge', 'Canonical Bridge': 'bridge', 'Liquid Staking': 'lst', 'Liquid Restaking': 'lst', 'Restaked BTC': 'lst' };
const EXCH = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i, WRAPW = /\b(wrapped|staked|staking)\b/i, VER = /\s(v\d+(\.\d+)?|\d+\.\d+)$/i;
const GENERIC = 'the liquid staked wrapped staking finance protocol network capital bridge defi dao labs money yield vault vaults crypto pool lending dex swap exchange markets market btc eth sol usd stable'.split(' ');
/** A name's first distinctive word. */
function stem(n) { return n.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && GENERIC.indexOf(w) < 0)[0] || null; }
const tok = (p) => p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
const trades = (p) => p.gecko_id !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
/** Watchlist: ranked. Token: peer if it trades. Else out by the house rule, or ranked. */
function ledger(all, watch) {
  const stems = {}, rel = {};
  all.forEach((p) => { const s = tok(p) && stem(p.name); if (s && !stems[s]) stems[s] = p; });
  const group = all.map((p) => {
    const o = OUT[p.category];
    if (watch.indexOf(p.slug) >= 0) return 'watchlist';
    if (tok(p)) return !trades(p) ? 'nocap' : o || (VER.test(p.name) ? 'wrap' : 'peer');
    if (o === 'exch' || EXCH.test(p.name)) return 'exch';
    if (o) return o;
    if (WRAPW.test(p.name)) return 'wrap';
    const par = stems[stem(p.name)];
    if (!par) return 'early';
    rel[p.slug] = 'shares the name "' + p.name.split(' ')[0] + '" with ' + par.name + ', whose token ' + (par.symbol || par.gecko_id) + ' already trades';
    return 'related';
  });
  const count = {};
  GROUPS.forEach((g) => { count[g[0]] = 0; });
  group.forEach((g) => { count[g]++; });
  return { group, count, rel, total: group.length };
}
function input(p, asOf, fam) {
  return { slug: p.slug, name: p.name, cat: p.category || 'Uncategorised', fam: fam[p.category] || 'Other', chains: p.chains, nch: p.chains.length, tvl: p.tvl_usd,
    c7: p.change_7d, mcap: p.mcap_usd, listed: p.listed_at, sym: p.symbol, age: ageDays(asOf, p.listed_at), tok: tok(p) ? 1 : 0 };
}

// == train/test splits, by index
function looSplits(n) { const s = []; for (let i = 0; i < n; i++) s.push([[...Array(n).keys()].filter((j) => j !== i), [i]]); return s; }
function foldSplits(items) { const s = []; for (let k = 0; k < A.folds; k++) s.push([0, 1].map((t) => [...items.keys()].filter((i) => (foldOf(items[i].slug) === k) === !!t))); return s; }
/** Walk-forward: oldest first; each block scored by a fit on all listed before it. */
function wfSplits(items) {
  const ix = [...items.keys()], d = ix.filter((i) => items[i].age !== null).sort((a, b) => items[b].age - items[a].age || a - b), und = ix.filter((i) => items[i].age === null), s = [];
  for (let b = 1; b < A.blocks; b++) s.push([und.concat(d.slice(0, Math.floor(d.length * b / A.blocks))), d.slice(Math.floor(d.length * b / A.blocks), Math.floor(d.length * (b + 1) / A.blocks))]);
  return s;
}
function cross(items, splits, fit, score) {
  const out = new Array(items.length);
  splits.forEach(([tr, te]) => { const f = fit(tr.map((i) => items[i])); te.forEach((i) => { out[i] = score(f, items[i]); }); });
  return out;
}
const tested = (xs) => xs.filter((v) => v !== undefined);

// == value
const TERMS = ['base multiple', 'size: ln(TVL / $100M)', 'reach: ln chains', 'momentum: tanh((7d − med) / 20)', 'track: 1 − e^(−days / 365)'];
const NOISE = '+ control: noise (must fail)';
const VKEYS = ['flat', 'size', 'reach', 'fam', 'cat', 'mom', 'trk', 'noise'], VNAME = { flat: 'flat median multiple', size: '+ size, ln TVL', reach: '+ reach, ln chains', fam: '+ family', cat: '+ category', mom: '+ momentum(7d)', trk: '+ track(no token)', noise: NOISE };
const LADDER = VKEYS.map((k) => VNAME[k]), FULL = VKEYS.slice(1, -1), DATA = FULL.filter((t) => t !== 'mom' && t !== 'trk');
const MOM = 3, TRK = 4;
const rec = (d) => (d === null ? 0 : 1 - Math.exp(-d / A.track_days));
const xv = (p, med, nz) => [1, Math.log(p.tvl / 1e8), Math.log(Math.max(1, p.nch)), p.c7 === null ? 0 : Math.tanh((p.c7 - med) / A.mom_scale), rec(p.age)].concat(nz ? [noise(p)] : []);
const lm = (p) => Math.log(p.mcap / p.tvl);
/** Empirical-Bayes group effects: shrunk group means of residuals r. */
function eb(r, keys) {
  const g = {}, N = r.length;
  r.forEach((v, i) => { const e = g[keys[i]] || (g[keys[i]] = { n: 0, s: 0, ss: 0 }); e.n++; e.s += v; e.ss += v * v; });
  const names = Object.keys(g).sort(), G = names.length, mean = sum(r) / N;
  let sw = 0, sb = 0, n2 = 0;
  names.forEach((k) => { const e = g[k]; e.m = e.s / e.n; sw += e.ss - e.n * e.m * e.m; sb += e.n * (e.m - mean) ** 2; n2 += e.n * e.n; });
  const s2 = N > G ? sw / (N - G) : sum(r.map((v) => v * v)) / N, t2 = G > 1 ? Math.max(0, (sb - (G - 1) * s2) / (N - n2 / N)) : 0, groups = {};
  names.forEach((k) => { const e = g[k], w = t2 > 0 ? e.n * t2 / (e.n * t2 + s2) : 0; groups[k] = { n: e.n, mean: e.m, w, u: w * e.m }; });
  return { groups, tau2: t2, sigma2: s2 };
}
/** Fit the terms in has (none = flat median); data = true drops the γ, δ priors. */
function fitValue(peers, ctx, has, data) {
  const y = peers.map(lm);
  const k = has.length;
  if (!k) return { k, b0: median(y), n: peers.length };
  const nz = has.indexOf('noise') >= 0, W = nz ? 6 : 5, X = peers.map((p) => xv(p, ctx.med, nz)), on = [1, 'size', 'reach', 'mom', 'trk', 'noise'].slice(0, W).map((t, j) => !j || has.indexOf(t) >= 0), mu = on.map(() => 0), prec = on.map((o) => (o ? 0 : PIN));
  let prior = null, e = null;
  if (on[MOM] || on[TRK]) {
    e = 1 + fitValue(peers, ctx, DATA).beta[1];
    const g0 = A.mom_weeks * e * Math.log(1 + A.mom_ref / 100) / Math.tanh(A.mom_ref / A.mom_scale);
    prior = [[g0, Math.abs(g0) * A.prior_sd], [ctx.d0, Math.abs(ctx.d0) * A.prior_sd]];
    [MOM, TRK].forEach((j, i) => { if (on[j] && !data) { mu[j] = prior[i][0]; prec[j] = prior[i][1] ** -2; } });
  }
  const fk = peers.map((p) => p.fam), ck = peers.map((p) => p.cat), uf = y.map(() => 0), uc = uf.slice();
  let s2 = sum(y.map((v) => v * v)) / y.length, beta, F = null, C = null, R;
  const fo = has.indexOf('fam') >= 0, co = has.indexOf('cat') >= 0;
  for (let it = 0; it < (fo || co ? A.backfit : 1); it++) {
    R = prec.map((q) => (q >= PIN ? PIN : q * s2 + 1e-9));
    const rhs = R.map((r, j) => r * mu[j]);
    X.forEach((x, n) => { const yy = y[n] - uf[n] - uc[n]; for (let j = 0; j < W; j++) rhs[j] += x[j] * yy; });
    beta = solve(gram(X, R), rhs);
    const r = y.map((v, j) => v - dot(X[j], beta));
    if (fo) { F = eb(r, fk); r.forEach((v, j) => { uf[j] = F.groups[fk[j]].u; }); }
    if (co) { C = eb(r.map((v, j) => v - uf[j]), ck); r.forEach((v, j) => { uc[j] = C.groups[ck[j]].u; }); }
    s2 = C ? C.sigma2 : F ? F.sigma2 : sum(r.map((v) => v * v)) / Math.max(1, y.length - on.filter(Boolean).length);
  }
  const G = gram(X, R), se = TERMS.map((t, j) => { const u = new Array(W).fill(0); u[j] = 1; return on[j] ? Math.sqrt(s2 * solve(G, u)[j]) : 0; });
  return { k, beta, se, fam: F, cat: C, n: peers.length, prior, e, s2 };
}
function predict(fit, p, med) {
  const x = xv(p, med, fit.k && fit.beta.length > 5);
  if (!fit.k) return { x, parts: [fit.b0, 0, 0, 0, 0], fam: 0, cat: 0, y: fit.b0 };
  const parts = x.map((v, j) => v * fit.beta[j]), f = fit.fam && fit.fam.groups[p.fam], c = fit.cat && fit.cat.groups[p.cat];
  const uf = f ? f.u : 0, uc = c ? c.u : 0;
  return { x, parts, fam: uf, cat: uc, y: sum(parts) + uf + uc };
}
const vHold = (peers, ctx, has, sp) => cross(peers, sp, (tr) => fitValue(tr, ctx, has), (f, p) => lm(p) - predict(f, p, ctx.med).y);
/** Typical miss as a factor: e^(median |log error|). */
const miss = (e) => Math.exp(median(tested(e).map(Math.abs)));

// == odds: does a protocol like this record a token?
const OTERMS = ['intercept', 'size: ln TVL / $100M', '7d growth: tanh(7d / 20)', 'years listed: ln(1 + y)', 'no listing date'];
const OKEYS = ['base', 'age', 'fc', 'c7', 'size', 'noise'], ONAME = { base: 'base rate', size: '+ size, ln TVL', c7: '+ 7d growth', age: '+ years listed', fc: '+ family & category', noise: NOISE };
const OLADDER = OKEYS.map((k) => ONAME[k]), OCOL = [0, 'size', 'c7', 'age', 'age', 'noise'], OK = OKEYS.length - 2;
const xo = (p, nz) => [1, Math.log(p.tvl / 1e8), p.c7 === null ? 0 : Math.tanh(p.c7 / A.mom_scale), p.age === null ? 0 : Math.log(1 + p.age / 365), p.age === null ? 1 : 0].concat(nz ? [noise(p)] : []);
function oddsRow(d, p) { const fi = d.fams.indexOf(p.fam), ci = d.cats.indexOf(p.cat); return { dense: xo(p, d.nd > 5), fi: fi < 0 ? -1 : d.nd + fi, ci: ci < 0 ? -1 : d.nd + d.fams.length + ci }; }
const eta = (b, row) => dot(row.dense, b) + (row.fi >= 0 ? b[row.fi] : 0) + (row.ci >= 0 ? b[row.ci] : 0);
const sigm = (z) => 1 / (1 + Math.exp(-z));
/** Ridge logistic (IRLS) on the first k ladder terms. */
function fitOdds(pop, lambda, k) {
  const has = OKEYS.slice(1, k + 1), nd = has.indexOf('noise') >= 0 ? 6 : 5, on = OCOL.slice(0, nd).map((c) => !c || has.indexOf(c) >= 0);
  const fams = [...new Set(pop.map((p) => p.fam))].sort(), cats = [...new Set(pop.map((p) => p.cat))].sort(), d = { fams, cats, nd }, P = nd + fams.length + cats.length, rows = pop.map((p) => oddsRow(d, p));
  let b = new Array(P).fill(0);
  for (let it = 0; it < A.irls; it++) {
    const M = [], v = new Array(P).fill(0);
    for (let j = 0; j < P; j++) { M.push(new Array(P).fill(0)); M[j][j] = j < nd ? (on[j] ? 1e-4 : 1e9) : has.indexOf('fc') >= 0 ? lambda : 1e9; }
    rows.forEach((row, i) => {
      const z = eta(b, row), pr = sigm(z), W = Math.max(1e-6, pr * (1 - pr)), zz = z + (pop[i].tok - pr) / W, idx = [...Array(nd).keys()], val = row.dense.slice();
      if (row.fi >= 0) { idx.push(row.fi); val.push(1); }
      if (row.ci >= 0) { idx.push(row.ci); val.push(1); }
      for (let j = 0; j < idx.length; j++) { v[idx[j]] += W * val[j] * zz; for (let q = 0; q < idx.length; q++) M[idx[j]][idx[q]] += W * val[j] * val[q]; }
    });
    const nb = solve(M, v), step = Math.max(...nb.map((x, j) => Math.abs(x - b[j])));
    b = nb;
    if (step < 1e-10) break;
  }
  return { d, b, lambda, k };
}
const oddsOf = (fit, p) => sigm(eta(fit.b, oddsRow(fit.d, p)));
const oHold = (pop, l, k, sp) => cross(pop, sp, (tr) => fitOdds(tr, l, k), oddsOf);
function score(pr, pop, f) { let s = 0, n = 0; pr.forEach((q, i) => { if (q !== undefined) { s += f(q, pop[i].tok); n++; } }); return r4(s / n); }
const brier = (pr, pop) => score(pr, pop, (q, t) => (q - t) ** 2);
const right = (pr, pop) => score(pr, pop, (q, t) => +((q >= 0.5) === !!t));
const logloss = (pr, pop) => score(pr, pop, (q, t) => -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, t ? q : 1 - q))));
/** δ's prior: ln(mean odds at 3 years ÷ day 0) per unit of track. */
function trackPrior(ofit, pop) {
  const at = (d) => sum(pop.map((p) => oddsOf(ofit, { ...p, age: d }))) / pop.length, p0 = at(0), p3 = at(A.track_ref);
  return { p0, p3, d0: Math.log(p3 / p0) / rec(A.track_ref) };
}

// == farm math
const usd = (n) => (n < 0 ? '−$' : '$') + (Math.abs(n) >= 100 ? Math.round(Math.abs(n)) : Math.abs(n).toFixed(2));
/** r = a row {tvl, v, odds, lane, plan}; s = {share, dep (0 = plan), wk (0 = plan)}. */
function econ(r, s) {
  const pl = r.plan, dep = s.dep || pl.capital, wk = s.wk || pl.weeks, dw = wk - pl.weeks;
  const fees = pl.fees_total + dw * pl.wk_fees, hours = (pl.hands_on_minutes + dw * pl.wk_min) / 60, slice = dep / (r.tvl + dep);
  const drop = r.v * s.share * slice, ev = drop * r.odds, net = ev - fees, bill = dep * A.tbill * wk / 52, ph = net / hours;
  let verdict = 'MARGINAL', why;
  if (net <= 0) { verdict = 'SKIP'; why = 'fees ' + usd(fees) + ' exceed the expected drop ' + usd(ev); }
  else if (r.lane === 'related') why = 'a related token trades, so it is capped at MARGINAL';
  else if (net <= bill) why = 'net ' + usd(net) + ' is under the T-bill’s ' + usd(bill);
  else if (ph < A.floor_h) why = usd(ph) + '/h is under $' + A.floor_h + '/h';
  else { verdict = 'FARM'; why = 'net ' + usd(net) + ' beats the T-bill’s ' + usd(bill) + ' and pays ' + usd(ph) + '/h'; }
  return { dep, wk, share: s.share, fees: r4(fees), hours: r4(hours), slice, drop: r4(drop), ev: r4(ev), net: r4(net), bill: r4(bill), ph: r4(ph), be_share: fees / (r.v * slice * r.odds), be_odds: Math.min(9, fees / drop), verdict, why };
}
const S0 = { share: A.share, dep: 0, wk: 0 };

// == the whole run
/** I = {all, watch, as_of, fam, plans} → ledger, fits, ladders and ranked rows. */
function build(I) {
  const L = ledger(I.all, I.watch), all = I.all.map((p) => input(p, I.as_of, I.fam));
  const peers = all.filter((p, i) => L.group[i] === 'peer'), pop = all.filter((p, i) => I.all[i].category !== 'CEX');
  // odds first: the track prior is read off it
  const fold = foldSplits(pop), owf = wfSplits(pop);
  const cvs = A.lambdas.map((l) => ({ lambda: l, logloss: logloss(oHold(pop, l, OK, fold), pop) }));
  const best = cvs.slice().sort((a, b) => a.logloss - b.logloss || a.lambda - b.lambda)[0];
  const ofit = fitOdds(pop, best.lambda, OK), tp = trackPrior(ofit, pop);
  const ol = OLADDER.map((term, k) => { const a = oHold(pop, best.lambda, k, fold), b = oHold(pop, best.lambda, k, owf); return { term, cv: brier(a, pop), wf: brier(b, pop), cv_right: right(a, pop), wf_right: right(b, pop), n_wf: tested(b).length }; });
  ol.forEach((o, i) => { o.kept = i > 0 && o.cv < ol[i - 1].cv && o.wf < ol[i - 1].wf; });
  const ctx = { med: median(pop.filter((p) => p.c7 !== null).map((p) => p.c7)), d0: tp.d0 };
  const K = FULL.length, fit = fitValue(peers, ctx, FULL), data = fitValue(peers, ctx, FULL, true), loo = looSplits(peers.length), wf = wfSplits(peers);
  // the ladder adds each term; drop-one takes each out of the full model; noise goes on top
  const vl = LADDER.map((term, k) => { const a = vHold(peers, ctx, VKEYS.slice(1, k + 1), loo), b = vHold(peers, ctx, VKEYS.slice(1, k + 1), wf); return { key: VKEYS[k], term, loo: r4(miss(a)), wf: r4(miss(b)), ea: a, eb: b }; });
  vl.slice(1, K + 1).forEach((v) => { const h = FULL.filter((t) => t !== v.key); v.out = [loo, wf].map((sp) => r4(miss(vHold(peers, ctx, h, sp)))); v.prior = v.key === 'mom' || v.key === 'trk'; v.earns = v.out[0] > vl[K].loo || v.out[1] > vl[K].wf; });
  vl[K + 1].earns = vl[K + 1].loo < vl[K].loo && vl[K + 1].wf < vl[K].wf;
  const e = vl[K].ea, ew = tested(vl[K].eb), Q = [0.25, 0.75, 0.1, 0.9], band = Q.map((q) => quantile(e, q));
  const inside = (v, b, i) => v >= b[i] && v <= b[i + 1];
  // coverage: LOO scores each peer on the others' band; walk-forward on the printed band
  const lb = e.map((v, i) => { const o = e.filter((x, j) => j !== i); return Q.map((q) => quantile(o, q)); });
  const cover = {
    loo: [0, 2].map((i) => r4(e.filter((v, j) => inside(v, lb[j], i)).length / e.length)).concat(r4(e.filter((v) => Math.abs(v) <= Math.log(3)).length / e.length)),
    wf: [0, 2].map((i) => r4(ew.filter((v) => inside(v, band, i)).length / ew.length)).concat(r4(ew.filter((v) => Math.abs(v) <= Math.log(3)).length / ew.length)),
    n_wf: ew.length
  };
  const rows = all.map((p, i) => [p, L.group[i]]).filter(([, g]) => g === 'watchlist' || g === 'early' || g === 'related').map(([p, lane]) => {
    const pr = predict(fit, p, ctx.med), rel = lane === 'related' ? A.related : 1, m = Math.exp(pr.y) * rel, v = Math.max(1, Math.round(p.tvl * m));
    const f = [0, 1, 2].map((j) => Math.exp(pr.parts[j])).concat([Math.exp(pr.fam), Math.exp(pr.cat), Math.exp(pr.parts[MOM]), Math.exp(pr.parts[TRK]), rel]);
    let run = p.tvl;
    const st = f.map((x, j) => (j === 7 ? v : (run *= x)));
    const r = { ...p, lane, rel: L.rel[p.slug] || null, plan: I.plans[p.slug], y: pr.y, pr, f, st, v, mult: f.slice(0, 5).reduce((a, x) => a * x, 1), odds: r4(oddsOf(ofit, p)) };
    [r.lo, r.hi, r.lo80, r.hi80] = band.map((b) => Math.max(1, Math.round(v * Math.exp(b))));
    r.ev = Math.max(1, Math.round(r.odds * v));
    r.e = econ(r, S0);
    return r;
  }).sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });
  boot(peers, ctx, rows);
  return { A, L, peers, pop, value: fit, data, ctx, track: tp, vl, ol, cover, band, odds: ofit, cvs, best, rows, years: record(pop) };
}
/** r.rr = rank P10, P90 over A.boots refits on seeded resamples of the peers. */
function boot(peers, ctx, rows) {
  const rnd = prng(fnv('radar-boot')), got = rows.map(() => []), n = peers.length;
  for (let b = 0; b < A.boots; b++) {
    const f = fitValue(peers.map(() => peers[Math.floor(rnd() * n)]), ctx, FULL);
    rows.map((r, i) => [r.tvl * Math.exp(predict(f, r, ctx.med).y) * (r.lane === 'related' ? A.related : 1), i]).sort((a, c) => c[0] - a[0] || a[1] - c[1]).forEach((x, k) => got[x[1]].push(k + 1));
  }
  rows.forEach((r, i) => { r.rr = [0.1, 0.9].map((q) => Math.round(quantile(got[i], q))); });
}
/** Protocols by years tracked: count, share with a token. */
function record(pop) {
  return [[0, 1, '0–1'], [1, 2, '1–2'], [2, 3, '2–3'], [3, 99, '3+'], [-1, -1, 'no date']].map(([a, b, label]) => {
    const has = (p) => (p.age === null ? a < 0 : p.age >= a * 365 && p.age < b * 365), g = pop.filter(has);
    return { label, has, n: g.length, tok: g.length ? sum(g.map((p) => p.tok)) / g.length : 0 };
  });
}
/** The check chips. */
function audit(R, board, watch) {
  const by = {};
  board.forEach((b) => { by[b.slug] = b; });
  const same = R.rows.filter((r) => { const b = by[r.slug]; return b && b.rank === r.rank && b.v === r.v && b.lo === r.lo && b.hi === r.hi && b.lo80 === r.lo80 && b.hi80 === r.hi80 && b.odds === r.odds && b.vd === r.e.verdict && b.rr + '' === r.rr + ''; }).length;
  const order = R.rows.every((r, i) => r.rank === i + 1 && (!i || r.v <= R.rows[i - 1].v));
  return { same, n: board.length, order, total: sum(R.rows.map((r) => r.v)), board_total: sum(board.map((b) => b.v)), watch: watch.filter((w) => by[w]).length, watch_n: watch.length, ledger: sum(Object.values(R.L.count)), protocols: R.L.total };
}

globalThis.RadarModel = { A, TERMS, OTERMS, LADDER, OLADDER, GROUPS, MOM, TRK, ageDays, build, ledger, audit, econ, S0, predict, xo, median, quantile, rec, fitValue, lm, noise };
})();

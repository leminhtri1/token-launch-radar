// Token Launch Radar, the page. Reads window.RADAR (data.js: the snapshot's 758 protocols, each ranked row's
// plan and the board's figures) and REFITS everything in the browser with model.js, the file main.ts ran:
// ledger, value and odds fits, both ladders, band coverage, every row and verdict. The chips compare the refit
// with board.json. Views come from the hash: the board, #view=trading, #view=assume and one protocol (#p=slug).
(function () {
'use strict';
const D = window.RADAR, M = window.RadarModel, app = document.getElementById('app');
if (!D || !M) { app.innerHTML = '<p class="empty">data.js or model.js is missing: run main.ts to write data.js beside dashboard/.</p>'; return; }
const A = M.A, FAM = {}, K10 = ['slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol'], plans = {};
Object.keys(D.families).forEach((f) => D.families[f].forEach((c) => { FAM[c] = f; }));
const all = D.all.map((a) => { const o = {}; K10.forEach((k, i) => { o[k] = a[i]; }); return o; });
D.rows.forEach((r) => { plans[r.slug] = r.plan; });
const t0 = performance.now(), R = M.build({ all, watch: D.watchlist, as_of: D.as_of, fam: FAM, plans }), ms = performance.now() - t0;
const rows = R.rows, N = rows.length, AU = M.audit(R, D.rows, D.watchlist), V = R.value, K = R.vl.length - 1, VF = R.vl[K], V0 = R.vl[0], O = R.ol, OF = O[O.length - 1];

// == formatting
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
function usd(n) {
  const a = Math.abs(n), s = n < 0 ? '−$' : '$';
  return s + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(0) + 'K' : a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(a >= 10 ? 0 : 2));
}
const pct = (n) => (n === null ? '<span class="dim">n/a</span>' : '<span class="' + (n >= 0 ? 'up' : 'down') + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>');
const age = (d) => (d === null ? 'no date' : d >= 365 ? (d / 365).toFixed(1) + ' y' : d + ' d');
const sg = (n, d) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(d === undefined ? 2 : d);
const od = (n) => Math.round(n * 100) + '%';
const xf = (k, d) => '×' + k.toFixed(d || 2);
const fx = (k) => '<span class="' + (k > 1.0049 ? 'up' : k < 0.995 ? 'down' : 'dim') + '">' + xf(k) + '</span>';
const LANE = { watchlist: 'watchlist', early: 'early', related: 'related token' };
const tag = (l) => '<span class="tag ' + l + '">' + LANE[l] + '</span>';
const vtag = (v) => '<span class="vd ' + v + '">' + v + '</span>';
const ok = (b) => (b ? '✓' : '✗');
const tbl = (head, body, cls) => '<table class="mini ' + (cls || '') + '"><thead><tr>' + head.map((h, i) => '<th' + (i ? ' class="n"' : '') + '>' + h + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table>';
const tr = (cells, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + cells.map((c, i) => '<td' + (i ? ' class="n"' : '') + '>' + c + '</td>').join('') + '</tr>';

// == state in the hash: view, filters, sort and the farm scenario
let S;
const DEF = { view: 'board', q: '', cat: '', chain: '', lane: 'all', vd: 'all', sort: 'rank', dir: 1, dep: 0, sh: Math.round(A.share * 1e3) / 10, wk: 0 };
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  S = { p: h.get('p') };
  Object.keys(DEF).forEach((k) => { const v = h.get(k); S[k] = v === null ? DEF[k] : typeof DEF[k] === 'number' ? +v : v; });
}
function writeHash() {
  const h = new URLSearchParams();
  Object.keys(DEF).forEach((k) => { if (S[k] !== DEF[k]) h.set(k, S[k]); });
  history.replaceState(null, '', '#' + h);
}
const scen = () => ({ share: S.sh / 100, dep: S.dep, wk: S.wk });
function rescore() { const s = scen(); rows.forEach((r) => { r.s = M.econ(r, s); }); }

// == header
document.getElementById('meta').innerHTML = '<span>DefiLlama snapshot <b>' + esc(D.as_of) + '</b></span><span><b>' + all.length + '</b> protocols</span><span>model <b>' + esc(D.version) + '</b>, refitted here in ' + (ms / 1000).toFixed(1) + ' s</span>';
document.getElementById('foot').textContent = 'Implied value is this radar’s claim of what a token would be worth if the protocol’s record stayed as it is; it does not predict whether or when one is issued. A row records no token in the snapshot, which is not proof it has none. Gas, drop share and the T-bill rate are stated assumptions. Source: ' + D.source + '.';

// == KPI cards, formula, ledger, evidence
const valueEarn = R.vl.slice(1).filter((v) => v.earns).length, oddsEarn = O.slice(1).filter((o, i) => o.cv < O[i].cv && o.wf < O[i].wf).length;
function kpis() {
  const c = { FARM: 0, MARGINAL: 0, SKIP: 0 }, best = rows.slice().sort((a, b) => b.s.ph - a.s.ph)[0];
  rows.forEach((r) => { c[r.s.verdict]++; });
  const card = (q, big, vs, sub) => '<div class="kpi"><span>' + q + '</span><b>' + big + '</b>' + (vs ? '<em>' + vs + '</em>' : '') + '<small>' + sub + '</small></div>';
  return '<div class="kpis">' +
    card('Out-of-sample miss, walk-forward', xf(VF.wf), 'vs ' + xf(V0.wf) + ' flat', 'older tokens price the ' + R.cover.n_wf + ' newer; leave-one-out ' + xf(VF.loo) + ' vs ' + xf(V0.loo)) +
    card('Is the printed range honest?', od(R.cover.wf[0]) + ' · ' + od(R.cover.wf[1]), '', 'newer caps inside P25–P75 · P10–P90 (stated 50% · 80%); leave-one-out ' + od(R.cover.loo[0]) + ' · ' + od(R.cover.loo[1])) +
    card('Token odds vs base rate, Brier', OF.wf.toFixed(3), 'vs ' + O[0].wf.toFixed(3), 'walk-forward; 5-fold ' + OF.cv.toFixed(3) + ' vs ' + O[0].cv.toFixed(3) + ', ' + od(OF.cv_right) + ' called right') +
    card('Terms that earn their place', valueEarn + ' of ' + K + ' · ' + oddsEarn + ' of ' + (O.length - 1), '', 'value terms a held-out test misses · odds terms that lower both Brier scores') +
    card('Worth farming, this scenario', c.FARM + ' of ' + N, '', c.MARGINAL + ' marginal · ' + c.SKIP + ' skip · best ' + esc(best.name) + ' ' + usd(best.s.ph) + '/h') +
    card('Watchlist ranked', AU.watch + ' / ' + AU.watch_n, '', 'plus ' + R.L.count.early + ' early finds and ' + R.L.count.related + ' related-token rows') + '</div>';
}
function formula() {
  const b = V.beta;
  return '<div class="formula"><b>implied value</b> = TVL × <em>fitted multiple</em> e<sup>' + b[0].toFixed(2) + ' ' + sg(b[1]) + '·ln(TVL/$100M) ' + sg(b[2]) + '·ln chains + family + category</sup> × <em>momentum(7d)</em> e<sup>' + sg(b[3]) + '·tanh((7d − ' + R.ctx.med.toFixed(1) + '%)/20)</sup> × <em>track(days with no token)</em> e<sup>' + sg(b[4]) + '·(1 − e^(−days/365))</sup></div>';
}
function ledger() {
  const T = R.L.total, seg = M.GROUPS.map((g) => '<i class="g-' + g[0] + '" style="width:' + (R.L.count[g[0]] / T * 100).toFixed(3) + '%" title="' + g[1] + '"></i>').join('');
  const chips = [[AU.same === AU.n, 'this table = board.json: ' + AU.same + ' of ' + AU.n + ' rows recomputed'], [AU.order, 'ranks 1–' + N + ' in order, values never rise'],
    [AU.total === AU.board_total, 'totals equal ' + usd(AU.total)], [AU.watch === AU.watch_n, 'watchlist ' + AU.watch + ' of ' + AU.watch_n + ' ranked'], [AU.ledger === T && T === all.length, 'ledger ' + AU.ledger + ' of ' + all.length + ' protocols']];
  return '<section class="panel pad"><h3>Protocol accounting <small>all ' + T + ' snapshot protocols in exactly one group, sorted by the house rule’s own tests: ' + (R.L.count.watchlist + R.L.count.early + R.L.count.related) + ' ranked pre-token, ' + R.L.count.peer + ' price the multiple</small></h3>' +
    '<div class="bar">' + seg + '</div><div class="lgd">' + M.GROUPS.map((g) => '<span><i class="g-' + g[0] + '"></i>' + g[1] + ' <b>' + R.L.count[g[0]] + '</b></span>').join('') + '</div>' +
    '<div class="chips">' + chips.map((c) => '<span class="chip ' + (c[0] ? 'ok' : 'bad') + '">' + ok(c[0]) + ' ' + c[1] + '</span>').join('') + '</div></section>';
}
function evidence() {
  const st = (v) => (!v.key || v.key === 'flat' ? '<span class="dim">baseline</span>' : v.prior ? (v.earns ? '<span class="pr">prior-shrunk · kept</span>' : '<span class="pr">prior-shrunk · cost ×' + Math.max(VF.loo - v.out[0], VF.wf - v.out[1]).toFixed(2) + '</span>') : '<span class="up">kept</span>');
  const vt = R.vl.map((v) => tr([v.term, xf(v.loo), xf(v.wf), v.out ? xf(v.out[0]) + ' · ' + xf(v.out[1]) : '', st(v)], v.prior ? 'key' : '')).join('');
  const ot = O.map((o, i) => tr([o.term, o.cv.toFixed(3), o.wf.toFixed(3), !i ? '<span class="dim">baseline</span>' : o.cv < O[i - 1].cv && o.wf < O[i - 1].wf ? '<span class="up">kept</span>' : '<span class="pr">kept · mixed</span>'])).join('');
  const C = R.cover, ht = tr(['within ×3 of the model', od(C.loo[2]), od(C.wf[2])]) + tr(['in P25–P75 · stated 50%', od(C.loo[0]), od(C.wf[0])]) + tr(['in P10–P90 · stated 80%', od(C.loo[1]), od(C.wf[1])]);
  const P = V.prior, cf = (n, j, p) => tr([n, p ? sg(p[0]) + ' ±' + p[1].toFixed(2) : '<span class="dim">flat</span>', sg(R.data.beta[j]), '<b>' + sg(V.beta[j]) + '</b> ±' + V.se[j].toFixed(2)]);
  return '<section class="panel pad"><h3>Out-of-sample evidence <small>every term is scored on tokens its fit never saw: leave-one-out, and walk-forward (fit on tokens listed earlier, score the ' + C.n_wf + ' listed later)</small></h3><div class="evg">' +
    '<div><h4>Value if a token launches · typical miss, ' + R.peers.length + ' traded tokens</h4>' + tbl(['term, added in order', 'LOO', 'walk-fwd', 'without it', ''], vt, 'ev') + '<p>Typical miss = e^median|log(cap ÷ fitted)|. γ and δ sit under stated priors; the data alone gives ' + sg(R.data.beta[3]) + ' and ' + sg(R.data.beta[4]) + '.</p></div>' +
    '<div><h4>Token odds · Brier score, ' + R.pop.length + ' protocols</h4>' + tbl(['term, added in order', '5-fold', 'walk-fwd', ''], ot, 'ev') + '<p>Odds = how often a protocol like this records a token (ridge logistic, λ ' + R.best.lambda + ' by 5-fold log loss), not a launch forecast. Called right: ' + od(O[0].wf_right) + ' → ' + od(OF.wf_right) + ' walk-forward.</p></div>' +
    '<div><h4>Is the printed range honest?</h4>' + tbl(['share of real caps', 'LOO', 'walk-fwd'], ht, 'ev') + '<p>Bands are the held-out residuals’ quantiles: P25–P75 ' + xf(Math.exp(R.band[0])) + '–' + xf(Math.exp(R.band[1])) + ', P10–P90 ' + xf(Math.exp(R.band[2])) + '–' + xf(Math.exp(R.band[3])) + ' of the fit. Leave-one-out scores each token against the others’ band.</p></div>' +
    '<div><h4>Coefficients · prior, data, posterior</h4>' + tbl(['term', 'prior', 'data', 'posterior'], cf('a base', 0) + cf('b size', 1) + cf('c reach', 2) + cf('γ momentum', 3, P[0]) + cf('δ track', 4, P[1])) +
    '<p>γ0: 4 more weeks of +20% at the fitted elasticity ' + V.e.toFixed(2) + '. δ0: a 3-year record lifts peer odds of a token from ' + od(R.track.p0) + ' to ' + od(R.track.p3) + '. Prior sd = half the mean.</p></div></div></section>';
}

// == the board
const COLS = [['rank', '#', 'n'], ['name', 'Protocol', ''], ['tvl', 'TVL<small>× multiple</small>', 'n'], ['c7', '7d<small>× momentum</small>', 'n'], ['age', 'No token for<small>× track</small>', 'n'],
  ['odds', 'Token odds', 'n'], ['v', 'Implied value<small>P25–P75</small>', 'n'], ['net', 'Verdict · net of fees<small>expected drop − fees</small>', ''], ['ph', 'Net / hour', 'n']];
const keyOf = (r, k) => (k === 'name' ? r.name.toLowerCase() : k === 'c7' ? (r.c7 === null ? -1e9 : r.c7) : k === 'age' ? (r.age === null ? -1 : r.age) : k === 'net' || k === 'ph' ? r.s[k] : r[k]);
function filtered() {
  const q = S.q.toLowerCase();
  return rows.filter((r) => !(q && (r.name + ' ' + r.cat + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) && !(S.cat && r.cat !== S.cat) && !(S.chain && r.chains.indexOf(S.chain) < 0) &&
    !(S.lane !== 'all' && r.lane !== S.lane) && !(S.vd !== 'all' && r.s.verdict !== S.vd))
    .sort((a, b) => { const x = keyOf(a, S.sort), y = keyOf(b, S.sort); return x < y ? -S.dir : x > y ? S.dir : a.rank - b.rank; });
}
function rowHtml(r) {
  const e = r.s, f = r.f;
  return '<tr class="ln-' + r.lane + '" data-slug="' + esc(r.slug) + '"><td class="n rk">' + r.rank + '</td><td><span class="pname">' + esc(r.name) + '</span>' + tag(r.lane) + '<span class="sub">' + esc(r.cat) + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</span></td>' +
    '<td class="n">' + usd(r.tvl) + '<span class="sub">' + xf(r.mult, 3) + '</span></td><td class="n">' + pct(r.c7) + '<span class="sub">' + fx(f[5]) + '</span></td><td class="n">' + age(r.age) + '<span class="sub">' + fx(f[6]) + '</span></td>' +
    '<td class="n">' + od(r.odds) + '<span class="ob"><i style="width:' + od(r.odds) + '"></i></span></td><td class="n"><span class="val">' + usd(r.v) + '</span><span class="sub">' + usd(r.lo) + '–' + usd(r.hi) + '</span></td>' +
    '<td>' + vtag(e.verdict) + ' <b class="' + (e.net > 0 ? 'up' : 'down') + '">' + usd(e.net) + '</b><span class="sub">' + usd(e.ev) + ' drop − ' + usd(e.fees) + ' fees · ' + usd(e.dep) + '</span></td>' +
    '<td class="n ' + (e.ph > 0 ? 'up' : 'down') + '">' + usd(e.ph) + '<span class="sub">' + e.hours.toFixed(1) + ' h</span></td></tr>';
}
const count = (get) => { const c = {}; rows.forEach((r) => [].concat(get(r)).forEach((v) => { c[v] = (c[v] || 0) + 1; })); return Object.keys(c).sort((a, b) => c[b] - c[a] || (a < b ? -1 : 1)); };
const CATS = count((r) => r.cat), CHAINS = count((r) => r.chains).slice(0, 40);
const opts = (list, cur, first) => '<option value="">' + first + '</option>' + list.map((v) => '<option' + (v === cur ? ' selected' : '') + ' value="' + esc(v) + '">' + esc(v) + '</option>').join('');
const seg = (k, list) => '<span class="seg" data-k="' + k + '">' + list.map((l) => '<button data-v="' + l[0] + '" class="' + (S[k] === l[0] ? 'on' : '') + '">' + l[1] + '</button>').join('') + '</span>';
function tabs() {
  return '<div class="tabs">' + [['board', 'No token yet · ' + N], ['trading', 'Token trades · ' + R.peers.length], ['assume', 'Assumptions']].map((t) => '<button data-view="' + t[0] + '" class="' + (S.view === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') +
    '<span class="rule">' + vtag('FARM') + ' net beats a ' + od(A.tbill) + ' T-bill on the same money and pays ≥ $' + A.floor_h + '/h · ' + vtag('MARGINAL') + ' net > 0 · ' + vtag('SKIP') + ' fees exceed the expected drop · net = value × drop share × deposit ÷ (TVL + deposit) × odds − fees</span></div>';
}
function board() {
  const vc = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  rows.forEach((r) => { vc[r.s.verdict]++; });
  app.innerHTML = kpis() + formula() + ledger() + evidence() + '<section class="panel">' + tabs() +
    '<div class="ctl">' + seg('vd', [['all', 'All ' + N], ['FARM', 'Farm ' + vc.FARM], ['MARGINAL', 'Marginal ' + vc.MARGINAL], ['SKIP', 'Skip ' + vc.SKIP]]) + seg('lane', [['all', 'All lanes'], ['watchlist', 'Watchlist'], ['early', 'Early'], ['related', 'Related']]) +
    '<label>Deposit <select id="dep"><option value="0">plan size, ~0.02% of TVL</option>' + A.deposits.map((d) => '<option value="' + d + '"' + (S.dep === d ? ' selected' : '') + '>' + usd(d) + '</option>').join('') + '</select></label>' +
    '<label>Drop share <input type="range" id="sh" min="1" max="20" step="0.5" value="' + S.sh + '"><b id="shv">' + S.sh + '%</b></label>' +
    '<label>Horizon <input type="range" id="wk" min="0" max="26" step="1" value="' + S.wk + '"><b id="wkv">' + (S.wk ? S.wk + ' wk' : 'plan') + '</b></label></div>' +
    '<div class="ctl"><input type="search" id="q" placeholder="Search name, category, chain" value="' + esc(S.q) + '"><select id="cat">' + opts(CATS, S.cat, 'All categories') + '</select><select id="chain">' + opts(CHAINS, S.chain, 'All chains') + '</select>' +
    '<button id="reset">Reset</button><button id="csv">CSV</button><span class="note" id="note"></span></div>' +
    '<table class="board"><thead><tr>' + COLS.map((c) => { const on = S.sort === c[0], l = c[1].split('<small>'); return '<th data-k="' + c[0] + '" class="' + c[2] + (on ? ' on' : '') + '">' + l[0] + (on ? (S.dir > 0 ? ' ↑' : ' ↓') : '') + (l[1] ? '<small>' + l[1] : '') + '</th>'; }).join('') +
    '</tr></thead><tbody id="rows"></tbody></table></section>';
  body();
  bind();
}
function body() {
  const list = filtered(), name = S.sort === 'rank' ? 'rank' : COLS.filter((c) => c[0] === S.sort)[0][1].split('<')[0].toLowerCase();
  let sum = 0;
  list.forEach((r) => { sum += r.v; });
  document.getElementById('rows').innerHTML = list.length ? list.map(rowHtml).join('') : '<tr><td colspan="9" class="empty">No protocol matches these filters.</td></tr>';
  const f = [S.vd !== 'all' && S.vd + ' verdict', S.lane !== 'all' && LANE[S.lane] + ' lane', S.cat, S.chain, S.q && '“' + esc(S.q) + '”'].filter(Boolean);
  document.getElementById('note').innerHTML = (f.length ? 'Filtered to <b>' + f.map(esc).join(' · ') + '</b> · ' : '') + 'sorted by <b>' + name + (S.dir > 0 ? ', low to high' : ', high to low') + '</b> · <b>' + list.length + '</b> of ' + N + ' rows · ' + usd(sum) + ' implied';
}
function bind() {
  const g = (id) => document.getElementById(id), set = (k, v, all) => { S[k] = v; writeHash(); if (all) { rescore(); board(); } else body(); };
  g('q').addEventListener('input', (e) => set('q', e.target.value.trim()));
  ['cat', 'chain'].forEach((k) => g(k).addEventListener('change', (e) => set(k, e.target.value)));
  g('dep').addEventListener('change', (e) => set('dep', +e.target.value, 1));
  g('sh').addEventListener('input', (e) => { g('shv').textContent = e.target.value + '%'; });
  g('wk').addEventListener('input', (e) => { g('wkv').textContent = +e.target.value ? e.target.value + ' wk' : 'plan'; });
  ['sh', 'wk'].forEach((k) => g(k).addEventListener('change', (e) => set(k, +e.target.value, 1)));
  g('reset').addEventListener('click', () => { location.hash = ''; });
  g('csv').addEventListener('click', csv);
  app.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { S[b.parentNode.dataset.k] = b.dataset.v; writeHash(); board(); }));
  app.querySelectorAll('table.board th').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'rank' || k === 'name' ? 1 : -1; }
    writeHash(); board();
  }));
  g('rows').addEventListener('click', (e) => { const t = e.target.closest('tr[data-slug]'); if (t) location.hash = 'p=' + encodeURIComponent(t.dataset.slug) + '&' + location.hash.slice(1); });
  bindTabs();
}
function csv() {
  const head = 'rank,slug,name,lane,category,tvl_usd,change_7d,tokenless_days,implied_value_usd,p25,p75,p10,p90,odds,verdict,deposit,net_usd,net_per_hour';
  const t = [head].concat(filtered().map((r) => [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', r.lane, '"' + r.cat + '"', r.tvl, r.c7, r.age, r.v, r.lo, r.hi, r.lo80, r.hi80, r.odds, r.s.verdict, r.s.dep, r.s.net, r.s.ph].join(','))).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' }));
  a.download = 'token-radar-' + D.as_of + '.csv';
  a.click();
}
const bindTabs = () => app.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { S.view = b.dataset.view; writeHash(); render(); }));

// == tokens that trade: the value fit's own test set
function trading() {
  const list = R.peers.map((p, i) => ({ p, e: VF.ea[i] })).sort((a, b) => b.p.mcap - a.p.mcap);
  app.innerHTML = '<section class="panel">' + tabs() + '<p class="lead">Not ranked: these tokens trade, so they price the multiple. The held-out column is what the model gave each one with that token left out of the fit.</p>' +
    '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">cap / TVL</th><th class="n">held-out model</th><th class="n">miss</th></tr></thead><tbody>' +
    list.map(({ p, e }) => '<tr><td><span class="pname">' + esc(p.name) + '</span><span class="tag peer">' + esc(p.sym || 'token') + '</span></td><td>' + esc(p.cat) + '</td><td class="n">' + usd(p.tvl) + '</td><td class="n">' + usd(p.mcap) + '</td><td class="n">' + xf(p.mcap / p.tvl, 3) + '</td><td class="n">' + xf(Math.exp(M.lm(p) - e), 3) + '</td><td class="n ' + (Math.abs(e) <= Math.log(3) ? 'up' : 'down') + '">' + xf(Math.exp(Math.abs(e)), 1) + '</td></tr>').join('') + '</tbody></table></section>';
  bindTabs();
}

// == stated assumptions
function assume() {
  const chains = Object.keys(D.gas).sort((a, b) => D.gas[b][0] - D.gas[a][0] || (a < b ? -1 : 1)), ex = rows[0].plan.exit_pct;
  const list = [['Drop share', (A.share * 100) + '% of implied value to depositors, pro rata to deposit ÷ (TVL + deposit)'],
    ['T-bill', (A.tbill * 100) + '% a year on the deposit over the horizon'], ['Hourly floor', '$' + A.floor_h + ' net per hands-on hour for FARM'], ['Plan size', '$1K at under $12.5M TVL, then $2.5K, $5K, $10K, $25K at $125M+'],
    ['Exit rule', 'TVL below today’s × (1 ' + sg(ex / 100, 3) + '): the snapshot’s 5th-percentile week'], ['Related-token haircut', '×' + A.related + ' when a same-name token trades; capped at MARGINAL'],
    ['Priors', 'γ: ' + A.mom_weeks + ' more weeks of the excess growth; δ: ln(odds at ' + A.track_ref / 365 + ' years ÷ day 0); sd ' + A.prior_sd * 100 + '% of the mean']];
  app.innerHTML = '<section class="panel">' + tabs() + '<div class="agrid"><div class="pad"><h3>Model and farm assumptions</h3><table class="mini"><tbody>' + list.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') + '</tbody></table></div>' +
    '<div class="pad"><h3>Gas per chain · an assumption, not snapshot data</h3>' + tbl(['chain', '$ per tx', '$ to fund', 'plans'], chains.map((c) => tr([esc(c), D.gas[c][0], D.gas[c][1], rows.filter((r) => r.plan.chain === c).length])).join('') + tr(['any other chain', D.gas_default[0], D.gas_default[1], ''])) + '</div></div></section>';
  bindTabs();
}

// == one protocol
function detail(slug) {
  const r = rows.filter((q) => q.slug === slug)[0];
  if (!r) { app.innerHTML = '<p class="empty">No protocol ' + esc(slug) + ' on this board. <a href="#">Back to the board</a></p>'; return; }
  const e = r.s, pl = r.plan, f = r.f, st = r.st, b = V.beta, t = r.pr, cg = V.cat.groups[r.cat], fg = V.fam.groups[r.fam], back = location.hash.replace(/^#?p=[^&]*&?/, '#');
  const walk = [['Base multiple', 'e^a, a = ' + sg(b[0]) + ', a token at $100M TVL on one chain'], ['Size curve', 'b·ln(' + usd(r.tvl) + ' / $100M) = ' + sg(b[1]) + ' × ' + sg(t.x[1])], ['Reach', 'c·ln ' + r.nch + ' chain' + (r.nch > 1 ? 's' : '') + ' = ' + sg(b[2]) + ' × ' + t.x[2].toFixed(2)],
    ['Family · ' + esc(r.fam), fg ? fg.n + ' priced peers, shrunk by ' + fg.w.toFixed(2) : 'no priced peer'], ['Category · ' + esc(r.cat), cg ? cg.n + ' peer' + (cg.n > 1 ? 's' : '') + ', mean residual ' + sg(cg.mean) + ' × EB ' + cg.w.toFixed(2) : 'no priced peer: global fit'],
    ['Momentum(7d)', r.c7 === null ? 'no 7-day figure: neutral' : 'γ·tanh((' + sg(r.c7, 1) + '% − ' + R.ctx.med.toFixed(1) + '%)/20) = ' + sg(b[3]) + ' × ' + sg(t.x[3])], ['Track(no token)', r.age === null ? 'no listing date: neutral' : 'δ·(1 − e^(−' + r.age + '/365)) = ' + sg(b[4]) + ' × ' + t.x[4].toFixed(2)], ['Related token', 'a same-name token trades']];
  let prev = r.tvl, w = tr(['TVL<span class="why">DefiLlama, ' + esc(D.as_of) + '</span>', '', '<b>' + usd(r.tvl) + '</b>', '']);
  walk.forEach((x, i) => {
    if (i === 7 && f[7] === 1) return;
    w += tr(['× ' + x[0] + '<span class="why">' + x[1] + '</span>', xf(f[i], 3), usd(st[i]), '<span class="' + (st[i] >= prev ? 'up' : 'down') + '">' + (Math.abs(st[i] - prev) < 1 ? '–' : sg(st[i] - prev, 0).slice(0, 1) + usd(Math.abs(st[i] - prev))) + '</span>'], i > 4 ? 'key' : '');
    if (i === 4) w += tr(['= TVL × fitted multiple', xf(r.mult, 4), usd(st[4]), ''], 'mid');
    prev = st[i];
  });
  w += tr(['= Implied value<span class="why">P25–P75 ' + usd(r.lo) + '–' + usd(r.hi) + ' · P10–P90 ' + usd(r.lo80) + '–' + usd(r.hi80) + '</span>', '', '<b>$' + r.v.toLocaleString('en-US') + '</b>', ''], 'total');
  const near = R.peers.map((p, i) => ({ p, i, d: Math.abs(Math.log(p.tvl / r.tvl)) + (p.cat === r.cat ? 0 : p.fam === r.fam ? 0.8 : 2) })).sort((a, b) => a.d - b.d || a.i - b.i).slice(0, 7);
  const deps = [...new Set([1000, 5000, e.dep, 25000])].sort((a, b) => a - b), shs = [S.sh / 2, S.sh, S.sh * 2];
  const grid = tbl(['share'].concat(deps.map((d) => (d === e.dep ? 'plan ' : '') + usd(d))), shs.map((s) => tr([s + '%'].concat(deps.map((d) => { const n = M.econ(r, { share: s / 100, dep: d, wk: S.wk }).net; return '<span class="' + (n > 0 ? 'up' : 'down') + (s === S.sh && d === e.dep ? ' pick' : '') + '">' + usd(n) + '</span>'; })))).join(''), 'grid');
  const bench = [['Same ' + usd(e.dep) + ' in a ' + od(A.tbill) + ' T-bill, ' + e.wk + ' wk', usd(e.bill)], ['Drop if a token launches (odds not applied)', usd(e.drop)], ['Fees covered above a drop share of', (e.be_share * 100).toFixed(2) + '%'],
    ['Fees covered above token odds of', e.be_odds >= 1 ? 'never' : od(e.be_odds)], ['Exit if TVL prints below (' + pl.exit_pct.toFixed(1) + '% in a week)', usd(pl.exit_tvl)]];
  const ob = R.odds.b, od2 = R.odds.d, xo = M.xo(r), nd = xo.length, fi = od2.fams.indexOf(r.fam), ci = od2.cats.indexOf(r.cat);
  const of = fi < 0 ? 0 : ob[nd + fi], oc = ci < 0 ? 0 : ob[nd + od2.fams.length + ci], lg = xo.reduce((a, v, j) => a + v * ob[j], of + oc);
  const stat = (k, v, c) => '<div><span>' + k + '</span><b class="' + (c || '') + '">' + v + '</b></div>';
  app.innerHTML = '<a class="back" href="' + back + '">← Board</a> <span class="dim">/ ' + esc(r.name) + '</span>' +
    '<div class="dtop"><section class="panel pad"><div class="kick">#' + r.rank + ' of ' + N + ' by implied value · ' + esc(r.cat) + ' · ' + esc(r.fam) + '</div><h1>' + esc(r.name) + tag(r.lane) + vtag(e.verdict) + '</h1>' +
    '<div class="facts">' + stat('TVL', usd(r.tvl)) + stat('7-day change', pct(r.c7)) + stat('Listed since', esc(r.listed || 'n/a')) + stat('No-token age', age(r.age)) + stat('Chains', r.nch + ' · ' + esc(r.chains.slice(0, 3).join(', '))) + '</div>' +
    (r.rel ? '<p class="note-rel">Related token: ' + esc(r.rel) + '. Kept at ×' + A.related + ', capped at MARGINAL.</p>' : '') + '</section>' +
    '<section class="panel pad big"><div class="kick">Implied value · a model estimate</div><b class="val">$' + r.v.toLocaleString('en-US') + '</b><div class="facts">' + stat('P25–P75', usd(r.lo) + '–' + usd(r.hi)) + stat('P10–P90', usd(r.lo80) + '–' + usd(r.hi80)) + stat('Token odds', od(r.odds)) + stat('Odds × value', usd(r.ev)) + '</div>' +
    '<p class="check">' + ok(D.rows.some((x) => x.slug === r.slug && x.v === r.v)) + ' Recomputed in this browser: equals board.json. DefiLlama records no token for it, which is not proof it has none.</p></section></div>' +
    '<div class="dgrid"><div><section class="panel pad"><h3>How the figure is made · one term a line</h3>' + tbl(['term', 'factor', 'value after', 'adds'], w, 'walk') + '</section>' +
    '<section class="panel pad"><h3>Nearest priced peers · their tokens trade</h3>' + tbl(['token', 'category', 'TVL', 'market cap', 'cap / TVL', 'held-out model'], near.map(({ p, i }) => tr([esc(p.name) + ' <span class="dim">' + esc(p.sym || '') + '</span>', esc(p.cat), usd(p.tvl), usd(p.mcap), xf(p.mcap / p.tvl, 3), xf(Math.exp(M.lm(p) - VF.ea[i]), 3)])).join('')) +
    '<p>Held-out model: the multiple the fit gave each token with that token left out. This row’s multiple is ' + xf(r.mult, 3) + ' before momentum and track.</p></section>' +
    '<section class="panel pad"><h3>Token odds · term by term<small>ridge logistic, λ ' + R.best.lambda + '</small></h3>' + tbl(['term', 'input', 'adds to logit'], M.OTERMS.map((n, j) => tr([n, xo[j].toFixed(2), sg(ob[j] * xo[j])])).join('') +
    tr(['family · ' + esc(r.fam), '', sg(of)]) + tr(['category · ' + esc(r.cat), '', sg(oc)]) + tr(['= logit → token odds', sg(lg), od(r.odds)], 'total')) + '<p>The peers’ record, not a forecast: how often a protocol like this records a token. Years listed is the same no-token clock the track term reads.</p></section></div>' +
    '<div><section class="panel pad"><h3>Farm verdict ' + vtag(e.verdict) + '<small>' + usd(e.dep) + ' deposit · ' + S.sh + '% drop share · ' + e.wk + ' weeks</small></h3><p class="verdict">' + e.verdict + ': ' + esc(e.why) + '. A ' + usd(e.dep) + ' deposit is ' + (e.slice * 1e6).toFixed(1) + ' ppm of TVL; if a token launches its slice of ' + S.sh + '% of ' + usd(r.v) + ' is ' + usd(e.drop) + ', × ' + od(r.odds) + ' odds = ' + usd(e.ev) + ' expected.</p>' +
    '<div class="stats">' + stat('At risk', usd(e.dep)) + stat('Fees, ' + e.wk + ' wk', usd(e.fees)) + stat('Expected drop', usd(e.ev)) + stat('Net of fees', usd(e.net), e.net > 0 ? 'up' : 'down') + stat('Hands-on', e.hours.toFixed(1) + ' h') + stat('Net per hour', usd(e.ph), e.ph > 0 ? 'up' : 'down') + '</div>' +
    '<div class="vgrid"><div><h4>Net by drop share × deposit</h4>' + grid + '</div><div><h4>Benchmarks</h4>' + tbl(['', ''], bench.map((x) => tr(x)).join(''), 'bench') + '</div></div></section>' +
    '<section class="panel pad"><h3>Farm plan · ' + pl.steps.length + ' steps<small>cost and time at the plan’s ' + usd(pl.capital) + ' deposit and ' + pl.weeks + ' weeks on ' + esc(pl.chain) + '</small></h3><ol class="plan">' +
    pl.steps.map((s) => '<li><span class="lbl">' + esc(s.step) + '</span>' + esc(s.action) + '<span class="cc"><i>COST</i>' + (s.capital ? usd(s.capital) + ' deposit + ' : '') + usd(s.fees) + (s.txs ? ' · ' + s.txs + ' tx' : '') + '</span><span class="cc t"><i>TIME</i>' + s.minutes + ' min · ' + esc(s.span) + '</span></li>').join('') +
    '</ol><p class="tot">Total: ' + pl.txs + ' transactions, ' + usd(pl.fees_total) + ' gas and fees, ' + (pl.hands_on_minutes / 60).toFixed(1) + ' h hands-on over ' + pl.weeks + ' weeks.</p></section></div></div>';
  window.scrollTo(0, 0);
}

function render() {
  readHash();
  rescore();
  document.body.classList.toggle('is-detail', !!S.p);
  if (S.p) detail(S.p);
  else if (S.view === 'trading') trading();
  else if (S.view === 'assume') assume();
  else board();
}
window.addEventListener('hashchange', render);
render();
})();

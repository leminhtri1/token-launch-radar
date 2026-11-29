// Local gate check for the token radar (RULES.txt "The gate"), standard library only.
//
//   node tools/validate.mjs --input <snapshot.json> [--out out]
//
// Runs main.ts twice (into <out>-a and <out>-b), requires byte-identical outputs, then checks the
// seven gate rows on <out>-a plus this entry's own stricter targets (dashboard source under 60 KB, the
// page's refit replayed in Node and equal to board.json, the ledger summing to the snapshot, the page's check
// chips equal to board figures, held-out ladders beating their baselines, a noise control both ladders reject, rank
// ranges from the seeded refits, panel function tags that name real functions, honest band coverage, every value term
// moving some row and none called dropped, dollar steps that land on the implied value, 6-12 farm steps,
// screenshots under 350 KB). Exits 1 on any failure.

import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildDossier } from '../vendor/makefun-board.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const input = opt('input', '/input/snapshot.json');
const outBase = opt('out', join(root, 'out'));

const results = [];
const check = (row, ok, detail = '') => { results.push({ row, ok, detail }); };

// ------------------------------------------------------------ two runs, identical bytes
const outs = [`${outBase}-a`, `${outBase}-b`];
for (const o of outs) {
  rmSync(o, { recursive: true, force: true });
  mkdirSync(o, { recursive: true });
  execFileSync(process.execPath, [join(root, 'main.ts'), '--input', input], { env: { ...process.env, MAKEFUN_OUTPUT_DIR: o }, stdio: ['ignore', 'ignore', 'inherit'] });
}
function walk(dir, base = '') {
  const files = [];
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    const rel = base ? `${base}/${n}` : n;
    if (lstatSync(p).isDirectory()) files.push(...walk(p, rel));
    else files.push(rel);
  }
  return files;
}
{
  const [a, b] = outs.map((o) => walk(o));
  const diff = a.length !== b.length ? ['file lists differ'] : a.filter((f, i) => f !== b[i] || !readFileSync(join(outs[0], f)).equals(readFileSync(join(outs[1], f))));
  check('deterministic', diff.length === 0, diff.length ? `differs: ${diff.slice(0, 5).join(', ')}` : `${a.length} files identical across two runs`);
}
const out = outs[0];
const snap = JSON.parse(readFileSync(input, 'utf8'));

// ------------------------------------------------------------ dashboard_files
{
  const dir = join(out, 'dashboard');
  const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
  const files = existsSync(dir) ? walk(dir) : [];
  let bytes = 0;
  let bad = null;
  for (const f of files) {
    const parts = f.split('/');
    if (parts.some((p) => !NAME.test(p))) bad ??= `${f}: bad name`;
    if (!lstatSync(join(dir, f)).isFile()) bad ??= `${f}: not a regular file`;
    const text = readFileSync(join(dir, f), 'utf8');
    bytes += Buffer.byteLength(text);
    const ext = f.slice(f.lastIndexOf('.') + 1);
    if (ext === 'css' && /https?:\/\//i.test(text)) bad ??= `${f}: URL in CSS`;
    if (ext === 'html') {
      for (const m of text.matchAll(/\s[\w:-]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g)) if (/https?:\/\//i.test(m[1])) bad ??= `${f}: URL in attribute ${m[0].trim().slice(0, 60)}`;
      for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) if (/https?:\/\//i.test(m[1])) bad ??= `${f}: URL in <style>`;
    }
    if (ext === 'js' || ext === 'mjs' || ext === 'html') {
      const spec = /(?:\bimport\s*(?:[\w*{}\s,]+from\s*)?|\bexport\s*[\w*{}\s,]*from\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)["'`](https?:\/\/[^"'`]*)/g;
      const m = spec.exec(text);
      if (m) bad ??= `${f}: network import ${m[1]}`;
    }
  }
  const has = (re) => files.some((f) => re.test(f));
  const ok = files.includes('index.html') && has(/\.css$/) && has(/\.js$/) && files.length <= 400 && bytes <= 4 * 1024 * 1024 && bad === null;
  check('dashboard_files', ok, bad ?? `${files.length} files, ${bytes} bytes`);
  check('target: dashboard source < 60 KB', bytes < 60 * 1024, `${bytes} bytes`);
}

// ------------------------------------------------------------ board_file, sorted_by_value, coverage, farm_steps
const boardText = readFileSync(join(out, 'board.json'));
let rows = [];
{
  let ok = boardText.length <= 8 * 1024 * 1024;
  let detail = `${boardText.length} bytes`;
  try {
    const j = JSON.parse(boardText.toString('utf8'));
    rows = Array.isArray(j) ? j : j.rows;
    if (!Array.isArray(rows)) throw new Error('rows is not an array');
  } catch (e) { ok = false; detail = String(e); rows = []; }
  const known = new Set(snap.protocols.map((p) => p.slug));
  const seen = new Set();
  const invented = [];
  for (const r of rows) {
    if (typeof r.slug !== 'string' || r.slug.length < 1 || r.slug.length > 128 || /\s/.test(r.slug) || seen.has(r.slug)) { ok = false; detail = `bad or repeated slug ${r.slug}`; }
    if (!known.has(r.slug)) invented.push(r.slug);
    seen.add(r.slug);
    if (typeof r.name !== 'string' || r.name.trim() === '') { ok = false; detail = `${r.slug}: empty name`; }
    if (!Number.isSafeInteger(r.rank) || r.rank < 1) { ok = false; detail = `${r.slug}: rank ${r.rank}`; }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) { ok = false; detail = `${r.slug}: value ${r.implied_value_usd}`; }
    if (!Array.isArray(r.farm_steps)) { ok = false; detail = `${r.slug}: no farm_steps`; }
  }
  if (invented.length) { ok = false; detail = `invented slugs: ${invented.slice(0, 3).join(', ')}`; }
  if (rows.length < 100 || rows.length > 4000) { ok = false; detail = `${rows.length} rows`; }
  check('board_file', ok, ok ? `${rows.length} rows, ${detail}` : detail);

  const byRank = [...rows].sort((a, b) => a.rank - b.rank);
  let sorted = byRank.every((r, i) => r.rank === i + 1);
  let sd = sorted ? 'ranks 1..N' : 'ranks are not exactly 1..N';
  for (let i = 1; sorted && i < byRank.length; i++) if (byRank[i].implied_value_usd > byRank[i - 1].implied_value_usd) { sorted = false; sd = `rank ${i + 1} worth more than rank ${i}`; }
  if (rows.length >= 2 && new Set(rows.map((r) => r.implied_value_usd)).size === 1) { sorted = false; sd = 'all values equal'; }
  check('sorted_by_value', sorted, `${sd}; ${new Set(rows.map((r) => r.implied_value_usd)).size} distinct values`);

  const missing = snap.watchlist.filter((w) => !seen.has(w));
  check('coverage', missing.length === 0, missing.length ? `missing ${missing.join(', ')}` : `${snap.watchlist.length}/${snap.watchlist.length} watchlist slugs`);
  check('target: >= 60 rows outside the watchlist', rows.filter((r) => !snap.watchlist.includes(r.slug)).length >= 60, `${rows.length - snap.watchlist.length} outside`);

  let fs = true, fd = '', minS = 99, maxS = 0, minL = 1e9, maxL = 0;
  for (const r of rows) {
    const st = r.farm_steps ?? [];
    minS = Math.min(minS, st.length); maxS = Math.max(maxS, st.length);
    if (st.length < 3 || st.length > 12) { fs = false; fd = `${r.slug}: ${st.length} steps`; }
    for (const t of st) {
      const n = typeof t === 'string' ? t.trim().length : -1;
      minL = Math.min(minL, n); maxL = Math.max(maxL, n);
      if (n < 20 || n > 600) { fs = false; fd = `${r.slug}: step of ${n} chars`; }
    }
  }
  check('farm_steps', fs, fd || `${minS}-${maxS} steps a row, ${minL}-${maxL} chars a step`);
  check('target: 6-12 farm steps, setup to records', minS >= 6 && maxS <= 12 && rows.every((r) => r.farm_steps.some((t) => /Setup:/.test(t)) && r.farm_steps.some((t) => /Record:/.test(t))), `${minS}-${maxS}`);
  const says = rows.flatMap((r) => r.farm_steps).filter((t) => /\bhas no token\b|\bhas none\b/i.test(t));
  check('target: says "records no token", never "has none"', says.length === 0, says[0] ?? 'ok');
}

// ------------------------------------------------------------ the page's own refit, replayed in Node
// Loads data.js and dashboard/model.js in a sandbox exactly as index.html does, rebuilds the inputs the way
// app.js does, and requires the refit, the ledger and the page's check chips to equal board.json.
{
  const ctx = { window: {}, Date, Math, isFinite };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(out, 'data.js'), 'utf8'), ctx);
  vm.runInContext(readFileSync(join(out, 'dashboard', 'model.js'), 'utf8'), ctx);
  const D = ctx.window.RADAR;
  const M = ctx.RadarModel;
  const board = JSON.parse(boardText.toString('utf8'));
  const fam = {};
  for (const [f, cats] of Object.entries(D.families)) for (const c of cats) fam[c] = f;
  const K10 = ['slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol'];
  const all = D.all.map((a) => Object.fromEntries(K10.map((k, i) => [k, a[i]])));
  const same = all.length === snap.protocols.length && all.every((p, i) => K10.every((k) => JSON.stringify(p[k]) === JSON.stringify(snap.protocols[i][k])));
  check('target: data.js carries the snapshot protocols as they are', same, `${all.length} of ${snap.protocols.length}`);
  const plans = Object.fromEntries(D.rows.map((r) => [r.slug, r.plan]));
  const R = M.build({ all, watch: D.watchlist, as_of: D.as_of, fam, plans });
  const byslug = new Map(rows.map((r) => [r.slug, r]));
  const bad = R.rows.filter((m) => {
    const b = byslug.get(m.slug);
    return !b || b.rank !== m.rank || m.v !== b.implied_value_usd || m.lo !== b.implied_p25_usd || m.hi !== b.implied_p75_usd || m.lo80 !== b.implied_p10_usd || m.hi80 !== b.implied_p90_usd ||
      m.odds !== b.peer_token_odds || m.ev !== b.expected_value_usd || m.e.verdict !== b.verdict || m.e.net !== b.farm.net_usd;
  });
  check('target: page refit equals board.json', bad.length === 0 && R.rows.length === rows.length, bad.length ? `${bad.length} rows differ, first ${bad[0].slug}` : `${R.rows.length}/${rows.length} rows (rank, value, P25-P75, P10-P90, odds, EV, verdict, net)`);

  // the ledger: every snapshot protocol in exactly one group, the ranked groups are the board
  const L = R.L;
  const gsum = Object.values(L.count).reduce((a, n) => a + n, 0);
  const ranked = new Set(snap.protocols.filter((p, i) => ['watchlist', 'early', 'related'].includes(L.group[i])).map((p) => p.slug));
  const boardLedger = Object.fromEntries(board.ledger.groups.map((g) => [g.group, g.count]));
  const ledgerOk = gsum === snap.protocols.length && L.group.length === snap.protocols.length && M.GROUPS.length === board.ledger.groups.length &&
    M.GROUPS.every(([k]) => boardLedger[k] === L.count[k]) && ranked.size === rows.length && rows.every((r) => ranked.has(r.slug)) && L.count.watchlist === snap.watchlist.length;
  check('target: ledger groups sum to the snapshot', ledgerOk, `${M.GROUPS.map(([k]) => `${k} ${L.count[k]}`).join(', ')} = ${gsum} of ${snap.protocols.length}`);

  // the page's check chips, computed by model.js audit() exactly as app.js calls it, against board.json's own figures
  const AU = M.audit(R, D.rows, D.watchlist);
  const total = rows.reduce((a, r) => a + r.implied_value_usd, 0);
  const chipsOk = AU.same === rows.length && AU.n === rows.length && AU.order && AU.total === total && AU.board_total === total && AU.watch === snap.watchlist.length &&
    AU.watch_n === snap.watchlist.length && AU.ledger === snap.protocols.length && AU.protocols === snap.protocols.length && board.summary.total_implied_usd === total;
  check('target: check-chip numbers equal board figures', chipsOk, `rows ${AU.same}/${AU.n}, total $${AU.total} vs board $${total}, watchlist ${AU.watch}/${AU.watch_n}, ledger ${AU.ledger}/${snap.protocols.length}`);

  // out-of-sample evidence: the full model beats the flat multiple and the odds beat the base rate in both tests
  // the last row of each ladder is the noise control; the full model is the row before it
  const vl = R.vl, full = vl[vl.length - 2], vn = vl[vl.length - 1], ol = R.ol, of = ol[ol.length - 2], on = ol[ol.length - 1];
  check('target: value beats the flat multiple held-out twice', full.loo < 0.8 * vl[0].loo && full.wf < 0.8 * vl[0].wf, `leave-one-out x${full.loo} vs x${vl[0].loo}; walk-forward x${full.wf} vs x${vl[0].wf}`);
  check('target: odds beat the base rate held-out twice', of.cv < ol[0].cv && of.wf < ol[0].wf, `Brier 5-fold ${of.cv} vs ${ol[0].cv}; walk-forward ${of.wf} vs ${ol[0].wf}`);
  // noise control: a slug-hash column added on top of the full model, scored by both tests, must not be kept
  const nterm = '+ control: noise (must fail)', evn = board.evidence.value_ladder.at(-1), evo = board.evidence.odds_ladder.at(-1);
  const keptV = vn.loo < full.loo && vn.wf < full.wf, keptO = on.cv < of.cv && on.wf < of.wf;
  const hashed = snap.protocols.slice(0, 50).map((p) => M.noise(p)), spread = Math.max(...hashed) - Math.min(...hashed);
  check('target: noise control is scored and not kept', vn.term === nterm && on.term === nterm && vn.key === 'noise' && !keptV && !keptO && vn.earns === false && on.kept === false &&
    evn.term === nterm && evn.kept === false && evo.term === nterm && evo.kept === false && spread > 1 && M.noise(snap.protocols[0]) === M.noise({ ...snap.protocols[0] }),
    `value x${vn.loo} / x${vn.wf} vs full x${full.loo} / x${full.wf}; odds ${on.cv} / ${on.wf} vs ${of.cv} / ${of.wf}`);
  // rank range: P10-P90 of each row's rank over the seeded bootstrap refits, equal in board.json and the page refit
  const N = rows.length, rrBad = R.rows.filter((m) => {
    const b = byslug.get(m.slug);
    return !b || !Array.isArray(m.rr) || b.rank_p10 !== m.rr[0] || b.rank_p90 !== m.rr[1] || !Number.isInteger(b.rank_p10) || !Number.isInteger(b.rank_p90) || b.rank_p10 < 1 || b.rank_p90 > N || b.rank_p10 > b.rank_p90;
  });
  const inside = rows.filter((r) => r.rank >= r.rank_p10 && r.rank <= r.rank_p90).length, widths = rows.map((r) => r.rank_p90 - r.rank_p10).sort((a, b) => a - b);
  check('target: rank ranges from the seeded refits', rrBad.length === 0 && board.evidence.rank_range.refits === M.A.boots && M.A.boots >= 100 && inside >= 0.9 * N && widths.at(-1) > 0,
    rrBad.length ? `${rrBad[0].slug} differs` : `${M.A.boots} refits; ${inside}/${N} ranks inside their P10-P90; width min ${widths[0]}, median ${widths[N >> 1]}, max ${widths.at(-1)}`);
  const cov = R.cover;
  check('target: printed bands cover within 15 points of stated', [cov.loo, cov.wf].every((c) => Math.abs(c[0] - 0.5) <= 0.15 && Math.abs(c[1] - 0.8) <= 0.15),
    `P25-P75 ${cov.loo[0]} / ${cov.wf[0]} (stated 0.5); P10-P90 ${cov.loo[1]} / ${cov.wf[1]} (stated 0.8)`);
  const ev = board.evidence;
  check('target: board.json evidence equals the refit', JSON.stringify(ev.value_ladder.map((v) => [v.loo_typical_miss, v.walk_forward_typical_miss])) === JSON.stringify(vl.map((v) => [v.loo, v.wf])) &&
    JSON.stringify(ev.odds_ladder.map((o) => [o.brier_5fold, o.brier_walk_forward])) === JSON.stringify(ol.map((o) => [o.cv, o.wf])), `${vl.length} value rows, ${ol.length} odds rows`);

  const noVerdict = rows.filter((r) => !['FARM', 'MARGINAL', 'SKIP'].includes(r.verdict) || !r.farm_steps.some((t) => t.startsWith(`Verdict: ${r.verdict}`)) || !(r.farm.gas_and_fees_usd > 0) || !(r.farm.hands_on_hours > 0) || !(r.farm.tbill_usd > 0));
  check('target: every row has a costed verdict', noVerdict.length === 0, noVerdict.length ? `${noVerdict[0].slug}` : `${rows.length} rows with fees, hours, T-bill and verdict`);
  const recheck = R.rows.filter((r) => { const e = r.e; return Math.abs(e.net - (r.v * e.share * e.dep / (r.tvl + e.dep) * r.odds - e.fees)) > 1e-3; });
  check('target: net = value x share x deposit/(TVL+deposit) x odds - fees', recheck.length === 0, recheck.length ? recheck[0].slug : `${R.rows.length} rows`);
  // every value term moves some row's value, and nothing on the page or the board calls a term dropped
  const NAMES = ['base multiple', 'size', 'reach', 'family', 'category', 'momentum(7d)', 'track(days with no token)'];
  const moved = NAMES.map((n, k) => R.rows.filter((r) => Math.abs(r.f[k] - 1) >= 0.01).length);
  const still = NAMES.filter((n, k) => moved[k] === 0);
  const dash = readdirSync(join(out, 'dashboard')).map((f) => readFileSync(join(out, 'dashboard', f), 'utf8')).join('\n');
  const dropped = /\bdropped\b/i.test(dash) || /\bdropped\b/i.test(boardText.toString('utf8'));
  check('target: every value term non-neutral, none dropped', still.length === 0 && !dropped && R.value.beta.every((b) => Math.abs(b) > 0.01),
    still.length ? `neutral on every row: ${still.join(', ')}` : dropped ? 'the word "dropped" appears' : NAMES.map((n, k) => `${n.split('(')[0]} ${moved[k]}`).join(', '));
  const walk = rows.filter((r) => !Array.isArray(r.value_steps) || r.value_steps.length !== 8 || r.value_steps[7].usd !== r.implied_value_usd);
  check('target: value_steps walk TVL to the implied value', walk.length === 0, walk.length ? `${walk[0].slug}` : `${rows.length} rows, 8 steps each, last = implied_value_usd`);
  const src = ['app.js', 'model.js'].map((f) => readFileSync(join(out, 'dashboard', f), 'utf8')).join('\n');
  const named = rows.filter((r) => r.name.length > 4 && src.includes(r.name));
  check('target: no protocol named in the page code', named.length === 0, named.length ? named.slice(0, 3).map((r) => r.name).join(', ') : 'none');
  // function tags: every fn('x') chip on a panel names a function defined in the page code or lib/model.ts
  const lib = readFileSync(join(root, 'lib', 'model.ts'), 'utf8'), defs = src + '\n' + lib;
  const tags = [...new Set([...src.matchAll(/\bfn\('(\w+)'\)/g)].map((m) => m[1]))];
  const undef = tags.filter((n) => !new RegExp(`(function\\s+${n}\\s*\\(|\\b(const|let)\\s+${n}\\s*=)`).test(defs));
  check('target: function tags name real functions', tags.length >= 10 && undef.length === 0, undef.length ? `not defined: ${undef.join(', ')}` : `${tags.length} tags: ${tags.join(', ')}`);
}

// ------------------------------------------------------------ screenshots
function imageSize(buf) {
  if (buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const whole = buf.subarray(buf.length - 8, buf.length - 4).toString('latin1') === 'IEND';
    return { kind: 'png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), whole };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { kind: 'jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), whole: buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9 };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
{
  const dir = join(out, 'screenshots');
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => !n.startsWith('.')).sort() : [];
  let ok = names.length >= 3 && names.length <= 4;
  const details = [];
  let big = false;
  for (const n of names) {
    const buf = readFileSync(join(dir, n));
    const im = imageSize(buf);
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(n) || buf.length > 524288 || im === null || !im.whole) { ok = false; details.push(`${n}: bad`); continue; }
    const long = Math.max(im.w, im.h), short = Math.min(im.w, im.h);
    if (long > 1440 || short < 800) ok = false;
    if (buf.length > 350 * 1024) big = true;
    details.push(`${n} ${im.kind} ${im.w}x${im.h} ${Math.round(buf.length / 1024)}KB`);
  }
  check('screenshots', ok, details.join('; ') || 'none');
  check('target: each screenshot <= 350 KB', !big, big ? 'one is over 350 KB' : 'ok');
}

// ------------------------------------------------------------ dossier_matches
{
  const want = Buffer.from(buildDossier(out, { text_max_bytes: 65536 }));
  const got = readFileSync(join(out, 'dossier.json'));
  check('dossier_matches', want.equals(got) && got.length <= 1.5 * 1024 * 1024, `${got.length} bytes${want.equals(got) ? '' : ', differs from buildDossier'}`);
  const text = JSON.parse(got.toString('utf8'));
  const flat = JSON.stringify(text);
  const cut = /\[Cut at \d+ bytes|lines not shown\.\]/.test(flat);
  check('target: dossier shows every source file whole', !cut, cut ? 'the dossier text is cut' : `${Buffer.byteLength(text.text ?? '')} text bytes, no cut line`);
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  process.stdout.write(`${r.ok ? 'PASS' : 'FAIL'}  ${r.row.padEnd(48)} ${r.detail}\n`);
}
process.stdout.write(failed ? `\n${failed} check(s) failed\n` : '\nall checks pass\n');
process.exit(failed ? 1 : 0);

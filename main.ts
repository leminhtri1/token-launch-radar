// Token launch radar (Node 22, standard library only, no network).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), runs the model (dashboard/model.js
// through lib/model.ts), and writes into the output directory (/output, or MAKEFUN_OUTPUT_DIR, or --output):
//   board.json    { model, summary, ledger, evidence, rows }   the ranked board the gate reads
//   data.js       window.RADAR = {...}                          the snapshot's protocols + each row's plan
//   dashboard/    copied from this repository
//   screenshots/  copied from this repository
//   dossier.json  buildDossier(out, {text_max_bytes: 65536})    written last, from the files above
// Output is a pure function of the snapshot bytes: no clock, and the bootstrap's PRNG has a fixed seed, so two runs write identical bytes.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAMILIES, GAS, GAS_DEFAULT, MODEL_VERSION, RM, SnapshotError, boardIssue, buildRadar, parseSnapshot, stepStrings, verdictLine } from './lib/model.ts';
import type { Row, Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
function fail(msg: string, code = 1): never {
  process.stderr.write(`token radar: ${msg}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|dir>`, 2);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

let snapshot: Snapshot;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
} catch (err) {
  fail(err instanceof SnapshotError ? err.message : `cannot read ${inputFile}: ${String(err)}`, 2);
}
const R = buildRadar(snapshot);
const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------- board.json

const FACTOR_NAMES = ['base multiple', 'size (ln TVL)', 'reach (ln chains)', 'family effect', 'category effect', 'momentum (7d)', 'track (days with no token)', 'related-token haircut'];
const boardRow = (r: Row) => ({
  rank: r.rank,
  rank_p10: r.rr[0],
  rank_p90: r.rr[1],
  slug: r.slug,
  name: r.name,
  implied_value_usd: r.v,
  implied_p25_usd: r.lo,
  implied_p75_usd: r.hi,
  implied_p10_usd: r.lo80,
  implied_p90_usd: r.hi80,
  token_status: r.lane === 'related' ? 'pre-token (records no token; a related token trades)' : 'pre-token (records no token)',
  lane: r.lane,
  watchlist: r.lane === 'watchlist',
  related_token: r.rel,
  category: r.cat,
  family: r.fam,
  chains: r.chains,
  tvl_usd: r.tvl,
  change_7d: r.c7,
  listed_at: r.listed,
  tokenless_days: r.age,
  log_multiple: r4(r.y),
  value_steps: FACTOR_NAMES.map((factor, i) => ({ factor, x: r4(r.f[i]), usd: Math.round(r.st[i]) })),
  peer_token_odds: r.odds,
  expected_value_usd: r.ev,
  verdict: r.e.verdict,
  verdict_reason: r.e.why,
  farm: {
    chain: r.plan.chain, deposit_usd: r.e.dep, weeks: r.e.wk, drop_share: r.e.share, deposit_slice: r4(r.e.slice * 1e6) / 1e6, drop_usd: r.e.drop,
    expected_drop_usd: r.e.ev, gas_and_fees_usd: r.e.fees, net_usd: r.e.net, hands_on_hours: r.e.hours, net_per_hour_usd: r.e.ph,
    tbill_usd: r.e.bill, exit_below_tvl_usd: r.plan.exit_tvl,
  },
  farm_steps: [...stepStrings(r.plan), verdictLine(r)],
});
const rows = R.rows.map(boardRow);
const issue = boardIssue(rows, snapshot);
if (issue !== null) fail(`the board would fail the gate: ${issue}`);
const silent = rows.filter((r: Row) => !r.farm_steps.some((t: string) => t.includes('records no token')));
if (silent.length > 0) fail(`${silent[0]!.slug}'s plan never says it records no token`);

const verdicts: Record<string, number> = { FARM: 0, MARGINAL: 0, SKIP: 0 };
for (const r of R.rows) verdicts[r.e.verdict]++;
const total = R.rows.reduce((a: number, r: Row) => a + r.v, 0);
if (R.L.total !== snapshot.protocols.length || Object.values(R.L.count as Record<string, number>).reduce((a, n) => a + n, 0) !== R.L.total) fail('the ledger does not hold every protocol once');

const summary = {
  rows: rows.length,
  lanes: { watchlist: R.L.count.watchlist, early: R.L.count.early, related: R.L.count.related },
  verdicts,
  default_scenario: { drop_share: RM.A.share, deposit: 'plan size', weeks: 'plan weeks', tbill: RM.A.tbill, floor_per_hour_usd: RM.A.floor_h },
  watchlist_covered: `${snapshot.watchlist.length}/${snapshot.watchlist.length}`,
  total_implied_usd: total,
  top: rows.slice(0, 5).map((r: Row) => `${r.rank}. ${r.name} ${r.implied_value_usd}`),
};
const ledger = { protocols: R.L.total, groups: RM.GROUPS.map(([k, label]: string[]) => ({ group: k, label, count: R.L.count[k] })) };
const evidence = {
  value_ladder: R.vl.map((v: Row, k: number) => ({ term: v.term, loo_typical_miss: v.loo, walk_forward_typical_miss: v.wf, carried_by: v.key === 'noise' ? 'control: a hash of the slug' : k < 5 ? 'data' : 'stated prior + data', ...(v.key === 'noise' ? { kept: v.earns } : {}) })),
  odds_ladder: R.ol.map((o: Row) => ({ term: o.term, brier_5fold: o.cv, brier_walk_forward: o.wf, called_right_5fold: o.cv_right, called_right_walk_forward: o.wf_right, kept: o.kept })),
  rank_range: { refits: RM.A.boots, resample: 'the priced peers, with replacement, seeded PRNG', quantiles: [0.1, 0.9] },
  band_coverage: { stated: [0.5, 0.8], loo: R.cover.loo.slice(0, 2), walk_forward: R.cover.wf.slice(0, 2), within_3x: { loo: R.cover.loo[2], walk_forward: R.cover.wf[2] } },
  band_log: R.band.map(r4),
};
const fit = R.value;
const modelNote = {
  version: MODEL_VERSION,
  code: 'dashboard/model.js (the page runs the same file and checks every value against this board)',
  value: 'implied value = TVL x fitted multiple x momentum(7d) x track(days with no token); multiple = exp(a + b ln(TVL/$100M) + c ln chains + family + category), fitted on the snapshot protocols whose token trades; momentum = exp(g tanh((change_7d - median)/20)); track = exp(d (1 - e^(-days/365))); g, d under normal priors (g0 = 4 weeks of +20% at the fitted TVL elasticity, d0 = ln odds lift of a 3-year record), sd = half the prior mean',
  odds: 'peer_token_odds = ridge logistic, on every non-CEX snapshot protocol, of whether it records a token',
  control: 'both ladders end with a noise column (a hash of each slug) added to the full model; a term is kept only when both held-out scores fall, and noise is not kept',
  rank_range: 'rank_p10..rank_p90 = the 10th and 90th percentile of each row\'s rank over 200 refits of the value model on seeded bootstrap resamples of the priced peers',
  verdict: 'net = implied value x drop share x deposit/(TVL + deposit) x odds - gas and fees; FARM when net beats a 4% T-bill on the deposit over the weeks and pays >= $25 per hands-on hour; MARGINAL when net > 0; SKIP otherwise; related-token rows capped at MARGINAL',
  fit: { terms: RM.TERMS, beta: fit.beta.map(r4), se: fit.se.map(r4), data_beta: R.data.beta.map(r4), prior: fit.prior.map((p: number[]) => p.map(r4)), elasticity: r4(fit.e), median_7d: r4(R.ctx.med), odds_lambda: R.best.lambda },
  as_of: snapshot.as_of,
  source: snapshot.source,
  note: 'Implied value is this radar\'s claim of what a token would be worth if the protocol\'s record stayed as it is; it does not predict whether or when a token is issued. A protocol here records no token in the snapshot; that is not proof it has none.',
};
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model: modelNote, summary, ledger, evidence, rows })}\n`);

// ---------------------------------------------------------------- data.js
// The page reruns model.js on these: the snapshot's protocols as they are (its ten fields, in order), each
// ranked row's plan, and the board's own figures to check the refit against.

const usedChains = [...new Set(R.rows.flatMap((r: Row) => r.chains as string[]))].filter((c) => GAS[c as string] !== undefined).sort() as string[];
// data.js carries every snapshot protocol as it is, one array per protocol in the order of cols
const COLS = ['slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol'] as const;
const data = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  version: MODEL_VERSION,
  watchlist: snapshot.watchlist,
  families: FAMILIES,
  gas: Object.fromEntries(usedChains.map((c) => [c, GAS[c]])),
  gas_default: GAS_DEFAULT,
  cols: COLS,
  all: snapshot.protocols.map((p) => COLS.map((k) => p[k])),
  rows: R.rows.map((r: Row) => ({ slug: r.slug, rank: r.rank, rr: r.rr, v: r.v, lo: r.lo, hi: r.hi, lo80: r.lo80, hi80: r.hi80, odds: r.odds, vd: r.e.verdict, plan: r.plan })),
};
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);

// ---------------------------------------------------------------- dashboard, screenshots, dossier

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}
const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} images; hand in 3`);
for (const n of shots) if (!IMAGE_NAME.test(n)) fail(`screenshots/${n} is not a plain file name`);

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols in the ledger, ${R.peers.length} value peers, ${R.pop.length} odds population, ${rows.length} rows ` +
    `(${R.L.count.watchlist} watchlist, ${R.L.count.early} early, ${R.L.count.related} related-token); ${verdicts.FARM} FARM, ${verdicts.MARGINAL} MARGINAL, ${verdicts.SKIP} SKIP\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${dash.length} files), screenshots/ (${shots.length}) and dossier.json to ${out}\n`,
);

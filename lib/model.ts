// Token launch radar: the farm-plan generator and the glue to the fitted model.
//
// One sealed snapshot in, one ranked board out. The ledger, the fits, their held-out ladders and the farm
// math live in dashboard/model.js, a plain script that this file imports and that the page runs again in
// the browser, so the board and the page share one implementation:
//   1. Ledger. Every snapshot protocol lands in one group: ranked (watchlist, early, related token), a priced
//      peer, a token with no usable cap, or out (exchange, bridge, liquid staking, wrapped or versioned).
//   2. Value. implied value = TVL x fitted multiple x momentum(7d) x track(days with no token).
//   3. Odds. A ridge logistic on every non-CEX protocol: how often one like this records a token.
//   4. Plan. Each ranked row gets a plan from its category, its cheapest sensible chain (the GAS table below,
//      an assumption in US dollars per transaction), its TVL (deposit) and its age (window), setup to records.
//   5. Verdict. model.js econ(): value x drop share x deposit/(TVL + deposit) x odds - fees, vs a 4% T-bill.
// No protocol name is special-cased anywhere: the same functions score every row.
import '../dashboard/model.js';

/** The fitted model, as dashboard/model.js defines it on globalThis. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const RM: any = (globalThis as any).RadarModel;

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-fit-6';

/** Categories grouped into families: the value fit shrinks a category toward its family, then the global fit. */
export const FAMILIES: Record<string, string[]> = {
  Lending: ['Lending', 'CDP', 'CDP Manager', 'Uncollateralized Lending', 'Collateral Management'],
  Trading: ['Dexs', 'Derivatives', 'Options', 'Options Vault', 'Prediction Market', 'Interest Rate Derivatives', 'Synthetics', 'OTC Marketplace', 'NFT Marketplace', 'Launchpad'],
  'Vaults & yield': ['Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator', 'Liquidity Manager', 'Leveraged Farming', 'Farm', 'Basis Trading', 'Indexes', 'Governance Incentives', 'Token Locker'],
  'Stables & RWA': ['RWA', 'Stablecoin Issuer', 'Stablecoin Wrapper', 'Dual-Token Stablecoin', 'Algo-Stables', 'Reserve Currency', 'CeDeFi', 'Payments', 'Crypto Card Issuer'],
  'Chains & infra': ['Chain', 'Bridge', 'Cross Chain Bridge', 'Canonical Bridge', 'Privacy', 'Restaking', 'Collateral Markets', 'Staking Pool', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC', 'AI Agents', 'Decentralized AI', 'DOR', 'Insurance'],
};

/**
 * ASSUMPTION, not snapshot data: [US dollars for one ordinary DeFi transaction (approve, deposit, swap),
 * US dollars to fund the chain (exchange withdrawal or bridge)], typical late-2026 levels. The one table
 * every plan cost, per-chain comparison and verdict reads; the page prints it whole.
 */
export const GAS: Record<string, [number, number]> = {
  Ethereum: [2.5, 5], Bitcoin: [1.5, 3], Tron: [1.2, 1], Cardano: [0.2, 1], Binance: [0.08, 0.5],
  Avalanche: [0.05, 1], Polygon: [0.02, 0.5], Arbitrum: [0.03, 0.5], Base: [0.02, 0.5], Optimism: [0.02, 0.5],
  Ink: [0.02, 1], Unichain: [0.02, 1], Linea: [0.04, 1], Scroll: [0.04, 1], 'zkSync Era': [0.05, 1],
  Mantle: [0.02, 1], Sonic: [0.02, 1], Berachain: [0.02, 1], Monad: [0.01, 1], 'Hyperliquid L1': [0.02, 1],
  Plasma: [0.01, 1], Katana: [0.02, 1.5], Solana: [0.01, 1], Sui: [0.01, 1], Aptos: [0.01, 1],
  Algorand: [0.002, 0.5], Stellar: [0.001, 0.5], Ripple: [0.001, 0.5], Flare: [0.01, 1.5], TON: [0.03, 0.5],
  Starknet: [0.03, 1.5], Bittensor: [0.01, 1], Noble: [0.01, 0.5], Sei: [0.01, 1], Celo: [0.01, 1],
  'World Chain': [0.02, 1], Fantom: [0.02, 1], xDai: [0.01, 1], Mezo: [0.02, 2], BSquared: [0.05, 2],
  Arc: [0.01, 1], 'Robinhood Chain': [0.02, 1], Provenance: [0.05, 2], Morph: [0.02, 1], RISE: [0.01, 1.5],
  'Plume Mainnet': [0.02, 1], Tempo: [0.01, 1], Pharos: [0.02, 1.5], Stable: [0.01, 1], Fluent: [0.02, 1.5],
  RSK: [0.1, 2], 'X Layer': [0.02, 0.5], Manta: [0.02, 1], Ronin: [0.02, 1], Kava: [0.01, 1], Stacks: [0.3, 2],
  Klaytn: [0.02, 0.5], Hemi: [0.05, 1.5], TAC: [0.02, 1.5], BOB: [0.02, 1], CORE: [0.02, 1], Citrea: [0.05, 2],
  Etherlink: [0.01, 1], Blast: [0.02, 1], Sophon: [0.02, 1], Soneium: [0.02, 1], Mode: [0.02, 1], Near: [0.01, 0.5],
};

/** What to withdraw from an exchange to fund a chain whose DeFi does not start from USDC. */
export const FUND_ASSET: Record<string, string> = {
  Bitcoin: 'BTC', BSquared: 'BTC', Mezo: 'BTC', CORE: 'BTC', Stacks: 'STX', RSK: 'BTC', Bittensor: 'TAO', Cardano: 'ADA',
  Ripple: 'XRP', Tron: 'USDT', TON: 'USDT', Flare: 'XRP (as FXRP) or USDT0', Algorand: 'USDC or ALGO', Kava: 'USDT',
};
export const GAS_DEFAULT: [number, number] = [0.1, 2];

// ------------------------------------------------------------------ helpers

const r2 = (n: number): number => Math.round(n * 100) / 100;
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Whole days from listed_at to as_of (dashboard/model.js ageDays, so the page counts the same). */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  return RM.ageDays(asOf, listedAt);
}
export function median(xs: number[]): number {
  return RM.median(xs);
}
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}
export function familyOf(category: string | null): string {
  return (category !== null && FAMILY_OF[category]) || 'Other';
}
const FAMILY_OF: Record<string, string> = {};
for (const [fam, cats] of Object.entries(FAMILIES)) for (const c of cats) FAMILY_OF[c] = fam;

export type Lane = 'watchlist' | 'early' | 'related';
const RANKED = new Set(['watchlist', 'early', 'related']);

/** Dollars as text, with thousands grouped by hand (no locale data, so every run spells it the same). */
const money = (n: number): string => (n >= 100 ? `$${String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',')}` : n >= 1 ? `$${n.toFixed(2).replace(/\.00$/, '')}` : `$${n.toFixed(2)}`);

/** The weekly touch that keeps a wallet active, by family: what an active user of that kind of app does. */
const WEEKLY_ACTION: Record<string, string> = {
  Lending: 'repay 10% of the loan and borrow it again, or add $50 of supply',
  Trading: 'trade the week\'s volume and close every position by the weekend',
  'Vaults & yield': 'top up $50 or claim and compound the vault\'s rewards',
  'Stables & RWA': 'claim the accrued yield and restake it, or add $50 to the position',
  'Chains & infra': 'make one swap, one deposit and one withdrawal in the ecosystem\'s apps',
  Other: 'claim, compound or top up the position by $50',
};

/** The chain to farm on: the protocol's main (first) chain, unless that costs a dollar or more a transaction and a cheap chain is among its first four. */
export function chainFor(p: SnapshotProtocol): { chain: string; gas: number; fund: number; alt: string | null } {
  const list = p.chains.length > 0 ? p.chains : ['its main chain'];
  const g = (c: string): [number, number] => GAS[c] ?? GAS_DEFAULT;
  let chain = list[0]!;
  let alt: string | null = null;
  if (g(chain)[0] >= 1) {
    const cheap = list.slice(0, 4).filter((c) => g(c)[0] < 0.2).sort((a, b) => g(a)[0] - g(b)[0] || cmp(a, b))[0];
    if (cheap !== undefined) {
      alt = chain;
      chain = cheap;
    }
  }
  return { chain, gas: g(chain)[0], fund: g(chain)[1], alt };
}

/** Category-specific action: [what you do, how many transactions it takes, what you track]. */
const WEEKLY_TRADING_FEE: Record<string, number> = { Derivatives: 1, Options: 1, 'Options Vault': 0.5, 'Interest Rate Derivatives': 1, Dexs: 0.05, 'Prediction Market': 0.5 };
function actionFor(p: SnapshotProtocol, chain: string, capital: number): [string, number, string] {
  const n = p.name;
  const c = p.category ?? '';
  const cap = money(capital);
  switch (c) {
    case 'Risk Curators':
      return [`Deposit ${cap} USDC into ${n}'s largest USDC lending vault on ${chain} (curated vaults are listed on the vault apps it curates for, under the curator's name). Approve, then deposit`, 2, 'vault share price and the curator\'s allocation list'];
    case 'Onchain Capital Allocator':
    case 'Yield Aggregator':
      return [`Deposit ${cap} of USDC (or ETH if the stable vault is capped) into ${n}'s flagship vault on ${chain}. Approve, then deposit; keep the vault receipt token in the same wallet`, 2, 'vault share price, deposit caps and any points balance shown in the app'];
    case 'Yield':
    case 'Basis Trading':
    case 'Stablecoin Wrapper':
      return [`Mint ${n}'s yield-bearing stable with ${cap} USDC on ${chain}, then stake the receipt in its savings or points module so it earns the protocol's own rate`, 3, 'the peg on a DEX, the staking rate and redemption queue length'];
    case 'Lending':
    case 'Uncollateralized Lending':
      return [`Supply ${cap} USDC to ${n} on ${chain}, enable it as collateral, then borrow 25% of it in a second asset and resupply it (one loop, loan-to-value kept under 30%)`, 4, 'health factor (keep it above 2.0), supply and borrow rates'];
    case 'CDP':
    case 'CDP Manager':
      return [`Open a ${n} vault on ${chain} with ${cap} of collateral, mint its stablecoin at a collateral ratio of 250% or more, and park the minted stable in its own savings or stability pool`, 3, 'collateral ratio (keep above 200%), the stable\'s peg and the stability fee'];
    case 'Dexs':
      return [`Add ${cap} of liquidity on ${n} (${chain}) to its deepest stable or major pair, as a full-range or a +/-10% concentrated position, then make two swaps of $50 so the wallet also shows trading volume`, 4, 'fees earned vs impermanent loss, position in range, pool TVL'];
    case 'Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Interest Rate Derivatives':
      return [`Deposit ${cap} USDC as margin on ${n} (${chain}) and trade $2,000 of notional a week at 1-2x leverage, opening and closing a hedged pair so price risk stays near zero; taker fees on $2,000 are about $1`, 3, 'weekly volume, fees paid, funding and any points per volume'];
    case 'Prediction Market':
      return [`Deposit ${cap} USDC to ${n} and take 3-5 small positions ($20-$50) in liquid markets that resolve within a month, then provide limit-order liquidity on one of them`, 4, 'positions open, resolution dates, maker volume'];
    case 'RWA':
      return [`Complete ${n}'s onboarding (most RWA issuers require KYC; budget a day for approval), then subscribe ${cap} to its tokenised fund or note on ${chain} and hold the token in your wallet`, 2, 'NAV per token, redemption window and the fund\'s attested reserves'];
    case 'Restaking':
    case 'Collateral Markets':
    case 'Staking Pool':
      return [`Deposit ${cap} of a liquid-staked asset (or the chain's native coin) into ${n}'s default vault or pool on ${chain}; note the withdrawal delay before you commit (often 7-21 days)`, 2, 'vault TVL, operator/network set and the unbonding period'];
    case 'Chain':
      return [`Bridge ${cap} to ${chain} through the official bridge and use ${n} plus two other native apps each week (a swap, a lend and a liquidity deposit) so the address shows steady on-chain activity`, 6, 'weekly active days, bridged balance and the chain\'s own points page'];
    case 'Payments':
      return [`Open a ${cap} channel on ${n} from a self-custodial wallet (one on-chain open), then route 5-10 small payments a week through it`, 2, 'channel balance, routing fees and on-chain fee level before closing'];
    case 'CeDeFi':
    case 'Anchor BTC':
    case 'Decentralized BTC':
      return [`Deposit ${cap} of the supported asset into ${n}'s earn product on ${chain}, keeping the receipt token in self-custody where the product allows it`, 2, 'custodian attestations, the earn rate and withdrawal processing time'];
    case 'Insurance':
      return [`Deposit ${cap} into ${n}'s cover or restaking vault on ${chain} as an underwriter, or buy cover worth ${cap} on a position you already hold`, 2, 'vault utilisation, claims paid and the lock period'];
    case 'Governance Incentives':
      return [`Lock or deposit ${cap} of the supported asset into ${n} on ${chain} and cast its gauge or bribe vote every epoch`, 3, 'epoch dates, vote rewards and lock expiry'];
    case 'Farm':
    case 'Leveraged Farming':
    case 'Liquidity Manager':
      return [`Deposit ${cap} into ${n}'s main managed position on ${chain} (a stable pair first), and let the manager rebalance it`, 2, 'position value vs a hold, rebalance cost and pool APR'];
    default:
      return [`Deposit ${cap} of USDC into ${n}'s main product on ${chain} and keep the receipt in the same wallet`, 2, 'position value, the app\'s points page and TVL'];
  }
}

/** Plan size: about 0.02% of the protocol's TVL, on a fixed ladder from $1,000 to $25,000. */
function capitalFor(p: SnapshotProtocol, gas: number): number {
  const t = p.tvl_usd;
  const cap = t >= 125e6 ? 25_000 : t >= 50e6 ? 10_000 : t >= 25e6 ? 5_000 : t >= 12.5e6 ? 2_500 : 1_000;
  return gas >= 1 ? Math.max(cap, 5_000) : cap;
}

/** Holding window in weeks: a young protocol's points season has further to run. */
function weeksFor(age: number | null): number {
  if (age === null) return 8;
  if (age < 180) return 12;
  if (age < 540) return 8;
  return 6;
}

export interface PlanStep {
  step: string;
  action: string;
  capital: number;
  fees: number;
  txs: number;
  minutes: number;
  span: string;
  /** The plan table: when it happens, a note on the time (wait or per-week minutes), the chain its transactions go on. */
  when: string;
  note: string;
  chain: string;
}
export interface Plan {
  chain: string;
  gas_per_tx: number;
  capital: number;
  fees_total: number;
  hands_on_minutes: number;
  weeks: number;
  txs: number;
  /** Gas and fees, and hands-on minutes, that each extra week of holding adds (the page's horizon slider). */
  wk_fees: number;
  wk_min: number;
  /** Exit when TVL prints below this: today's TVL after the snapshot's 5th-percentile week. */
  exit_tvl: number;
  exit_pct: number;
  steps: PlanStep[];
}

/** Hands-on minutes a week: the weekly touch, the weekly check and the ledger line. */
const WEEKLY_MIN = { repeat: 10, watch: 5, record: 2 };

/**
 * One protocol's farm plan, setup to record-keeping: every step carries its capital, gas and fees, transactions,
 * hands-on minutes and when it happens. exitPct is the snapshot's 5th-percentile 7-day TVL change (negative).
 */
export function buildPlan(p: SnapshotProtocol, age: number | null, lane: Lane, exitPct: number): Plan {
  const { chain, gas, fund, alt } = chainFor(p);
  const capital = capitalFor(p, gas);
  const weeks = weeksFor(age);
  const [action, txs, track] = actionFor(p, chain, capital);
  const weeklyFee = WEEKLY_TRADING_FEE[p.category ?? ''] ?? 0;
  const mom = p.change_7d;
  const exitTvl = Math.round(p.tvl_usd * (1 + exitPct / 100));
  const steps: PlanStep[] = [];
  steps.push({ step: 'Setup', action: `Create a wallet used only for this farm (a fresh browser profile or a hardware-backed account) and write its recovery phrase on paper, so this farm's history stays on one address.`, capital: 0, fees: 0, txs: 0, minutes: 10, span: 'day 0', when: 'Day 0', note: '', chain: '' });
  steps.push({ step: 'Verify', action: `Open ${p.name} only from its DefiLlama listing or its official docs, bookmark the app, and match the contract addresses its docs publish. ${p.name} records no token in the snapshot; check that no ticker has appeared since, and never approve from a link sent in a message.`, capital: 0, fees: 0, txs: 0, minutes: 10, span: 'day 0', when: 'Day 0', note: '', chain: '' });
  steps.push({
    step: 'Fund',
    action: `Withdraw ${money(capital)} of ${FUND_ASSET[chain] ?? 'USDC'} from an exchange straight to ${chain}${alt !== null ? ` (one transaction on ${alt} costs about ${money((GAS[alt] ?? GAS_DEFAULT)[0])})` : ''} and keep ${money(Math.max(2, gas * 20))} of its gas coin for fees.`,
    capital: 0, fees: r2(fund + gas), txs: 1, minutes: 15, span: 'day 0, 2-20 min to arrive', when: 'Day 0', note: 'wait 2-20 min', chain,
  });
  steps.push({ step: 'Enter', action: `Send a $100 test first. ${action}.`, capital, fees: r2((txs + 1) * gas), txs: txs + 1, minutes: 15 + txs * 5, span: 'day 0', when: 'Day 0', note: '', chain });
  steps.push({
    step: 'Repeat',
    action: `Once a week for ${weeks} weeks, ${WEEKLY_ACTION[familyOf(p.category)]}, so the address is active in every weekly snapshot: ${weeks * 2} transactions in all${weeklyFee > 0 ? `, plus about ${money(weeklyFee)} a week in trading fees` : ''}.`,
    capital: 0, fees: r2(weeks * (2 * gas + weeklyFee)), txs: weeks * 2, minutes: weeks * WEEKLY_MIN.repeat, span: `weekly, ${weeks} weeks`, when: `Weekly ×${weeks}`, note: `${WEEKLY_MIN.repeat} min a week`, chain,
  });
  if (p.chains.length >= 3) {
    const second = p.chains.find((c) => c !== chain && GAS[c] !== undefined && GAS[c][0] < 0.2);
    if (second !== undefined) {
      const [g2, f2] = GAS[second]!;
      steps.push({
        step: 'Spread',
        action: `${p.name} runs on ${p.chains.length} chains: in week 3 move ${money(Math.round(capital * 0.2))} of the position to ${second} (bridge about ${money(f2)}, then about ${money(g2)} a transaction) so the wallet is counted on two deployments.`,
        capital: 0, fees: r2(f2 + 3 * g2), txs: 3, minutes: 20, span: 'week 3', when: 'Week 3', note: '', chain: second,
      });
    }
  }
  steps.push({
    step: 'Watch',
    action: `Each week check ${track}. Exit rule: withdraw if TVL prints below ${money(exitTvl)} (${exitPct.toFixed(1)}% in a week, a fall only 5% of snapshot protocols saw; this one moved ${mom === null ? 'an unreported amount' : `${mom > 0 ? '+' : ''}${mom.toFixed(1)}%`} in the snapshot week), if withdrawals pause, or if a token is announced with nothing for depositors.`,
    capital: 0, fees: 0, txs: 0, minutes: weeks * WEEKLY_MIN.watch, span: 'weekly', when: 'Weekly', note: `${WEEKLY_MIN.watch} min a week`, chain: '',
  });
  steps.push({
    step: 'Exit',
    action: `${lane === 'related' ? 'A related token already trades, so a separate airdrop is less likely. ' : ''}After week ${weeks}, or at the exit rule, withdraw and revoke the approvals; claim any drop only through links on the app itself. Unwinding is ${txs} transactions plus the move back to an exchange.`,
    capital: 0, fees: r2(txs * gas + fund), txs, minutes: 15, span: `after week ${weeks}`, when: `Week ${weeks}`, note: '', chain,
  });
  steps.push({ step: 'Record', action: `Keep a ledger from the first transaction: date, transaction hash, asset, amount and dollar value of the deposit and of every top-up, claim and withdrawal. A claim may ask the wallet to prove its history, and a drop is taxable income in many places at its value on the day it arrives.`, capital: 0, fees: 0, txs: 0, minutes: 15 + weeks * WEEKLY_MIN.record, span: 'weekly, 2 min a line', when: 'Every tx', note: '2 min a line', chain: '' });
  const fees = r2(steps.reduce((a, s) => a + s.fees, 0));
  const minutes = steps.reduce((a, s) => a + s.minutes, 0);
  const txTotal = steps.reduce((a, s) => a + s.txs, 0);
  return {
    chain, gas_per_tx: gas, capital, fees_total: fees, hands_on_minutes: minutes, weeks, txs: txTotal,
    wk_fees: r2(2 * gas + weeklyFee), wk_min: WEEKLY_MIN.repeat + WEEKLY_MIN.watch + WEEKLY_MIN.record, exit_tvl: exitTvl, exit_pct: Math.round(exitPct * 100) / 100, steps,
  };
}

/** One-line budget that opens the board's farm_steps. */
export function budgetLine(p: Plan): string {
  return `Budget: ${money(p.capital)} deposit for ${p.weeks} weeks on ${p.chain}, about ${money(p.fees_total)} of gas and fees in all (${p.txs} transactions at about ${money(p.gas_per_tx)} each), and ${(p.hands_on_minutes / 60).toFixed(1)} hours hands-on across ${p.steps.length} steps.`;
}

/** The plan as the board's farm_steps strings: action, then cost and time, 20..600 characters. */
export function stepStrings(plan: Plan): string[] {
  return [budgetLine(plan)].concat(plan.steps.map((s, i) => {
    const cost = `${s.capital > 0 ? `${money(s.capital)} deposited + ` : ''}${s.fees > 0 ? `~${money(s.fees)} gas/fees` : '$0'}`;
    let t = `${i + 1}. ${s.step}: ${s.action} Cost: ${cost}. Time: ${s.minutes} min hands-on, ${s.span}.`;
    if (t.length > 600) t = `${t.slice(0, 597)}...`;
    return t;
  }));
}

// ------------------------------------------------------------------ the board

/** What RM.build returns for one ranked row (dashboard/model.js). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;

/** The verdict as one farm_steps string: the drop, the odds, the fees, the T-bill and the call. */
export function verdictLine(r: Row): string {
  const e = r.e;
  const m = (n: number): string => (n < 0 ? '-' : '') + (Math.abs(n) >= 1e6 ? `$${(Math.abs(n) / 1e6).toFixed(1)}M` : money(Math.abs(n)));
  return `Verdict: ${e.verdict}, ${e.why}. If a token comes and ${Math.round(e.share * 100)}% of the ${m(r.v)} implied value goes to depositors, a ${money(e.dep)} deposit's slice of ${m(r.tvl)} TVL is ${m(e.drop)}; ` +
    `at ${Math.round(r.odds * 100)}% peer odds that is ${m(e.ev)} expected, minus ${m(e.fees)} gas and fees = ${m(e.net)} net for ${e.hours.toFixed(1)} h (${m(e.ph)}/h), against ${m(e.bill)} from the same money in a ${Math.round(RM.A.tbill * 100)}% T-bill for ${e.wk} weeks.`;
}

/** The snapshot's 5th-percentile 7-day TVL change: the exit rule's threshold. */
export function exitPctOf(s: Snapshot): number {
  return RM.quantile(s.protocols.map((p) => p.change_7d).filter((c): c is number => c !== null), 0.05);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildRadar(s: Snapshot): any {
  const L = RM.ledger(s.protocols, s.watchlist);
  const exitPct = exitPctOf(s);
  const plans: Record<string, Plan> = {};
  s.protocols.forEach((p, i) => {
    const g = L.group[i] as string;
    if (RANKED.has(g)) plans[p.slug] = buildPlan(p, ageDays(s.as_of, p.listed_at), g as Lane, exitPct);
  });
  return RM.build({ all: s.protocols, watch: s.watchlist, as_of: s.as_of, fam: FAMILY_OF, plans });
}

// ------------------------------------------------------------------ input and checks

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((x) => typeof x !== 'string')) throw new SnapshotError('snapshot.json has no watchlist');
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v !== '-' ? v : null);
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const protocols = o.protocols.map((v, i) => {
    const p = (v ?? {}) as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || num(p.tvl_usd) === null) throw new SnapshotError(`protocol ${i} lacks a slug, name or TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: num(p.tvl_usd)!,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return {
    as_of: o.as_of,
    source: typeof o.source === 'string' ? o.source : '',
    floor_usd: num(o.floor_usd) ?? 50_000_000,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why the gate would refuse this board, or null. */
export function boardIssue(rows: { slug: string; rank: number; implied_value_usd: number; farm_steps: string[] }[], s: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows; the gate takes 100 to 4000`;
  const known = new Set(s.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of rows) {
    if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const t of r.farm_steps) if (t.trim().length < 20 || t.trim().length > 600) return `${r.slug} has a ${t.trim().length}-character farm step`;
  }
  const missing = s.watchlist.filter((w) => !seen.has(w));
  if (missing.length > 0) return `watchlist slugs missing: ${missing.join(', ')}`;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]!.rank !== i + 1) return `row ${i} has rank ${rows[i]!.rank}`;
    if (i > 0 && rows[i]!.implied_value_usd > rows[i - 1]!.implied_value_usd) return `rank ${i + 1} is worth more than rank ${i}`;
  }
  if (rows[0]!.implied_value_usd === rows[rows.length - 1]!.implied_value_usd) return 'every row has the same implied value';
  return null;
}

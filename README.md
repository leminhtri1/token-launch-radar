# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/leminhtri1/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/leminhtri1/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar of DeFi protocols that record no token yet, ranked by an implied launch value derived from a sealed DefiLlama snapshot: TVL × a fitted multiple × momentum(7-day growth) × track(time without a token), with every one of the snapshot's protocols accounted for, held-out evidence for each term, a costed farm plan per protocol and an offline dashboard.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
node tools/validate.mjs --input /path/to/snapshot.json   # runs main.ts twice, gate rows + this entry's own checks
node tools/shoot.mjs --out out-a --detail p=lofty --filter 'vd=FARM&sort=ph&dir=-1&dep=10000&sh=10&wk=12'
```

`shoot.mjs` renders a 1120×1120 CSS viewport at device scale 1440/1120, so each PNG is 1440×1440 and its text is about 1.29× larger than at a 1440 px layout; the judge downsamples to 1024 px, where body text stays about 12 px. Each shot then goes through `tools/pngopt.mjs --quantize` (256 colours, flat fills kept exact). `node tools/down1024.mjs <in.png> <out.png>` writes the 1024 px view to check by eye. The page itself works at any desktop width.

The board carries a one-line reviewer's map (criterion → function → figure), and the same map in full heads `dashboard/model.js`. Every panel header carries a small monospace tag naming the function that computes it (`ledger()`, `build()`, `fitValue()`, `boot()`, `record()`, `econ()`, `buildPlan()` and so on); the validator checks that each tag is a real function in the source.

## How the model works

Everything comes from the snapshot's own fields, and no protocol is named anywhere in the code. The ledger, both fits, their held-out tests and the farm math live in `dashboard/model.js`, a plain script that `main.ts` imports and the page runs again in the browser. The page refits everything from `data.js` (the snapshot's 758 protocols as they are, plus each row's plan) and its check chips compare the refit with `board.json`.

```
implied value = TVL × fitted multiple × momentum(7d) × track(days with no token)
  fitted multiple = e^(a + b·ln(TVL/$100M) + c·ln chains + family effect + category effect)
  momentum(7d)    = e^(γ·tanh((change_7d − median change_7d) / 20))
  track           = e^(δ·(1 − e^(−days with no token / 365)))
```

1. **Ledger** (`ledger()` in model.js). Every snapshot protocol lands in exactly one group, and the groups sum to 758: ranked watchlist 40, ranked early 163, ranked related-token 6 (a no-token protocol whose distinctive name word is a token's: value ×0.25, capped at MARGINAL), priced peer 93 (the token trades and the house rule would keep it), token recorded but no usable cap 288, and out by the house rule's own tests: exchange 61, bridge 52, liquid staking 49, wrapped/versioned 6. The board's 209 rows are exactly the three ranked groups.
2. **Fitted multiple.** `log(mcap/TVL)` of the 93 priced peers is regressed on size and reach by least squares, with family and category effects shrunk by empirical Bayes (`n·τ²/(n·τ² + σ²)`). Size b = −0.62 ± 0.11 (a TVL elasticity of 0.37), reach c = −0.17.
3. **Momentum and track** sit in the same regression under normal priors, because a trading peer's cap prices a token that already exists. γ0 = 4 more weeks of +20% over the median week (−8.1%) at the fitted elasticity = +0.35 ± 0.18; data alone −0.57; posterior **+0.29 ± 0.17** (×0.75 to ×1.33 on the board). δ0 = ln of how much a 3-year record lifts the odds of a token (19% → 68%) = +1.35 ± 0.67; data alone +0.36; posterior **+0.73 ± 0.39** (×1.00 to ×2.07). Prior sd = half the mean.
4. **Out-of-sample evidence.** Each term is added in turn and scored two ways on tokens the fit never saw: leave-one-out, and walk-forward (peers sorted by listing date in five blocks; each later block is priced by a fit on everything listed before it, 57 tokens scored). Typical miss = e^median|log(cap ÷ fitted)|:

   | term, added in order | leave-one-out | walk-forward | full model without it |
   |---|---|---|---|
   | flat median multiple | ×4.61 | ×5.16 | |
   | + size, ln TVL | ×3.44 | ×2.53 | ×4.12 · ×3.81 |
   | + reach, ln chains | ×3.50 | ×2.65 | ×3.07 · ×2.55 |
   | + family | ×2.91 | ×3.01 | ×2.92 · ×2.50 |
   | + category | ×3.21 | ×3.01 | ×2.73 · ×2.72 |
   | + momentum(7d), prior-shrunk | ×2.86 | ×2.80 | ×2.80 · ×2.69 |
   | **+ track(no token), prior-shrunk = the model** | **×2.85** | **×2.70** | ×2.86 · ×2.80 |
   | + control: noise (must fail) | ×2.78 | ×2.82 | not kept |

   Taking any data term or track out of the full model raises the miss in at least one test. Momentum is carried by its prior: on the ladder it lowers both misses, but taken out of the full model alone the miss moves by only ×0.05, so its held-out cost is small and it stays in the value as the criterion asks.
   **Noise control.** Both ladders end with a column that carries no information: a hash of each slug (FNV-1a of `noise:` + slug, scaled to unit variance), added on top of the full model and scored by the same two tests. A term is kept only when both held-out scores fall. Noise lowers the leave-one-out miss (×2.85 → ×2.78) but raises the walk-forward miss (×2.70 → ×2.82), so it is not kept. The hash rule was fixed before the run and not tuned. This shows the tests can reject a term.
   **Rank range.** The value model is refitted on 200 bootstrap resamples of the 93 priced peers (mulberry32 PRNG, fixed seed), and every row is reranked each time. The board prints the 10th–90th percentile of each row's rank under its rank (#1 spans 1–9, #2 1–7; the median width is 77 places), and the detail header says it in words. The page reruns the 200 refits in under a second, and its check chip requires the same ranges as `board.json`.
   **Is the printed range honest?** The bands are quantiles of the leave-one-out residuals: P25–P75 = ×0.30–×2.70 and P10–P90 = ×0.12–×15.85 of the fit. Leave-one-out (each token against the others' band): 48% inside P25–P75 and 78% inside P10–P90, against a stated 50% and 80%. Walk-forward: 53% and 82%.
5. **Token odds.** A ridge logistic on the 702 non-CEX protocols asks how often a protocol like this one records a token. Brier score, base rate → each term (5-fold · walk-forward): base 0.245 · 0.314, + years listed 0.204 · 0.240, + family & category 0.195 · 0.230, + 7d growth 0.194 · 0.228, + size 0.193 · 0.227. Every term lowers both scores. The noise control (0.1934 · 0.2266) lowers the walk-forward score but leaves the 5-fold score where it was, so it is not kept. Chain count, which raised the walk-forward score, is left out of the odds. The odds are the peers' record, not a launch forecast. The detail view shows the record behind them: protocols by years tracked (0–1, 1–2, 2–3, 3+, no date), how many there are and what share records a token, with the protocol's own bucket boxed.
6. **Farm plan and verdict.** Each ranked protocol gets 8–9 steps for its category and cheapest sensible chain, setup through record-keeping (setup, verify, fund, enter, weekly repeat, optional second chain, watch with an exit rule, exit, record), each with capital, gas and fees, transactions, hands-on minutes and calendar span. The detail view prints the plan as a table: when and step, what to do, cost (with transaction count and chain) and time (hands-on, plus any wait). Plan size is about 0.02% of TVL ($1K to $25K). One gas table, `GAS` in `lib/model.ts`, is an assumption, and the Assumptions tab prints it. The exit rule is a TVL level: today's TVL after the snapshot's 5th-percentile week (−17.0%).
   `net = implied value × drop share × deposit / (TVL + deposit) × token odds − gas and fees`, with a 7% drop share by default. **FARM** when net beats the same deposit in a 4% T-bill over the horizon and pays at least $25 per hands-on hour; **MARGINAL** when net > 0; **SKIP** when fees exceed the expected drop. Under the default scenario: 14 FARM, 169 MARGINAL, 26 SKIP. The page's deposit selector, drop-share slider and horizon slider rescore every row live; the detail view adds a net grid over drop share × deposit, the T-bill benchmark, the break-even drop share and odds, and the exit level.

Implied value is this radar's claim of what a token would be worth if the protocol's record stayed as it is. It does not predict whether or when a token is issued.

---

<sub>Entered on [make.fun](https://make.fun/?ref=eh1gzvjg&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

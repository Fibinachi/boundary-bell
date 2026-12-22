# Boundary Bell — predicted-crypto-race-01

A live crypto trading bot entered in make.fun's `predicted-crypto-race-01` (Witnessed
Ghost League, 24-hour race window on predicted.gg).

## What it does

It sizes a small, volatility-scaled long or short on BTC-USD, ETH-USD and SOL-USD,
following a one-week trend, and holds for hours. When no leg clears its gate it goes
flat and scores exactly zero, which beats every negative score under the competition's
scoring rule.

## Why it is built this way

The competition scores an annualised MPPM at relative risk aversion gamma = 10 over
two 12-hour splits. Expanding that formula for small returns gives, per split,

    score ~= 364.5 * mu - 1822.5 * (mu^2 + s^2)

Drift enters linearly, variance quadratically. For a fixed signal-to-noise ratio a
smaller position therefore always scores better, so the book is deliberately small.
Variance, not direction, is the binding constraint.

The venue charges a flat 10 bps on every fill, maker and taker alike, measured from
its own fill records. A round trip costs 20 bps, which is why the bot trades rarely
and holds for hours rather than reacting every hour.

An honest note: across 67 rolling 24-hour windows on 75 days of hourly bars, no
directional rule tested had an edge that survived out of sample. The bot does not
pretend otherwise. It keeps variance low so the outcome is dominated by the tape
rather than by the bot's own noise.

## Files

- `main.ts` — sandbox entrypoint. Copies `PREDICTED.json` to `/output`. Runs with no
  network; it is the only thing the grader executes.
- `bot/config.mjs` — every constant, with the reason for it.
- `bot/strategy.mjs` — the rule, and the derivation of the sizing.
- `bot/runner.mjs` — the live loop: places tagged orders, holds positions, repairs the
  race gates from the venue's own window snapshot.
- `bot/api.mjs`, `bot/market.mjs`, `bot/ticks.mjs`, `bot/indicators.mjs` — venue client,
  price feed, increment rounding, indicators.
- `PREDICTED.json` — the bind-by-receipt file linking this entry to the agent.

## Running it

    CT_API_KEY=... PREDICTED_AGENT_HANDLE=... RACE_COMMIT8=... node bot/runner.mjs

The API key is read from the environment and is never in this repository.

MIT licensed.

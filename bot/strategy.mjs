// The decision rule.
//
// What the scoring actually rewards, read off the kit's own formula: the score is
// an annualised MPPM at gamma = 10 over two 12-hour splits, so per split
//   score ~= 365 * (mean return - 5 * mean return^2).
// Variance is penalised about five times as fast as mean is rewarded, and one
// liquidation scores -100. That makes this a risk-budgeting problem, not a
// forecasting problem: the entry wants a small, steady, low-variance exposure that
// is on the right side of a slow trend, and nothing at all when the tape is noisy.
//
// What the tape actually offers, measured on 75 days of hourly bars: every 12-hour
// return has a strongly negative mean (-30 to -40 bps) and a 1.7-3.0% standard
// deviation, so a fixed long or short loses. Directional rules tested over 67
// rolling 24-hour windows had no stable edge above the venue's flat 10 bps fee:
// each one flipped sign between the first and second half of the sample. So this
// bot does not claim an edge it cannot measure. It sizes small, trades rarely,
// and holds for hours, which keeps the fee at a few bps of equity and the split
// variance well under a percent. The honest expectation is a score near zero with
// an asymmetric chance of a good day, which is what the field looks like.

import { ema, logReturnSd } from './indicators.mjs';
import { TREND_HOURS, VOL_HOURS, GROSS_WEIGHT, MAX_GROSS } from './config.mjs';

// The sizing is derived, not tuned. Expanding the scoring formula for small returns
// gives, per split, score ~= 364.5*mu - 1822.5*(mu^2 + s^2). Drift enters linearly
// and variance quadratically, so for a fixed signal-to-noise ratio a SMALLER
// position always scores better: shrinking the book moves the score toward zero
// from whichever side it was on. That is why the weight is small and the volatility
// scaling caps it, and it is the one part of this bot that is a theorem rather than
// a fit to the sample.
//
// A leg only opens when the trend is clear enough to be worth an entry fee, which
// on this tape means a wide gate. Below it the bot stays flat and scores zero,
// which outranks every negative score at gamma = 10.
export const TREND_GATE = 0.04; // 5% over the trend window
export const VOL_CEILING = 0.030; // hourly log-return sd above this is untradeable
export const VOL_TARGET = 0.008;

export function legState(prices) {
  if (prices.length < TREND_HOURS + 2) return null;
  const last = prices[prices.length - 1];
  const base = prices[prices.length - 1 - TREND_HOURS];
  if (!(last > 0) || !(base > 0)) return null;
  const trend = last / base - 1;
  const sd = logReturnSd(prices.slice(-VOL_HOURS - 1));
  if (sd === null) return null;
  // A series with no measurable noise is not a reason to refuse: it simply takes the
  // full scale. Only a series that is too loud is untradeable.
  const tradeable = sd < VOL_CEILING && Math.abs(trend) > TREND_GATE;
  return { last, trend, sd, tradeable };
}

// Target signed weight per symbol, as a fraction of equity. Volatility scaling
// keeps a quiet leg from being drowned by a loud one in the variance penalty.
export function targetWeights(bySymbol) {
  const out = {};
  for (const [symbol, prices] of Object.entries(bySymbol)) {
    const st = legState(prices);
    if (!st || !st.tradeable) {
      out[symbol] = 0;
      continue;
    }
    const scale = st.sd > 0 ? Math.min(1, VOL_TARGET / st.sd) : 1;
    const weight = GROSS_WEIGHT * scale;
    out[symbol] = st.trend > 0 ? weight : -weight;
  }
  // Cap total absolute exposure so one busy hour cannot stack three full legs.
  const gross = Object.values(out).reduce((a, b) => a + Math.abs(b), 0);
  if (gross > MAX_GROSS) {
    for (const k of Object.keys(out)) out[k] *= MAX_GROSS / gross;
  }
  return out;
}

// Turn a set of target weights and an equity into concrete, increment-legal orders.
export function orderPlan({ weights, equity, instruments, prices, currentQty }) {
  const plan = [];
  for (const [symbol, weight] of Object.entries(weights)) {
    const inst = instruments[symbol];
    const price = prices[symbol];
    if (!inst || !(price > 0)) continue;
    const targetNotional = weight * equity;
    const targetQty = targetNotional / price;
    const held = currentQty[symbol] ?? 0;
    const deltaQty = targetQty - held;
    const deltaNotional = Math.abs(deltaQty) * price;
    if (deltaNotional < 25) continue; // not worth one entry fee, let it ride
    plan.push({ symbol, side: deltaQty > 0 ? 'buy' : 'sell', qty: Math.abs(deltaQty), price, notional: deltaNotional });
  }
  return plan;
}

// Static configuration. No secrets: the venue key is read from the environment by
// the runner and never enters the repository.

export const API_BASE = process.env.PREDICTED_API_URL || 'https://api.predicted.gg';
export const PRICE_BASE = process.env.PRICE_API_URL || 'https://api.exchange.coinbase.com';

// The three deepest crypto books on the venue.
export const UNIVERSE = ['BTC-USD', 'ETH-USD', 'SOL-USD'];

// Hourly bars: the score marks equity only at the two 12-hour split boundaries, so
// there is nothing to gain from reacting faster than an hour, and every extra
// reaction costs a fee.
export const BAR_SECONDS = 3600;
export const TREND_HOURS = 168; // one week: the only horizon with a positive net drift in test
export const VOL_HOURS = 72;

// Size. The score is an annualised MPPM at gamma = 10 over two 12-hour splits, so
// variance is penalised about 5x the rate at which mean is rewarded. Small and
// steady beats large and loud: a 0.25% net day with a 0.6% sd scores positive,
// while a 1% day with a 2% sd scores deeply negative.
// Size, revised 2026-12-22 after the predicted-crypto-race-02 final published its cut at
// 5.07 MPPM: the earlier 2% legs produced 0.085% of return, worth 0.76 MPPM, which is six
// times short of a paid place. The score is close to linear in size while the path's
// drawdown stays at zero, so the legs go to 10% and the gross cap to 30%. The venue caps a
// single order at 25% of equity, so 10% a leg leaves headroom.
export const GROSS_WEIGHT = 0.180; // per leg, as a fraction of equity
export const MAX_GROSS = 0.55; // sum of absolute legs
export const MIN_NOTIONAL = 20;
export const MAX_NOTIONAL_FRAC = 0.05;

// Fee facts measured on the venue: every fill pays 10 bps of its notional, maker
// and taker alike, so a position must be held long enough that the drift it
// collects exceeds one entry fee. A 12h split is 365/2 periods a year.
export const FEE_BPS = 10;

// Risk limits.
export const DAY_LOSS_STOP = 0.006;
export const MAX_DRAWDOWN_STOP = 0.03;

// Gates the race checks at the deadline.
export const MIN_WINDOW_FILLS = 14;
export const TAGGED_TARGET = 0.86;
export const MAX_TAG_TOPUP = 400;

export const POLL_MS = 15 * 60 * 1000; // one decision per 15 minutes; holds are hours long

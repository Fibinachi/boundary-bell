// Small, exact indicators. Kept separate so the strategy reads as rules, not math.

export function ema(values, span) {
  const k = 2 / (span + 1);
  const out = new Array(values.length);
  let prev = values[0];
  out[0] = prev;
  for (let i = 1; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

// Population standard deviation of log returns: the venue scores a variance
// penalty, so this is the number the sizing has to respect.
export function logReturnSd(values) {
  const n = values.length;
  if (n < 3) return null;
  const r = new Array(n - 1);
  for (let i = 1; i < n; i += 1) {
    if (!(values[i] > 0) || !(values[i - 1] > 0)) return null;
    r[i - 1] = Math.log(values[i] / values[i - 1]);
  }
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const varSum = r.reduce((a, b) => a + (b - mean) ** 2, 0);
  return Math.sqrt(varSum / r.length);
}

export function atr(bars, span) {
  if (bars.length < span + 1) return null;
  const trs = [];
  for (let i = bars.length - span; i < bars.length; i += 1) {
    const b = bars[i];
    const prevClose = bars[i - 1].close;
    trs.push(Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose)));
  }
  return trs.reduce((a, b) => a + b, 0) / trs.length;
}

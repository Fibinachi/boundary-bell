// Market data. predicted.gg serves no quotes, so bars come from Coinbase's public
// exchange candles for the same underlying the venue marks against: its fills quote
// a kraken bid/ask, and the two track each other to a few bps.

import { PRICE_BASE, BAR_SECONDS } from './config.mjs';

const cache = new Map();

export async function fetchBars(symbol, limit, nowMs) {
  const key = `${symbol}:${limit}`;
  const hit = cache.get(key);
  if (hit && nowMs - hit.at < BAR_SECONDS * 1000) return hit.bars;

  const url = `${PRICE_BASE}/products/${symbol}/candles?granularity=${BAR_SECONDS}`;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`candles ${symbol} HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error(`candles ${symbol} not an array`);

  // Coinbase answers [time, low, high, open, close, volume] newest first.
  const bars = rows
    .map((r) => ({
      time: Number(r[0]) * 1000,
      low: Number(r[1]),
      high: Number(r[2]),
      open: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
    }))
    .filter((b) => Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.time - b.time);

  // The venue's history is longer than one page; keep the whole series and let the
  // strategy slice the spans it needs, capped so memory stays bounded.
  const trimmed = bars.slice(-Math.max(limit, 400));
  cache.set(key, { at: nowMs, bars: trimmed });
  return trimmed;
}

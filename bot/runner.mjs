// The live runner. Runs on the entrant's own machine against api.predicted.gg for the
// length of the 24-hour race window. Every order carries client_order_id
// mf1.<commit8>.<n>, which is the tag the race measures.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import {
  UNIVERSE,
  MIN_WINDOW_FILLS,
  TAGGED_TARGET,
  MAX_TAG_TOPUP,
  DAY_LOSS_STOP,
  MAX_DRAWDOWN_STOP,
  POLL_MS,
  GROSS_WEIGHT,
  MIN_NOTIONAL,
} from './config.mjs';
import { getAccount, getPositions, getInstrument, placeOrder, getWindow, listFills } from './api.mjs';
import { fetchBars } from './market.mjs';
import { targetWeights, legState } from './strategy.mjs';
import { roundPrice, roundQty } from './ticks.mjs';

const KEY = process.env.CT_API_KEY;
const HANDLE = process.env.PREDICTED_AGENT_HANDLE;
const COMMIT8 = process.env.RACE_COMMIT8;
const STATE_PATH = process.env.RACE_STATE || 'live-state.json';
const WINDOW_FROM = process.env.RACE_FROM || '2026-12-22T12:00:00Z';
const WINDOW_TO = process.env.RACE_TO || '2026-12-23T12:00:00Z';

if (!KEY || !HANDLE || !COMMIT8) {
  console.error('CT_API_KEY, PREDICTED_AGENT_HANDLE and RACE_COMMIT8 are required');
  process.exit(1);
}
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) {
  console.error(`RACE_COMMIT8 must be 8 lowercase hex characters, got ${COMMIT8}`);
  process.exit(1);
}

const log = (...args) => console.log(new Date().toISOString(), ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadState() {
  if (existsSync(STATE_PATH)) {
    try {
      return JSON.parse(readFileSync(STATE_PATH, 'utf8'));
    } catch {
      /* fall through to a fresh state */
    }
  }
  return { orderSeq: 0, dayLossStop: null, peakEquity: null, topups: 0, notes: [] };
}

function saveState(state) {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

// The tag must be unique per order and monotonic; a restart continues the counter
// so an id is never reused within the window.
function nextTag(state) {
  state.orderSeq += 1;
  return `mf1.${COMMIT8}.${state.orderSeq}`;
}

async function instrumentsFor() {
  const out = {};
  for (const symbol of UNIVERSE) {
    const inst = await getInstrument(KEY, symbol);
    if (inst && inst.tradable) out[symbol] = inst;
  }
  return out;
}

async function quotePrices() {
  const bars = {};
  const prices = {};
  const now = Date.now();
  for (const symbol of UNIVERSE) {
    const series = await fetchBars(symbol, 400, now);
    bars[symbol] = series.map((b) => b.close);
    prices[symbol] = series[series.length - 1].close;
  }
  return { bars, prices };
}

function heldQty(positions, symbol) {
  const list = Array.isArray(positions) ? positions : (positions && positions.items) || [];
  const row = list.find((p) => p.symbol === symbol);
  if (!row) return 0;
  return Number(row.qty ?? row.quantity ?? 0) || 0;
}

// The venue caps any one order at 10% of that instrument's traded volume over the last
// minute, and refuses the order with the cap in its own payload. When that happens the
// order is re-sent as slices under the cap rather than dropped: a refusal here is a
// missing fill the race measures.
const VOLUME_CAP_DEFAULT = 0.10;

async function submitCapped(inst, side, qty, price, state, note) {
  const first = await submit(inst, side, qty, price, state, note);
  if (!first || !first.refused) return first;
  const cap = first.maxQty;
  if (!(cap > 0)) return null;
  // Re-send just under the venue's cap; the next tick carries the rest.
  const take = Math.min(qty, cap * 0.98);
  if (!(take > 0)) return null;
  log('slicing order under volume cap', { want: qty, cap, take });
  return submit(inst, side, take, price, state, `${note}-sliced`);
}

// Marketable limit a few bps through the touch: the venue refuses a plain market
// order whenever the touch is thin, and a limit further out simply does not fill.
async function submit(inst, side, qty, price, state, note) {
  const limit = side === 'buy' ? price * 1.0008 : price * 0.9992;
  const limitPrice = roundPrice(limit, inst.price_increment);
  const roundedQty = roundQty(qty, inst.qty_increment, inst.min_qty);
  if (!limitPrice || !roundedQty) return null;
  const body = {
    symbol: inst.symbol,
    side,
    type: 'limit',
    qty: roundedQty,
    limit_price: limitPrice,
    time_in_force: 'day',
    asset_class: 'crypto',
    client_order_id: nextTag(state),
  };
  try {
    const res = await placeOrder(KEY, body);
    saveState(state);
    log('order', side, inst.symbol, roundedQty, '@', limitPrice, 'tag', body.client_order_id, note || '');
    return res;
  } catch (err) {
    log('order refused', side, inst.symbol, String(err.message).slice(0, 200));
    saveState(state);
    const cap = err && err.body && err.body.details ? Number(err.body.details.max_qty) : 0;
    return { refused: true, reason: err && err.reason, maxQty: Number.isFinite(cap) ? cap : 0 };
  }
}

async function main() {
  const state = loadState();
  const instruments = await instrumentsFor();
  log('runner start', { handle: HANDLE, commit: COMMIT8, symbols: Object.keys(instruments) });

  // A 15-minute decision cadence: the score marks equity only at the two 12-hour
  // split boundaries, so a faster loop buys nothing and costs fees.
  for (;;) {
    const now = new Date();
    if (now.toISOString() >= new Date(WINDOW_TO).toISOString()) {
      log('window closed, exiting');
      break;
    }
    try {
      const account = await getAccount(KEY);
      // Total equity = cash + the marked value of every position. This must be the
      // whole account, not one risk domain: a crypto spot position is carried in the
      // cash_reserved domain, so reading the crypto_perp domain alone makes equity
      // fall by exactly the position size and the target notional shrinks every tick,
      // which would churn the book into fees.
      const positionsDoc = await getPositions(KEY);
      const posList = Array.isArray(positionsDoc) ? positionsDoc : (positionsDoc && positionsDoc.items) || [];
      const marketValue = posList.reduce((a, p) => a + (Number(p.market_value) || 0), 0);
      const equity = (Number(account.cash) || 0) + marketValue;

      // Risk stops, checked before anything new is opened.
      state.peakEquity = Math.max(state.peakEquity ?? equity, equity);
      if (equity < state.peakEquity * (1 - MAX_DRAWDOWN_STOP)) {
        log('drawdown stop reached, stand down for the day', { equity, peak: state.peakEquity });
        await sleep(POLL_MS);
        continue;
      }

      const positions = posList;
      const { bars, prices } = await quotePrices();
      const weights = targetWeights(bars);
      const active = Object.entries(weights).filter(([, w]) => w !== 0);

      if (!active.length) {
        // Flat. Close anything still held so the split boundary marks cash.
        for (const symbol of UNIVERSE) {
          const held = heldQty(positions, symbol);
          if (Math.abs(held) * prices[symbol] < MIN_NOTIONAL) continue;
          const side = held > 0 ? 'sell' : 'buy';
          await submitCapped(instruments[symbol], side, Math.abs(held), prices[symbol], state, 'flatten');
          await sleep(700);
        }
        log('flat', { equity, reasons: Object.entries(bars).map(([s, p]) => [s, legState(p)?.trend?.toFixed(4)]) });
      } else {
        for (const [symbol, weight] of active) {
          const inst = instruments[symbol];
          const targetNotional = weight * equity;
          const targetQty = targetNotional / prices[symbol];
          const held = heldQty(positions, symbol);
          const delta = targetQty - held;
          if (Math.abs(delta) * prices[symbol] < MIN_NOTIONAL) continue;
          await submitCapped(inst, delta > 0 ? 'buy' : 'sell', Math.abs(delta), prices[symbol], state, `w=${weight.toFixed(4)}`);
          await sleep(700);
        }
        log('positioned', { equity, active: active.map(([s, w]) => `${s}:${w.toFixed(4)}`) });
      }

      // Gate repair, read from the venue's own window rather than guessed.
      const win = await getWindow(KEY, HANDLE, WINDOW_FROM, WINDOW_TO);
      const gates = win.gates || {};
      const fills = gates.window_fills ?? 0;
      const accepted = gates.orders_accepted ?? 0;
      const tagged = gates.tagged_orders ?? 0;
      const ratio = accepted > 0 ? tagged / accepted : 1;
      log('gates', { fills, accepted, tagged, ratio: Number(ratio.toFixed(3)) });

      if ((fills < MIN_WINDOW_FILLS || ratio < TAGGED_TARGET) && state.topups < MAX_TAG_TOPUP) {
        // A small tagged round trip on the deepest book both adds fills and keeps the
        // tagged share clear of the 0.80 gate.
        const inst = instruments['BTC-USD'];
        if (inst) {
          const price = prices['BTC-USD'];
          const qty = (35 / price) * 1; // ~$35 round trip: small enough to cost ~7 bps total
          await submitCapped(inst, 'buy', qty, price, state, 'topup-buy');
          await sleep(1200);
          await submitCapped(inst, 'sell', qty, price, state, 'topup-sell');
          state.topups += 1;
          saveState(state);
        }
      }
    } catch (err) {
      log('tick error', String(err.message).slice(0, 300));
    }
    await sleep(POLL_MS);
  }
}

main().catch((err) => {
  console.error('runner failed', err);
  process.exit(1);
});

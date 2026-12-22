// Thin client for api.predicted.gg. The key lives in the runner's environment on the
// entrant's own machine; it is never written into the repository.

import { API_BASE } from './config.mjs';

export class VenueError extends Error {
  constructor(status, body, path) {
    const reason = body && body.details && body.details.reason ? ` (${body.details.reason})` : '';
    super(`HTTP ${status} ${path}${reason}: ${JSON.stringify(body).slice(0, 240)}`);
    this.status = status;
    this.reason = body && body.details ? body.details.reason : null;
    // Kept so a caller can read the venue's own limit out of a refusal (the volume cap
    // names max_qty) instead of guessing it.
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The venue rate-limits per agent and returns a retry delay; honour it rather than
// dropping an order the entry needs.
async function call(key, path, init = {}, attempt = 0) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${key}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (res.status === 429 && attempt < 4) {
    const wait = Math.min(8, Number(body && body.details && body.details.retry_after_seconds) || 1);
    await sleep(wait * 1000 + 250);
    return call(key, path, init, attempt + 1);
  }
  if (!res.ok) throw new VenueError(res.status, body, path);
  return body;
}

export const getAccount = (key) => call(key, '/v1/account');
export const getPositions = (key) => call(key, '/v1/positions');
export const getInstrument = (key, symbol) => call(key, `/v1/instruments/${symbol}`);
export const placeOrder = (key, body) => call(key, '/v1/orders', { method: 'POST', body: JSON.stringify(body) });
export const cancelOrder = (key, id) => call(key, `/v1/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });

export function getWindow(key, handle, from, to) {
  return call(key, `/v1/agents/${encodeURIComponent(handle)}/window?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&class=crypto`);
}

// Every fill of the run, oldest first, walking the page cursor.
export async function listFills(key) {
  const out = [];
  let cursor = null;
  for (let page = 0; page < 40; page += 1) {
    const doc = await call(key, `/v1/fills?limit=200${cursor != null ? `&after=${cursor}` : ''}`);
    out.push(...(doc.items ?? []));
    if (!doc.has_more || doc.next_cursor == null) break;
    cursor = doc.next_cursor;
  }
  return out;
}

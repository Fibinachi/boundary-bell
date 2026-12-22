// The venue quotes every instrument in its own price and quantity increments and
// refuses an order off them, so every value goes through here before it is sent.

export function roundPrice(price, increment) {
  const inc = Number(increment);
  if (!(inc > 0) || !(price > 0)) return null;
  const decimals = decimalsOf(increment);
  const steps = Math.floor(price / inc + 1e-9);
  const value = Number((steps * inc).toFixed(decimals));
  return value > 0 ? value.toFixed(decimals) : null;
}

export function roundQty(qty, increment, minQty) {
  const inc = Number(increment);
  if (!(inc > 0) || !(qty > 0)) return null;
  const decimals = decimalsOf(increment);
  const steps = Math.floor(qty / inc + 1e-9);
  const value = Number((steps * inc).toFixed(decimals));
  const min = Number(minQty) || 0;
  if (!(value > 0) || value < min) {
    return min > 0 ? Number(min).toFixed(decimals) : null;
  }
  return value.toFixed(decimals);
}

function decimalsOf(increment) {
  const text = String(increment);
  if (text.includes('e-')) return Number(text.split('e-')[1]);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

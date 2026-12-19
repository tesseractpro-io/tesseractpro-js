// Order sizing as the Trading panel does it. Orders must be on the market's grid
// (`lot_size`, the tick `10^-precision`); the API refuses off-grid values and never
// rounds them, so these helpers round before an order is placed.

/** Steps that a float division lands just below (0.3 / 0.1 = 2.9999…) still count. */
const EPSILON = 1e-9;

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a positive number, got ${value}`);
}

/** Decimal places of a step such as `0.001` or `1e-5`. */
function decimals(step: number): number {
  const [mantissa = '', exponent] = String(step).split('e');
  const places = mantissa.split('.')[1]?.length ?? 0;
  return Math.max(0, places - Number(exponent ?? 0));
}

/**
 * The quantity an amount of quote currency buys at `price`, rounded down to the market's
 * `lot_size`: `floor(amount / price / lotSize) × lotSize`. 0 when the amount buys less than
 * one lot; compare the result with the market's `min_quantity` before placing.
 *
 * ```ts
 * quantityFromAmount(1000, 101873.5, 0.00001); // 0.00981
 * ```
 */
export function quantityFromAmount(amount: number, price: number, lotSize: number): number {
  assertPositive('amount', amount);
  assertPositive('price', price);
  assertPositive('lotSize', lotSize);
  const lots = Math.floor(amount / price / lotSize + EPSILON);
  return Number((lots * lotSize).toFixed(decimals(lotSize)));
}

/**
 * A price on the market's tick (`10^-precision`), rounded to the nearest tick; a price
 * halfway between two ticks rounds up. The shift is done on the decimal digits, so a
 * value such as 98817.295 rounds as written, not as its binary approximation.
 */
export function roundToTick(price: number, precision: number): number {
  assertPositive('price', price);
  if (!Number.isInteger(precision) || precision < 0) {
    throw new RangeError(`precision must be a whole number of decimals, got ${precision}`);
  }
  const [mantissa, exponent = '0'] = String(price).split('e');
  const ticks = Math.round(Number(`${mantissa}e${Number(exponent) + precision}`));
  return Number(`${ticks}e-${precision}`);
}

/** The margin an order reserves from `available`: `quantity × price / leverage`. */
export function requiredMargin(quantity: number, price: number, leverage = 1): number {
  assertPositive('quantity', quantity);
  assertPositive('price', price);
  assertPositive('leverage', leverage);
  return (quantity * price) / leverage;
}

/**
 * The estimated liquidation price of a new position, where its effective margin falls to
 * half its initial margin: a long at `entry × (1 − 0.5 / leverage)`, a short at
 * `entry × (1 + 0.5 / leverage)`. An open position reports its own in `liquidation_price`.
 */
export function estimatedLiquidationPrice(side: 'long' | 'short', entryPrice: number, leverage: number): number {
  assertPositive('entryPrice', entryPrice);
  assertPositive('leverage', leverage);
  return side === 'long' ? entryPrice * (1 - 0.5 / leverage) : entryPrice * (1 + 0.5 / leverage);
}

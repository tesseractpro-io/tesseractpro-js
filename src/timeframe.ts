/** Units of a timeframe: seconds, minutes, hours, days, weeks, months. Case-sensitive (`m` minutes, `M` months). */
export type TimeframeUnit = 's' | 'm' | 'h' | 'D' | 'W' | 'M';

/** A timeframe in the public form: a count and a unit, such as `1m`, `4h` or `1D`. */
export type Timeframe = `${number}${TimeframeUnit}`;

/** The largest count each unit allows. */
export const TIMEFRAME_LIMITS: Readonly<Record<TimeframeUnit, number>> = {
  s: 60,
  m: 1440,
  h: 24,
  D: 365,
  W: 52,
  M: 12,
};

const PATTERN = /^([1-9][0-9]{0,3})(s|m|h|D|W|M)$/;

function isUnit(value: string): value is TimeframeUnit {
  return Object.hasOwn(TIMEFRAME_LIMITS, value);
}

/** Splits a timeframe into its count and unit; throws `RangeError` when it is not valid. */
export function parseTimeframe(value: string): { count: number; unit: TimeframeUnit } {
  const match = PATTERN.exec(value);
  const unit = match?.[2];
  if (!match?.[1] || !unit || !isUnit(unit)) {
    throw new RangeError(
      `invalid timeframe ${JSON.stringify(value)}: expected a count and a unit (s m h D W M), like 4h`,
    );
  }
  const count = Number(match[1]);
  if (count > TIMEFRAME_LIMITS[unit]) {
    throw new RangeError(`invalid timeframe ${JSON.stringify(value)}: at most ${TIMEFRAME_LIMITS[unit]}${unit}`);
  }
  return { count, unit };
}

/** Builds a timeframe from a count and a unit; throws `RangeError` when it is out of bounds. */
export function timeframe(count: number, unit: TimeframeUnit): Timeframe {
  const value: Timeframe = `${count}${unit}`;
  parseTimeframe(value);
  return value;
}

/** Whether `value` is a valid timeframe. */
export function isTimeframe(value: unknown): value is Timeframe {
  if (typeof value !== 'string') return false;
  try {
    parseTimeframe(value);
    return true;
  } catch {
    return false;
  }
}

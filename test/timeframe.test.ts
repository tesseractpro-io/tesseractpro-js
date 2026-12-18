import { describe, expect, it } from 'vitest';
import { isTimeframe, parseTimeframe, timeframe } from '../src/index.js';
import { openapiErrors } from './support/spec.js';

describe('timeframe', () => {
  it('builds timeframes the spec accepts', () => {
    for (const value of [
      timeframe(1, 'm'),
      timeframe(4, 'h'),
      timeframe(1, 'D'),
      timeframe(60, 's'),
      timeframe(12, 'M'),
    ]) {
      expect(openapiErrors('#/components/schemas/Timeframe', value)).toEqual([]);
    }
  });

  it('parses count and unit, with case-sensitive units', () => {
    expect(parseTimeframe('15m')).toEqual({ count: 15, unit: 'm' });
    expect(parseTimeframe('3M')).toEqual({ count: 3, unit: 'M' });
  });

  it('enforces the bounds of each unit', () => {
    expect(isTimeframe('1440m')).toBe(true);
    expect(isTimeframe('1441m')).toBe(false);
    expect(isTimeframe('25h')).toBe(false);
    expect(isTimeframe('53W')).toBe(false);
    expect(() => timeframe(13, 'M')).toThrow(RangeError);
  });

  it('rejects the app’s identifiers and other forms', () => {
    for (const value of ['60', '1H', 'D', '0.5', '0m', '01m', '1d', '1w', '', ' 1m', 1]) {
      expect(isTimeframe(value), String(value)).toBe(false);
    }
  });
});

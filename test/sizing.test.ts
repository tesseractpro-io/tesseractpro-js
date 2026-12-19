import { describe, expect, it } from 'vitest';
import { estimatedLiquidationPrice, quantityFromAmount, requiredMargin, roundToTick } from '../src/index.js';

describe('quantityFromAmount', () => {
  it('rounds down to the lot size', () => {
    expect(quantityFromAmount(1000, 101873.5, 0.00001)).toBe(0.00981);
    expect(quantityFromAmount(2500, 3.2, 1)).toBe(781);
  });

  it('keeps a whole lot a float division lands just below', () => {
    // 0.3 / 0.1 / 1 is 2.9999999999999996 in floating point.
    expect(quantityFromAmount(0.3, 0.1, 1)).toBe(3);
    expect(quantityFromAmount(30, 100, 0.1)).toBe(0.3);
  });

  it('returns a value on the lot grid, without float residue', () => {
    expect(quantityFromAmount(700, 100, 0.1)).toBe(7);
    expect(quantityFromAmount(123.45, 1, 0.01)).toBe(123.45);
  });

  it('is 0 when the amount buys less than one lot', () => {
    expect(quantityFromAmount(0.5, 101873.5, 0.00001)).toBe(0);
  });

  it('refuses amounts, prices and lot sizes that are not positive', () => {
    expect(() => quantityFromAmount(0, 1, 1)).toThrow(RangeError);
    expect(() => quantityFromAmount(1, -1, 1)).toThrow(RangeError);
    expect(() => quantityFromAmount(1, 1, Number.NaN)).toThrow(RangeError);
  });
});

describe('roundToTick', () => {
  it('rounds to the nearest tick of the market precision', () => {
    expect(roundToTick(99837.0312, 2)).toBe(99837.03);
    expect(roundToTick(1.234567, 4)).toBe(1.2346);
    expect(roundToTick(101873.5, 0)).toBe(101874);
  });

  it('rounds a halfway price up, as written in decimal', () => {
    // 98817.295 is stored as 98817.29499…; toFixed(2) would give 98817.29.
    expect(roundToTick(98817.295, 2)).toBe(98817.3);
    expect(roundToTick(1.005, 2)).toBe(1.01);
    expect(roundToTick(1.5e-7, 7)).toBe(2e-7);
  });

  it('refuses a precision that is not a whole number of decimals', () => {
    expect(() => roundToTick(1, -1)).toThrow(RangeError);
    expect(() => roundToTick(1, 1.5)).toThrow(RangeError);
  });
});

describe('margin and liquidation', () => {
  it('reserves quantity × price / leverage', () => {
    expect(requiredMargin(0.05, 101000, 10)).toBe(505);
    expect(requiredMargin(2, 50)).toBe(100);
  });

  it('estimates the liquidation price at half the initial margin', () => {
    expect(estimatedLiquidationPrice('long', 101250, 10)).toBeCloseTo(96187.5, 6);
    expect(estimatedLiquidationPrice('short', 100000, 20)).toBeCloseTo(102500, 6);
  });
});

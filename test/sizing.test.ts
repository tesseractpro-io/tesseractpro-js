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
    expect(roundToTick(99837.0312, { precision: 2, tick_size: null })).toBe(99837.03);
    expect(roundToTick(1.234567, { precision: 4, tick_size: null })).toBe(1.2346);
    expect(roundToTick(101873.5, { precision: 0, tick_size: null })).toBe(101874);
  });

  it('rounds a halfway price up, as written in decimal', () => {
    // 98817.295 is stored as 98817.29499…; toFixed(2) would give 98817.29.
    expect(roundToTick(98817.295, { precision: 2, tick_size: null })).toBe(98817.3);
    expect(roundToTick(1.005, { precision: 2, tick_size: null })).toBe(1.01);
    expect(roundToTick(1.5e-7, { precision: 7, tick_size: null })).toBe(2e-7);
  });

  it('rounds to the price step of a market that has its own', () => {
    const es = { precision: 2, tick_size: 0.25 };
    expect(roundToTick(6843.37, es)).toBe(6843.25);
    expect(roundToTick(6843.38, es)).toBe(6843.5);
    expect(roundToTick(6843.375, es)).toBe(6843.5); // halfway
    expect(roundToTick(6843.5, es)).toBe(6843.5);
  });

  it('returns a value on the price step, without float residue', () => {
    const gc = { precision: 2, tick_size: 0.1 };
    expect(roundToTick(4512.34, gc)).toBe(4512.3);
    // Halfway as written; 45124 * 0.1 is 4512.400000000001 in floats.
    expect(roundToTick(4512.35, gc)).toBe(4512.4);
    expect(roundToTick(0.30000004, { precision: 8, tick_size: 1e-7 })).toBe(0.3);
    expect(roundToTick(1234, { precision: 0, tick_size: 5 })).toBe(1235);
  });

  it('refuses a price step that is not positive', () => {
    expect(() => roundToTick(1, { precision: 2, tick_size: 0 })).toThrow(RangeError);
    expect(() => roundToTick(1, { precision: 2, tick_size: Number.NaN })).toThrow(RangeError);
  });

  it('refuses a precision that is not a whole number of decimals', () => {
    expect(() => roundToTick(1, { precision: -1, tick_size: null })).toThrow(RangeError);
    expect(() => roundToTick(1, { precision: 1.5, tick_size: null })).toThrow(RangeError);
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

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TesseractPro } from '../src/index.js';
import { API_KEY, MockServer } from './support/mock-server.js';
import { fixture, operations } from './support/spec.js';

const LAYOUT = '3f6c1d2e-8a4b-4c3d-9e1f-2a3b4c5d6e7f';
const DRAWING = '0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d';

let mock: MockServer;
let tp: TesseractPro;

beforeAll(async () => {
  mock = await MockServer.start();
  tp = new TesseractPro(API_KEY, { baseUrl: mock.baseUrl });
});
afterEach(() => {
  const violations = [...mock.violations];
  mock.reset();
  expect(violations).toEqual([]);
});
afterAll(() => mock.close());

/**
 * One call per operation of the spec. The test below fails when the spec has an
 * operation without a method here, so a new operation cannot go unnoticed.
 */
const calls: Record<string, { call: () => Promise<unknown>; returns: unknown }> = {
  getMe: { call: () => tp.me(), returns: fixture('Me') },
  listMarkets: {
    call: async () => (await tp.markets.list({ asset_type: 'crypto', q: 'btc', limit: 10 })).data,
    returns: fixture<{ data: unknown }>('MarketPage').data,
  },
  getMarket: { call: () => tp.markets.get('btcusdt'), returns: fixture('Market') },
  listQuotes: {
    call: () => tp.markets.quotes(['btcusdt', 'eurusd']),
    returns: fixture<{ data: unknown }>('QuoteList').data,
  },
  listCandles: {
    call: async () =>
      (await tp.markets.candles('btcusdt', { timeframe: '1h', start: 1765958400000, end: 1766059200000, limit: 2 }))
        .body,
    returns: fixture('CandlePage'),
  },
  listTrades: {
    call: async () => (await tp.markets.trades('btcusdt', { start: 1766055600000, limit: 100 })).body,
    returns: fixture('TradePage'),
  },
  listLayouts: { call: async () => (await tp.layouts.list({ limit: 5 })).body, returns: fixture('LayoutPage') },
  getLayout: { call: () => tp.layouts.get(LAYOUT), returns: fixture('Layout') },
  getChart: { call: () => tp.layouts.charts.get(LAYOUT, 'c1'), returns: fixture('Chart') },
  updateChart: {
    call: () => tp.layouts.charts.update(LAYOUT, 'c1', { market: 'ethusdt', timeframe: '4h' }, { ifMatch: '"v1"' }),
    returns: fixture('Chart'),
  },
  listDrawingTools: {
    call: () => tp.drawingTools.list(),
    returns: fixture<{ data: unknown }>('DrawingToolList').data,
  },
  listDrawings: {
    call: async () => (await tp.drawings.list(LAYOUT, { market: 'btcusdt', timeframe: '1h' })).body,
    returns: fixture('DrawingPage'),
  },
  createDrawing: {
    call: () => tp.drawings.create(LAYOUT, fixture('DrawingCreate')),
    returns: fixture('Drawing'),
  },
  getDrawing: { call: () => tp.drawings.get(DRAWING), returns: fixture('Drawing') },
  updateDrawing: {
    call: () => tp.drawings.update(DRAWING, { hidden: true }, { ifMatch: '"v1"' }),
    returns: fixture('Drawing'),
  },
  deleteDrawing: { call: () => tp.drawings.delete(DRAWING, { ifMatch: '"v1"' }), returns: undefined },
  createRealtimeToken: { call: () => tp.createRealtimeToken(), returns: fixture('RealtimeToken') },
};

describe('operations', () => {
  it('has a method for every operation of the spec', () => {
    expect(Object.keys(calls).sort()).toEqual(operations.map((o) => o.operation.operationId).sort());
  });

  for (const { operation, method, path } of operations) {
    it(`${operation.operationId}: ${method.toUpperCase()} ${path}`, async () => {
      const entry = calls[operation.operationId];
      if (!entry) throw new Error(`no method for ${operation.operationId}`);
      expect(await entry.call()).toEqual(entry.returns);
      expect(mock.requests.map((r) => r.operationId)).toEqual([operation.operationId]);
    });
  }
});

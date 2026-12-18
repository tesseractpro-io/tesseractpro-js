import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TesseractPro } from '../src/index.js';
import { API_KEY, MockServer } from './support/mock-server.js';
import { fixture, operations, responseExample } from './support/spec.js';

const LAYOUT = '3f6c1d2e-8a4b-4c3d-9e1f-2a3b4c5d6e7f';
const DRAWING = '0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d';
const CHART = 'c-7Qm2';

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
 * One call per operation of the spec, with request bodies from the contract's
 * examples. Each call must return the example of the operation's response (the
 * mock server answers with it), unwrapped as the method unwraps it. The test
 * below fails when the spec has an operation without a method here.
 */
const data = (body: unknown) => (typeof body === 'object' && body !== null && 'data' in body ? body.data : undefined);
const calls: Record<string, { call: () => Promise<unknown>; unwrap?: (body: unknown) => unknown }> = {
  getMe: { call: () => tp.me() },
  listMarkets: {
    call: async () => (await tp.markets.list({ asset_type: 'crypto', q: 'btc', limit: 10 })).body,
  },
  getMarket: { call: () => tp.markets.get('btcusdt') },
  listQuotes: { call: () => tp.markets.quotes(['btcusdt', 'eurusd']), unwrap: data },
  listCandles: {
    call: async () =>
      (await tp.markets.candles('btcusdt', { timeframe: '1h', start: 1765958400000, end: 1766059200000, limit: 3 }))
        .body,
  },
  listTrades: { call: async () => (await tp.markets.trades('btcusdt', { start: 1766055600000, limit: 100 })).body },
  listLayouts: { call: async () => (await tp.layouts.list({ limit: 5 })).body },
  getLayout: { call: () => tp.layouts.get(LAYOUT) },
  getChart: { call: () => tp.layouts.charts.get(LAYOUT, CHART) },
  updateChart: { call: () => tp.layouts.charts.update(LAYOUT, CHART, fixture('ChartUpdate'), { ifMatch: '"v1"' }) },
  listDrawingTools: { call: () => tp.drawingTools.list(), unwrap: data },
  listDrawings: { call: async () => (await tp.drawings.list(LAYOUT, { market: 'btcusdt', timeframe: '1h' })).body },
  createDrawing: { call: () => tp.drawings.create(LAYOUT, fixture('DrawingCreate')) },
  getDrawing: { call: () => tp.drawings.get(DRAWING) },
  updateDrawing: { call: () => tp.drawings.update(DRAWING, fixture('DrawingUpdate'), { ifMatch: '"v1"' }) },
  deleteDrawing: { call: () => tp.drawings.delete(DRAWING, { ifMatch: '"v1"' }) },
  createRealtimeToken: { call: () => tp.createRealtimeToken() },
};

describe('operations', () => {
  it('has a method for every operation of the spec', () => {
    expect(Object.keys(calls).sort()).toEqual(operations.map((o) => o.operation.operationId).sort());
  });

  for (const { operation, method, path } of operations) {
    it(`${operation.operationId}: ${method.toUpperCase()} ${path}`, async () => {
      const entry = calls[operation.operationId];
      if (!entry) throw new Error(`no method for ${operation.operationId}`);
      const example = responseExample(operation.operationId);
      expect(await entry.call()).toEqual(entry.unwrap ? entry.unwrap(example) : example);
      expect(mock.requests.map((r) => r.operationId)).toEqual([operation.operationId]);
    });
  }
});

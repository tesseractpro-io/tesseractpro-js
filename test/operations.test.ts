import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TesseractPro } from '../src/index.js';
import { API_KEY, MockServer } from './support/mock-server.js';
import { fixture, operations, responseExample } from './support/spec.js';

const LAYOUT = '3f6c1d2e-8a4b-4c3d-9e1f-2a3b4c5d6e7f';
const DRAWING = '0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d';
const CHART = 'c-7Qm2';
const ACCOUNT = '8a3e5c1f-2b4d-4e6f-9a1b-3c5d7e9f0a2b';
const ORDER = '4f2a9c7e-1b3d-4e5f-8a6b-7c9d0e1f2a3b';
const SCRIPT = '2b7d4c1e-9f3a-4e6b-8c2d-1a5f7e9b3c4d';
const INDICATOR = '6f1e2d3c-4b5a-4968-8778-695a4b3c2d1e';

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
const orders = (body: unknown) =>
  typeof body === 'object' && body !== null && 'orders' in body ? body.orders : undefined;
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
  listViews: { call: () => tp.views.list() },
  getView: { call: () => tp.views.get('current') },
  addViewIndicator: { call: () => tp.views.addIndicator('current', fixture('ChartIndicatorCreate')) },
  setChartView: { call: () => tp.views.setRange('current', { span: '2W' }) },
  listDrawingTools: { call: () => tp.drawingTools.list(), unwrap: data },
  listDrawings: { call: async () => (await tp.drawings.list(LAYOUT, { market: 'btcusdt', timeframe: '1h' })).body },
  createDrawing: { call: () => tp.drawings.create(LAYOUT, fixture('DrawingCreate')) },
  getDrawing: { call: () => tp.drawings.get(DRAWING) },
  updateDrawing: { call: () => tp.drawings.update(DRAWING, fixture('DrawingUpdate'), { ifMatch: '"v1"' }) },
  deleteDrawing: { call: () => tp.drawings.delete(DRAWING, { ifMatch: '"v1"' }) },
  createRealtimeToken: { call: () => tp.createRealtimeToken() },
  listTradingAccounts: { call: () => tp.trading.accounts.list(), unwrap: data },
  createTradingAccount: {
    call: () => tp.trading.accounts.create({ name: 'Breakout plan', market_type: 'futures', initial_balance: 100000 }),
  },
  getTradingAccount: { call: () => tp.trading.accounts.get(ACCOUNT) },
  deleteTradingAccount: { call: () => tp.trading.accounts.delete(ACCOUNT) },
  resetTradingAccount: { call: () => tp.trading.accounts.reset(ACCOUNT) },
  getTradingBalance: { call: () => tp.trading.accounts.balance(ACCOUNT) },
  listPositions: { call: () => tp.trading.positions.list(ACCOUNT), unwrap: data },
  getPosition: { call: () => tp.trading.positions.get(ACCOUNT, 'btcusdt') },
  updatePosition: {
    call: () => tp.trading.positions.update(ACCOUNT, 'btcusdt', { stop_loss_price: 99500, take_profit_price: null }),
  },
  closePosition: { call: () => tp.trading.positions.close(ACCOUNT, 'btcusdt') },
  listOrders: {
    call: async () => (await tp.trading.orders.list(ACCOUNT, { state: 'open', market: 'btcusdt', limit: 50 })).body,
  },
  placeOrder: { call: () => tp.trading.orders.place(ACCOUNT, fixture('OrderCreate')), unwrap: orders },
  getOrder: { call: () => tp.trading.orders.get(ACCOUNT, ORDER) },
  modifyOrder: { call: () => tp.trading.orders.modify(ACCOUNT, ORDER, fixture('OrderUpdate')) },
  cancelOrder: { call: () => tp.trading.orders.cancel(ACCOUNT, ORDER), unwrap: orders },
  listFills: { call: async () => (await tp.trading.fills.list(ACCOUNT, { realized: true, limit: 20 })).body },
  searchDocs: {
    call: () => tp.docs.search('relative strength index', { book: 'tscript', language: 'en', limit: 5 }),
    unwrap: data,
  },
  getDoc: { call: () => tp.docs.get('tscript', { path: 'reference/ta', language: 'nl' }) },
  listScripts: { call: async () => (await tp.scripts.list({ limit: 20 })).body },
  getScript: { call: () => tp.scripts.get(SCRIPT) },
  createScript: { call: () => tp.scripts.create(fixture('ScriptCreate')) },
  updateScript: { call: () => tp.scripts.update(SCRIPT, { name: 'RSI 70/30' }, { ifMatch: '"s1"' }) },
  listIndicators: { call: async () => (await tp.indicators.list({ query: 'vwap' })).body },
  listChartIndicators: { call: () => tp.layouts.charts.indicators.list(LAYOUT, CHART), unwrap: data },
  addIndicator: { call: () => tp.layouts.charts.indicators.add(LAYOUT, CHART, fixture('ChartIndicatorCreate')) },
  removeIndicator: { call: () => tp.layouts.charts.indicators.remove(LAYOUT, CHART, INDICATOR) },
  getIndicatorOutput: { call: () => tp.layouts.charts.indicators.output(LAYOUT, CHART, INDICATOR, { bars: 10 }) },
  checkScript: { call: () => tp.scripts.check('//@version=6\nindicator("RSI")\nplot(ta.rsi(close, 14))\n') },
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

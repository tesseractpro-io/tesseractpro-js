import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  APIError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  ConnectionError,
  NotFoundError,
  OrderRejectedError,
  PermissionError,
  PlanRequiredError,
  PreconditionFailedError,
  RateLimitError,
  ServerError,
  TesseractPro,
  TesseractProError,
  TimeoutError,
  TradingAccountDisabledError,
  TradingDisabledError,
  TradingSuspendedError,
  ValidationError,
} from '../src/index.js';
import { backoffDelay, retryDelay } from '../src/retry.js';
import { API_KEY, MockServer } from './support/mock-server.js';
import { fixture } from './support/spec.js';

const LAYOUT = '3f6c1d2e-8a4b-4c3d-9e1f-2a3b4c5d6e7f';
const DRAWING = '0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d';
const ACCOUNT = '8a3e5c1f-2b4d-4e6f-9a1b-3c5d7e9f0a2b';
const ORDER = '4f2a9c7e-1b3d-4e5f-8a6b-7c9d0e1f2a3b';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

describe('construction', () => {
  it('reads the key from TESSERACTPRO_API_KEY', async () => {
    process.env.TESSERACTPRO_API_KEY = API_KEY;
    try {
      await new TesseractPro(undefined, { baseUrl: mock.baseUrl }).me();
    } finally {
      delete process.env.TESSERACTPRO_API_KEY;
    }
    expect(mock.requests[0]?.headers.authorization).toBe(`Bearer ${API_KEY}`);
  });

  it('refuses to start without a key', () => {
    expect(() => new TesseractPro()).toThrow(TesseractProError);
  });

  it('refuses to start in a browser', () => {
    const scope = globalThis as { window?: unknown };
    scope.window = { document: {} };
    try {
      expect(() => new TesseractPro(API_KEY)).toThrow(/servers only/);
    } finally {
      delete scope.window;
    }
  });

  it('defaults to the production base URL', () => {
    expect(new TesseractPro(API_KEY).baseUrl).toBe('https://api.tesseractpro.io/v1');
  });

  it('sends a User-Agent and exposes the rate-limit headers', async () => {
    await tp.me();
    expect(mock.requests[0]?.headers['user-agent']).toMatch(/^tesseractpro-js\//);
    expect(tp.rateLimit).toEqual({ limit: 600, remaining: 599, reset: 60 });
  });
});

describe('errors', () => {
  const cases = [
    [400, 'invalid-request', BadRequestError],
    [401, 'api-key-expired', AuthenticationError],
    [402, 'plan-required', PlanRequiredError],
    [403, 'api-key-blocked', PermissionError],
    [404, 'not-found', NotFoundError],
    [422, 'unsupported-timeframe', ValidationError],
    [500, 'internal', ServerError],
  ] as const;

  for (const [status, code, ErrorClass] of cases) {
    it(`maps ${status} ${code} to ${ErrorClass.name}`, async () => {
      mock.enqueue('listCandles', mock.problem(status, code));
      const error = await tp.markets.candles('btcusdt', { timeframe: '1h' }).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(ErrorClass);
      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({ status, code, requestId: 'req_test', problem: { code } });
    });
  }

  it('carries the missing scope', async () => {
    mock.enqueue('createDrawing', mock.problem(403, 'insufficient-scope', { scope: 'drawings:write' }));
    await expect(tp.drawings.create(LAYOUT, fixture('DrawingCreate'))).rejects.toMatchObject({
      constructor: PermissionError,
      scope: 'drawings:write',
    });
  });

  it('carries the field errors of validation-failed', async () => {
    const errors = [{ field: 'points', message: 'the tool takes 2 points, got 3' }];
    mock.enqueue('createDrawing', mock.problem(422, 'validation-failed', { errors }));
    await expect(tp.drawings.create(LAYOUT, fixture('DrawingCreate'))).rejects.toMatchObject({
      constructor: ValidationError,
      errors,
    });
  });

  it('carries the current ETag of a failed precondition', async () => {
    mock.enqueue('updateDrawing', mock.problem(412, 'precondition-failed', {}, { ETag: '"v2"' }));
    await expect(tp.drawings.update(DRAWING, { hidden: true }, { ifMatch: '"v1"' })).rejects.toMatchObject({
      constructor: PreconditionFailedError,
      etag: '"v2"',
    });
  });

  it('carries the reason of a rejected order', async () => {
    mock.enqueue('placeOrder', mock.problem(422, 'order-rejected', { reason: 'limit-would-fill' }));
    const error = await tp.trading.orders.place(ACCOUNT, fixture('OrderCreate')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OrderRejectedError);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ status: 422, code: 'order-rejected', reason: 'limit-would-fill' });
  });

  it('keeps validation-failed on a trading write a plain ValidationError', async () => {
    const errors = [{ field: 'price', message: 'required for limit orders' }];
    mock.enqueue('placeOrder', mock.problem(422, 'validation-failed', { errors }));
    const error = await tp.trading.orders.place(ACCOUNT, fixture('OrderCreate')).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(OrderRejectedError);
    expect(error).toMatchObject({ constructor: ValidationError, errors });
  });

  it('maps the trading problem codes to their classes', async () => {
    mock.enqueue(
      'modifyOrder',
      mock.problem(403, 'trading-suspended'),
      mock.problem(403, 'trading-account-disabled'),
      mock.problem(503, 'trading-disabled'),
    );
    const modify = () => tp.trading.orders.modify(ACCOUNT, ORDER, { price: 100500 }, { maxRetries: 0 });
    await expect(modify()).rejects.toMatchObject({ constructor: TradingSuspendedError, status: 403 });
    const disabled = await modify().catch((e: unknown) => e);
    expect(disabled).toBeInstanceOf(TradingAccountDisabledError);
    expect(disabled).toBeInstanceOf(PermissionError);
    const off = await modify().catch((e: unknown) => e);
    expect(off).toBeInstanceOf(TradingDisabledError);
    expect(off).toBeInstanceOf(ServerError);
  });

  it('maps an idempotency conflict', async () => {
    mock.enqueue('createDrawing', mock.problem(409, 'idempotency-in-progress'));
    await expect(tp.drawings.create(LAYOUT, fixture('DrawingCreate'))).rejects.toBeInstanceOf(ConflictError);
  });

  it('maps a response without a problem body by its status', async () => {
    mock.enqueue('getMe', {
      status: 503,
      body: '<html>Service Unavailable</html>',
      headers: { 'Retry-After': '120', 'Content-Type': 'text/html' },
      outsideSpec: true,
    });
    const error = await tp.me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServerError);
    expect(error).toMatchObject({ status: 503, code: undefined, requestId: expect.stringMatching(/^req_/) });
  });
});

describe('retries', () => {
  it('retries a 429 after Retry-After and succeeds', async () => {
    mock.enqueue('getMe', mock.problem(429, 'rate-limited', {}, { 'Retry-After': '0' }));
    expect(await tp.me()).toEqual(fixture('Me'));
    expect(mock.requests).toHaveLength(2);
  });

  it('retries a 503', async () => {
    mock.enqueue('getMarket', mock.problem(503, 'unavailable', {}, { 'Retry-After': '0' }));
    expect(await tp.markets.get('btcusdt')).toEqual(fixture('Market'));
    expect(mock.requests).toHaveLength(2);
  });

  // Real time on purpose: the wait is the behaviour under test, against a real HTTP round trip.
  it('waits as long as Retry-After says', async () => {
    mock.enqueue('getMe', mock.problem(429, 'rate-limited', {}, { 'Retry-After': '1' }));
    const started = Date.now();
    await tp.me();
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
  });

  it('throws RateLimitError with retryAfter once the retries are used up', async () => {
    const limited = mock.problem(429, 'rate-limited', {}, { 'Retry-After': '0' });
    mock.enqueue('getMe', limited, limited, limited);
    await expect(tp.me()).rejects.toMatchObject({ constructor: RateLimitError, retryAfter: 0 });
    expect(mock.requests).toHaveLength(3);
  });

  it('does not wait for a Retry-After beyond a minute', async () => {
    mock.enqueue('getMe', mock.problem(429, 'rate-limited', {}, { 'Retry-After': '600' }));
    await expect(tp.me()).rejects.toMatchObject({ retryAfter: 600 });
    expect(mock.requests).toHaveLength(1);
  });

  it('does not retry other errors', async () => {
    mock.enqueue('getMe', mock.problem(500, 'internal'));
    await expect(tp.me()).rejects.toBeInstanceOf(ServerError);
    expect(mock.requests).toHaveLength(1);
  });

  it('respects maxRetries per request', async () => {
    mock.enqueue('getMe', mock.problem(429, 'rate-limited', {}, { 'Retry-After': '0' }));
    await expect(tp.me({ maxRetries: 0 })).rejects.toBeInstanceOf(RateLimitError);
    expect(mock.requests).toHaveLength(1);
  });

  it('retries a GET after a network error', async () => {
    mock.enqueue('getMe', { status: 200, drop: true });
    expect(await tp.me()).toEqual(fixture('Me'));
    expect(mock.requests).toHaveLength(2);
  });

  it('does not retry a PATCH after a network error, whose outcome is unknown', async () => {
    mock.enqueue('updateDrawing', { status: 200, drop: true });
    await expect(tp.drawings.update(DRAWING, { hidden: true })).rejects.toBeInstanceOf(ConnectionError);
    expect(mock.requests).toHaveLength(1);
  });

  it('retries a PATCH the server refused with 429', async () => {
    mock.enqueue('updateDrawing', mock.problem(429, 'rate-limited', {}, { 'Retry-After': '0' }));
    await tp.drawings.update(DRAWING, { hidden: true });
    expect(mock.requests).toHaveLength(2);
  });

  // The mock answers late in real time; the client's own timer is under test.
  it('times out with TimeoutError', async () => {
    mock.enqueue('getMe', { status: 200, body: fixture('Me'), delay: 500 });
    await expect(tp.me({ timeout: 50, maxRetries: 0 })).rejects.toBeInstanceOf(TimeoutError);
  });

  it('stops when the caller aborts', async () => {
    mock.enqueue('getMe', { status: 200, body: fixture('Me'), delay: 500 });
    const controller = new AbortController();
    const client = new TesseractPro(API_KEY, {
      baseUrl: mock.baseUrl,
      fetch: (input, init) => {
        const response = fetch(input, init);
        controller.abort(new Error('stop'));
        return response;
      },
    });
    await expect(client.me({ signal: controller.signal })).rejects.toThrow('stop');
  });

  it('backs off exponentially with jitter', () => {
    expect(backoffDelay(0, () => 0)).toBe(250);
    expect(backoffDelay(0, () => 1)).toBe(500);
    expect(backoffDelay(2, () => 1)).toBe(2000);
    expect(backoffDelay(10, () => 1)).toBe(8000);
    expect(retryDelay(0, 'Wed, 21 Oct 2015 07:28:30 GMT', Date.parse('Wed, 21 Oct 2015 07:28:00 GMT'))).toBe(30_000);
  });
});

describe('idempotency', () => {
  it('sends a UUIDv4 Idempotency-Key on every POST', async () => {
    await tp.drawings.create(LAYOUT, fixture('DrawingCreate'));
    await tp.createRealtimeToken();
    // Only the POSTs of this test: a request an earlier test aborted can reach the mock late.
    const [a, b] = mock.requests.filter((r) => r.method === 'post').map((r) => r.headers['idempotency-key']);
    expect(a).toMatch(UUID_V4);
    expect(b).toMatch(UUID_V4);
    expect(a).not.toBe(b);
  });

  it('reuses the key across retries', async () => {
    mock.enqueue('createDrawing', mock.problem(503, 'unavailable', {}, { 'Retry-After': '0' }), {
      status: 201,
      drop: true,
    });
    await tp.drawings.create(LAYOUT, fixture('DrawingCreate'));
    const keys = mock.requests.map((r) => r.headers['idempotency-key']);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
  });

  it('uses the caller’s key', async () => {
    await tp.drawings.create(LAYOUT, fixture('DrawingCreate'), { idempotencyKey: 'order-42' });
    expect(mock.requests[0]?.headers['idempotency-key']).toBe('order-42');
  });

  it('sends a key on every trading POST and reuses it when an order is retried', async () => {
    mock.enqueue('placeOrder', mock.problem(503, 'unavailable', {}, { 'Retry-After': '0' }));
    await tp.trading.accounts.create({ name: 'Breakout plan', market_type: 'futures' });
    await tp.trading.accounts.reset(ACCOUNT);
    await tp.trading.orders.place(ACCOUNT, fixture('OrderCreate'));
    await tp.trading.positions.close(ACCOUNT, 'btcusdt', { idempotencyKey: 'close-btc-1' });
    const keys = mock.requests.map((r) => [r.operationId, r.headers['idempotency-key']]);
    expect(keys.map(([op]) => op)).toEqual([
      'createTradingAccount',
      'resetTradingAccount',
      'placeOrder',
      'placeOrder',
      'closePosition',
    ]);
    expect(keys[0]?.[1]).toMatch(UUID_V4);
    expect(keys[1]?.[1]).toMatch(UUID_V4);
    expect(keys[2]?.[1]).toMatch(UUID_V4);
    expect(keys[3]?.[1]).toBe(keys[2]?.[1]);
    expect(keys[4]?.[1]).toBe('close-btc-1');
  });

  it('sends no key on other methods', async () => {
    await tp.drawings.get(DRAWING);
    expect(mock.requests[0]?.headers['idempotency-key']).toBeUndefined();
  });
});

describe('concurrency', () => {
  it('exposes the ETag without putting it in the JSON', async () => {
    const drawing = await tp.drawings.get(DRAWING);
    expect(drawing.etag).toBe('"v1"');
    expect(JSON.parse(JSON.stringify(drawing))).toEqual(fixture('Drawing'));
  });

  it('takes If-Match from a resource read earlier', async () => {
    const chart = await tp.layouts.charts.get(LAYOUT, 'c1');
    await tp.layouts.charts.update(LAYOUT, 'c1', { timeframe: '1D' }, { ifMatch: chart });
    expect(mock.requests[1]?.headers['if-match']).toBe('"v1"');
  });

  it('refuses a resource without an etag as If-Match', async () => {
    await expect(tp.drawings.delete(DRAWING, { ifMatch: { etag: null } })).rejects.toThrow(/no etag/);
    expect(mock.requests).toHaveLength(0);
  });

  it('sends no If-Match unless asked', async () => {
    await tp.drawings.delete(DRAWING);
    expect(mock.requests[0]?.headers['if-match']).toBeUndefined();
  });
});

describe('pagination', () => {
  const page = (ids: string[], next: string | null) => ({
    status: 200,
    body: { data: ids.map((id) => ({ ...fixture<object>('Market'), id })), next_cursor: next },
  });

  it('iterates every item of every page, following next_cursor', async () => {
    mock.enqueue('listMarkets', page(['a1', 'a2'], 'c_2'), page(['b1'], 'c_3'), page(['c1'], null));
    const ids: string[] = [];
    for await (const market of tp.markets.list({ asset_type: 'crypto', limit: 2 })) ids.push(market.id);
    expect(ids).toEqual(['a1', 'a2', 'b1', 'c1']);
    expect(mock.requests.map((r) => r.query.get('cursor'))).toEqual([null, 'c_2', 'c_3']);
    expect(mock.requests.every((r) => r.query.get('asset_type') === 'crypto')).toBe(true);
  });

  it('gives the first page on await and the next on request', async () => {
    mock.enqueue('listMarkets', page(['a1'], 'c_2'), page(['b1'], null));
    const first = await tp.markets.list();
    expect(first.data.map((m) => m.id)).toEqual(['a1']);
    expect(first.hasNextPage()).toBe(true);
    const second = await first.getNextPage();
    expect(second?.data.map((m) => m.id)).toEqual(['b1']);
    expect(second?.hasNextPage()).toBe(false);
    expect(await second?.getNextPage()).toBeNull();
  });

  it('requests nothing until awaited or iterated', async () => {
    let calls = 0;
    const client = new TesseractPro(API_KEY, {
      baseUrl: mock.baseUrl,
      fetch: (input, init) => {
        calls++;
        return fetch(input, init);
      },
    });
    const pending = client.markets.list();
    await Promise.resolve();
    expect(calls).toBe(0);
    await pending;
    await pending;
    expect(calls).toBe(1);
  });

  it('walks candles back in time page by page', async () => {
    const candle = fixture<{ time: number }>('Candle');
    const candles = (times: number[], next: string | null) => ({
      status: 200,
      body: { market: 'btcusdt', timeframe: '1h', data: times.map((time) => ({ ...candle, time })), next_cursor: next },
    });
    mock.enqueue('listCandles', candles([3, 4], 'older'), candles([1, 2], null));
    const pages: number[][] = [];
    for await (const p of tp.markets.candles('btcusdt', { timeframe: '1h', limit: 2 }).pages()) {
      pages.push(p.data.map((c) => c.time));
      expect(p.body.timeframe).toBe('1h');
    }
    expect(pages).toEqual([
      [3, 4],
      [1, 2],
    ]);
    expect(mock.requests[1]?.query.get('timeframe')).toBe('1h');
  });

  it('sends the markets of a quote request comma-separated', async () => {
    await tp.markets.quotes(['btcusdt', 'eurusd']);
    expect(mock.requests[0]?.query.get('markets')).toBe('btcusdt,eurusd');
  });
});

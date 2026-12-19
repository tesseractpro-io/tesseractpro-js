import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_KEY, MockServer } from './support/mock-server.js';
import { responseExample } from './support/spec.js';

// The REST examples run against the mock server; the realtime examples run
// until interrupted and are covered by the type check of examples/.

let mock: MockServer;

beforeAll(async () => {
  mock = await MockServer.start();
  vi.stubEnv('TESSERACTPRO_API_KEY', API_KEY);
  vi.stubEnv('TESSERACTPRO_BASE_URL', mock.baseUrl);
});
afterEach(() => {
  const violations = [...mock.violations];
  mock.reset();
  expect(violations).toEqual([]);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await mock.close();
});

// The output the README shows for a command: the lines after it in its code block.
function readmeOutput(command: string): string[] {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const start = readme.indexOf(`$ TESSERACTPRO_API_KEY=tpro_… ${command}\n`);
  if (start < 0) throw new Error(`README shows no output of ${command}`);
  const block = readme.slice(readme.indexOf('\n', start) + 1, readme.indexOf('\n```', start));
  return block.split('\n');
}

async function run(example: string): Promise<string[]> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await import(`../examples/${example}`);
    return log.mock.calls.map((args) => args.join(' '));
  } finally {
    log.mockRestore();
  }
}

describe('examples', () => {
  it('candles.ts prints the candles, as the README shows', async () => {
    const lines = await run('candles.ts');
    expect(lines).toHaveLength(responseExample<{ data: unknown[] }>('listCandles')?.data.length ?? -1);
    expect(lines).toEqual(readmeOutput('node examples/candles.ts'));
    expect(mock.requests[0]?.query.get('timeframe')).toBe('1h');
  });

  it('draw.ts draws a trend line through two lows', async () => {
    const lines = await run('draw.ts');
    expect(lines).toEqual(readmeOutput('node examples/draw.ts'));
    const create = mock.requests.find((r) => r.operationId === 'createDrawing');
    expect(create?.body).toEqual({
      market: 'btcusdt',
      timeframe: '1h',
      tool_id: '7f0c6a52-2b8e-4c41-9a51-0d2f3c8e9b10',
      points: [
        { time: 1766048400000, price: 100980.4 },
        { time: 1766052000000, price: 101310 },
      ],
    });
  });

  it('orders.ts places a limit order sized from an amount on the market grid, moves it and cancels it', async () => {
    const lines = await run('orders.ts');
    expect(lines).toEqual(readmeOutput('node examples/orders.ts'));
    const trading = mock.requests.filter((r) => r.path.startsWith('/v1/trading/'));
    expect(trading.map((r) => r.operationId)).toEqual([
      'listTradingAccounts',
      'placeOrder',
      'modifyOrder',
      'cancelOrder',
    ]);
    // 1000 USDT at 101873.5 is 0.0098161 BTC, 0.00981 on the 0.00001 lot; prices on the 0.01 tick.
    expect(trading[1]?.body).toEqual({
      market: 'btcusdt',
      side: 'buy',
      type: 'limit',
      quantity: 0.00981,
      price: 99836.03,
    });
    expect(trading[2]?.body).toEqual({ price: 98817.3 });
  });

  it('orders.ts reports the reason of a rejected order', async () => {
    mock.enqueue('placeOrder', mock.problem(422, 'order-rejected', { reason: 'insufficient-margin' }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.resetModules();
      expect(await run('orders.ts')).toEqual([]);
      expect(error.mock.calls).toEqual([['rejected: insufficient-margin']]);
    } finally {
      error.mockRestore();
    }
  });

  it('position.ts opens a position, sets its stop loss and take profit from the entry, and closes it', async () => {
    mock.enqueue('getPosition', mock.problem(404, 'not-found'));
    const lines = await run('position.ts');
    expect(lines).toEqual(readmeOutput('node examples/position.ts'));
    const trading = mock.requests.filter((r) => r.path.startsWith('/v1/trading/'));
    expect(trading.map((r) => r.operationId)).toEqual([
      'listTradingAccounts',
      'placeOrder',
      'getPosition',
      'getPosition',
      'updatePosition',
      'closePosition',
    ]);
    expect(trading[1]?.body).toEqual({ market: 'btcusdt', side: 'buy', type: 'market', quantity: 0.00981 });
    // The example position entered at 101250.
    expect(trading[4]?.body).toEqual({ stop_loss_price: 99225, take_profit_price: 105300 });
  });
});

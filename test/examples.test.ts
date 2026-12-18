import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_KEY, MockServer } from './support/mock-server.js';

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
  it('candles.ts prints the candles', async () => {
    const lines = await run('candles.ts');
    expect(lines).toEqual([
      '2025-12-18T10:00:00.000Z O 101200 H 101600 L 101100 C 101500 V 1022.7',
      '2025-12-18T11:00:00.000Z O 101500 H 101950 L 101420.5 C 101873.5 V 812.4 (forming)',
    ]);
    expect(mock.requests[0]?.query.get('timeframe')).toBe('1h');
  });

  it('draw.ts draws a trend line through two lows', async () => {
    const lines = await run('draw.ts');
    expect(lines).toEqual(['drew 0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d on Crypto, btcusdt 1h']);
    const create = mock.requests.find((r) => r.operationId === 'createDrawing');
    expect(create?.body).toEqual({
      market: 'btcusdt',
      timeframe: '1h',
      tool_id: '7f0c6a52-2b8e-4c41-9a51-0d2f3c8e9b10',
      points: [
        { time: 1766052000000, price: 101100 },
        { time: 1766055600000, price: 101420.5 },
      ],
    });
  });
});

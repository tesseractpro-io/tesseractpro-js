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
});

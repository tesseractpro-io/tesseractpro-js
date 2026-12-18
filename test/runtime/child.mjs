// Run by smoke.mjs on the runtime under test.
import { createRequire } from 'node:module';
import * as esm from '../../dist/index.js';

const cjs = createRequire(import.meta.url)('../../dist/index.cjs');
const runtime = globalThis.Deno
  ? `deno ${globalThis.Deno.version.deno}`
  : globalThis.Bun
    ? `bun ${globalThis.Bun.version}`
    : `node ${process.version}`;

for (const [format, { TesseractPro, SubscriptionPermissionError }] of [
  ['esm', esm],
  ['cjs', cjs],
]) {
  const tp = new TesseractPro(undefined, { baseUrl: process.env.SMOKE_BASE_URL });
  const me = await tp.me(); // the first attempt gets a 429 and is retried
  if (me.plan !== 'pro') throw new Error('unexpected /me');

  const realtime = await tp.realtime({ minReconnectDelay: 10 });
  const [event] = await realtime.quotes('btcusdt').once('event');
  if (event.type !== 'quote' || event.data.market !== 'btcusdt') throw new Error('unexpected event');
  let refused = false;
  try {
    realtime.drawings();
  } catch (error) {
    refused = error instanceof SubscriptionPermissionError;
  }
  if (!refused) throw new Error('drawings() without the scope was not refused');
  realtime.close();
  console.log(`ok ${runtime} ${format}: request with retry, realtime quote ${event.data.price}`);
}

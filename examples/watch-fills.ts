// Follows the fills on every paper trading account of the key's owner, made in
// the app or through the API. Runs until interrupted.
//
//   TESSERACTPRO_API_KEY=tpro_… node examples/watch-fills.ts
//
// The channel keeps no history: on `resync` (once subscribed, and after every
// reconnect) the latest fills are read over REST instead. The key needs
// trading:read.

import { type Fill, NotFoundError, TesseractPro } from '@tesseractpro/api';

const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });
const realtime = await tp.realtime();
realtime.on('error', (error) => console.error(error.message));

const print = (fill: Fill) => {
  const pnl = fill.realized_pnl === 0 ? '' : ` realized ${fill.realized_pnl}`;
  console.log(`${fill.created_at} ${fill.market} ${fill.side} ${fill.quantity} at ${fill.price}${pnl}`);
};

const fills = realtime.fills();
fills.on('error', (error) => console.error(error.message));
fills.on('event', ({ data }) => print(data.fill));
fills.on('resync', async () => {
  try {
    for (const account of await tp.trading.accounts.list()) {
      // An account deleted in the meantime (in the app, or by another script) is skipped.
      const page = await tp.trading.fills.list(account.id, { limit: 5 }).catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      });
      if (!page) continue;
      console.log(`latest fills of ${account.name}:`);
      for (const fill of page.data.reverse()) print(fill);
    }
  } catch (error) {
    console.error(`re-reading the fills failed: ${error instanceof Error ? error.message : String(error)}`);
  }
});

process.on('SIGINT', () => {
  realtime.close();
  process.exit(0);
});

// Streams the quotes of three markets. Runs until interrupted.
//
//   TESSERACTPRO_API_KEY=tpro_… MARKETS=btcusdt,ethusdt,eurusd node examples/quotes.ts
//
// The key needs market:read.

import { TesseractPro } from '@tesseractpro/api';

const markets = (process.env.MARKETS ?? 'btcusdt,ethusdt,eurusd').split(',');
const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });
const realtime = await tp.realtime();
realtime.on('error', (error) => console.error(error.message));

for (const market of markets) {
  const quotes = realtime.quotes(market);
  quotes.on('error', (error) => console.error(error.message));
  quotes.on('event', ({ data: quote }) => {
    const change = quote.change_24h_percent === null ? '' : ` (${quote.change_24h_percent.toFixed(2)}% 24h)`;
    console.log(`${quote.market} ${quote.price ?? '-'}${change}`);
  });
}

process.on('SIGINT', () => {
  realtime.close();
  process.exit(0);
});

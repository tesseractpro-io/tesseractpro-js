// Prints the last 100 one-hour candles of a market.
//
//   TESSERACTPRO_API_KEY=tpro_… MARKET=btcusdt node examples/candles.ts

import { TesseractPro } from '@tesseractpro/api';

const market = process.env.MARKET ?? 'btcusdt';
const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });

const page = await tp.markets.candles(market, { timeframe: '1h', limit: 100 });
for (const candle of page.data) {
  const time = new Date(candle.time).toISOString();
  const forming = candle.closed ? '' : ' (forming)';
  console.log(
    `${time} O ${candle.open} H ${candle.high} L ${candle.low} C ${candle.close} V ${candle.volume}${forming}`,
  );
}

// Places a paper buy limit order 2% below the market, moves it to 3% below,
// then cancels it. The open app shows each step at once.
//
//   TESSERACTPRO_API_KEY=tpro_… ACCOUNT_ID=<uuid> MARKET=btcusdt AMOUNT=1000 node examples/orders.ts
//
// AMOUNT is the order's size in the quote currency; the quantity is rounded down
// to the market's lot size. Without ACCOUNT_ID the newest paper trading account
// is used. The key needs market:read and trading:write.

import { OrderRejectedError, quantityFromAmount, roundToTick, TesseractPro } from '@tesseractpro/api';

const marketId = process.env.MARKET ?? 'btcusdt';
const amount = Number(process.env.AMOUNT ?? 1000);
const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });

const accountId = process.env.ACCOUNT_ID ?? (await tp.trading.accounts.list())[0]?.id;
if (!accountId) throw new Error('no paper trading account: create one in the app or with tp.trading.accounts.create');

const market = await tp.markets.get(marketId);
if (market.lot_size == null || market.min_quantity == null) throw new Error(`${market.id} cannot be traded`);
const [quote] = await tp.markets.quotes([market.id]);
if (!quote?.price) throw new Error(`${market.id} has no price`);

const quantity = quantityFromAmount(amount, quote.price, market.lot_size);
if (quantity < market.min_quantity) {
  throw new Error(`${amount} buys ${quantity}, less than the minimum of ${market.min_quantity}`);
}

try {
  const [order] = await tp.trading.orders.place(accountId, {
    market: market.id,
    side: 'buy',
    type: 'limit',
    quantity,
    price: roundToTick(quote.price * 0.98, market.precision),
  });
  if (!order) throw new Error('no order in the answer');
  console.log(`placed ${order.side} ${order.type} ${order.quantity} ${order.market} at ${order.price}: ${order.id}`);

  const moved = await tp.trading.orders.modify(accountId, order.id, {
    price: roundToTick(quote.price * 0.97, market.precision),
  });
  console.log(`moved to ${moved.price}`);

  const cancelled = await tp.trading.orders.cancel(accountId, order.id);
  for (const o of cancelled) console.log(`${o.status} ${o.id}`);
} catch (error) {
  if (error instanceof OrderRejectedError) console.error(`rejected: ${error.reason}`);
  else throw error;
}

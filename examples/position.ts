// Opens a paper long position with a market order, protects it with a stop
// loss 2% below and a take profit 4% above its entry, then closes it.
//
//   TESSERACTPRO_API_KEY=tpro_… ACCOUNT_ID=<uuid> MARKET=btcusdt AMOUNT=1000 node examples/position.ts
//
// Without ACCOUNT_ID the newest paper trading account is used. Market orders
// need an open market. The key needs market:read and trading:write.

import { NotFoundError, type Position, quantityFromAmount, roundToTick, TesseractPro } from '@tesseractpro/api';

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

const [order] = await tp.trading.orders.place(accountId, { market: market.id, side: 'buy', type: 'market', quantity });
console.log(`placed market buy ${order?.quantity} ${market.id}`);

// A market order fills at the next live price, usually within a second.
let position: Position | undefined;
for (let attempt = 0; !position; attempt++) {
  try {
    position = await tp.trading.positions.get(accountId, market.id);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    if (attempt === 20) throw new Error('the market order did not fill within 10 seconds');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
console.log(`${position.side} ${position.quantity} ${position.market} at ${position.entry_price}`);

const protectedPosition = await tp.trading.positions.update(accountId, market.id, {
  stop_loss_price: roundToTick(position.entry_price * 0.98, market.precision),
  take_profit_price: roundToTick(position.entry_price * 1.04, market.precision),
});
console.log(`stop loss ${protectedPosition.stop_loss?.price}, take profit ${protectedPosition.take_profit?.price}`);

const closing = await tp.trading.positions.close(accountId, market.id);
console.log(`closing with ${closing.side} ${closing.type} ${closing.quantity}: ${closing.id}`);

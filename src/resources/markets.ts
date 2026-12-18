import type { RequestOptions, TesseractPro } from '../client.js';
import { PagePromise } from '../pagination.js';
import type {
  Candle,
  CandlePage,
  ListCandlesParams,
  ListMarketsParams,
  ListTradesParams,
  Market,
  MarketId,
  MarketPage,
  Quote,
  QuoteList,
  Trade,
  TradePage,
} from '../types.js';

/** Markets, quotes, candles and trades. Scope `market:read`. */
export class Markets {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** Active markets, ordered by identifier (`listMarkets`). */
  list(params: Omit<ListMarketsParams, 'cursor'> = {}, options?: RequestOptions): PagePromise<Market, MarketPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<MarketPage>({
            method: 'GET',
            path: '/markets',
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /** One active market (`getMarket`). */
  async get(market: MarketId, options?: RequestOptions): Promise<Market> {
    return (
      await this.#client.request<Market>({ method: 'GET', path: `/markets/${encodeURIComponent(market)}`, options })
    ).data;
  }

  /** Latest price and 24-hour change of up to 50 markets, in request order (`listQuotes`). */
  async quotes(markets: readonly MarketId[], options?: RequestOptions): Promise<Quote[]> {
    return (await this.#client.request<QuoteList>({ method: 'GET', path: '/quotes', query: { markets }, options })).data
      .data;
  }

  /**
   * Candles of a market on one timeframe (`listCandles`). Pages walk back in time:
   * the first page holds the newest `limit` bars before `end`, each next page the
   * bars before those. Bars within a page are oldest first.
   */
  candles(
    market: MarketId,
    params: Omit<ListCandlesParams, 'cursor'>,
    options?: RequestOptions,
  ): PagePromise<Candle, CandlePage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<CandlePage>({
            method: 'GET',
            path: `/markets/${encodeURIComponent(market)}/candles`,
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /** Recorded trades in `[start, end)`, oldest first (`listTrades`). */
  trades(
    market: MarketId,
    params: Omit<ListTradesParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<Trade, TradePage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<TradePage>({
            method: 'GET',
            path: `/markets/${encodeURIComponent(market)}/trades`,
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }
}

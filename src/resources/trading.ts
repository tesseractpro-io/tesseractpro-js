import type { CreateOptions, RequestOptions, TesseractPro } from '../client.js';
import { PagePromise } from '../pagination.js';
import type {
  CancelledOrders,
  Fill,
  FillPage,
  ListFillsParams,
  ListOrdersParams,
  MarketId,
  Order,
  OrderCreate,
  OrderPage,
  OrderPlacement,
  OrderUpdate,
  Position,
  PositionList,
  PositionUpdate,
  TradingAccount,
  TradingAccountCreate,
  TradingAccountList,
  TradingBalance,
} from '../types.js';

const accountPath = (accountId: string) => `/trading/accounts/${encodeURIComponent(accountId)}`;

/** Paper trading accounts and their balances. Scopes `trading:read` and `trading:write`. */
export class TradingAccounts {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The caller's paper trading accounts, newest first (`listTradingAccounts`). */
  async list(options?: RequestOptions): Promise<TradingAccount[]> {
    return (await this.#client.request<TradingAccountList>({ method: 'GET', path: '/trading/accounts', options })).data
      .data;
  }

  /** Creates a paper account with play money (`createTradingAccount`). */
  async create(body: TradingAccountCreate, options?: CreateOptions): Promise<TradingAccount> {
    return (await this.#client.request<TradingAccount>({ method: 'POST', path: '/trading/accounts', body, options }))
      .data;
  }

  /** One paper trading account (`getTradingAccount`). */
  async get(accountId: string, options?: RequestOptions): Promise<TradingAccount> {
    return (await this.#client.request<TradingAccount>({ method: 'GET', path: accountPath(accountId), options })).data;
  }

  /** Deletes the account with all its orders, positions and history (`deleteTradingAccount`). */
  async delete(accountId: string, options?: RequestOptions): Promise<void> {
    await this.#client.request<undefined>({ method: 'DELETE', path: accountPath(accountId), options });
  }

  /**
   * Starts the account over (`resetTradingAccount`): closes its positions, cancels its orders,
   * clears its history and restores the initial balance. A liquidated account becomes active again.
   */
  async reset(accountId: string, options?: CreateOptions): Promise<TradingAccount> {
    return (
      await this.#client.request<TradingAccount>({ method: 'POST', path: `${accountPath(accountId)}/reset`, options })
    ).data;
  }

  /** The account's balance at the latest price (`getTradingBalance`). */
  async balance(accountId: string, options?: RequestOptions): Promise<TradingBalance> {
    return (
      await this.#client.request<TradingBalance>({ method: 'GET', path: `${accountPath(accountId)}/balance`, options })
    ).data;
  }
}

/** Open positions: at most one per market and account. */
export class Positions {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The account's open positions, ordered by market (`listPositions`). */
  async list(accountId: string, options?: RequestOptions): Promise<Position[]> {
    return (
      await this.#client.request<PositionList>({ method: 'GET', path: `${accountPath(accountId)}/positions`, options })
    ).data.data;
  }

  /** The open position in one market (`getPosition`); `NotFoundError` when there is none. */
  async get(accountId: string, market: MarketId, options?: RequestOptions): Promise<Position> {
    return (await this.#client.request<Position>({ method: 'GET', path: positionPath(accountId, market), options }))
      .data;
  }

  /**
   * Sets, moves or removes the position's stop loss and take profit (`updatePosition`).
   * A field left out keeps its order; `null` removes it.
   */
  async update(accountId: string, market: MarketId, body: PositionUpdate, options?: RequestOptions): Promise<Position> {
    return (
      await this.#client.request<Position>({ method: 'PATCH', path: positionPath(accountId, market), body, options })
    ).data;
  }

  /**
   * Closes the whole position at the market price (`closePosition`) and returns the closing
   * order. When the position is already gone the request fails with `NotFoundError` and
   * nothing opens on the other side.
   */
  async close(accountId: string, market: MarketId, options?: CreateOptions): Promise<Order> {
    return (
      await this.#client.request<Order>({ method: 'POST', path: `${positionPath(accountId, market)}/close`, options })
    ).data;
  }
}

function positionPath(accountId: string, market: MarketId): string {
  return `${accountPath(accountId)}/positions/${encodeURIComponent(market)}`;
}

/** Orders: open orders and the order history. */
export class Orders {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /**
   * Open orders, oldest first (`state: 'open'`, the default), or the order history, most
   * recently changed first (`state: 'closed'`) (`listOrders`).
   */
  list(
    accountId: string,
    params: Omit<ListOrdersParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<Order, OrderPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<OrderPage>({
            method: 'GET',
            path: `${accountPath(accountId)}/orders`,
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /**
   * Places a paper order (`placeOrder`). Returns the new order, or for an `oco` both orders,
   * the limit order first. A refusal throws `OrderRejectedError` with its `reason`.
   */
  async place(accountId: string, body: OrderCreate, options?: CreateOptions): Promise<Order[]> {
    return (
      await this.#client.request<OrderPlacement>({
        method: 'POST',
        path: `${accountPath(accountId)}/orders`,
        body,
        options,
      })
    ).data.orders;
  }

  /** One order (`getOrder`). */
  async get(accountId: string, orderId: string, options?: RequestOptions): Promise<Order> {
    return (await this.#client.request<Order>({ method: 'GET', path: orderPath(accountId, orderId), options })).data;
  }

  /** Moves an open order to new prices (`modifyOrder`); quantity, side and type cannot change. */
  async modify(accountId: string, orderId: string, body: OrderUpdate, options?: RequestOptions): Promise<Order> {
    return (await this.#client.request<Order>({ method: 'PATCH', path: orderPath(accountId, orderId), body, options }))
      .data;
  }

  /**
   * Cancels an open order (`cancelOrder`) and returns it with the other orders of its group
   * that were cancelled with it. Cancelling a cancelled order returns it again.
   */
  async cancel(accountId: string, orderId: string, options?: RequestOptions): Promise<Order[]> {
    return (
      await this.#client.request<CancelledOrders>({ method: 'DELETE', path: orderPath(accountId, orderId), options })
    ).data.orders;
  }
}

function orderPath(accountId: string, orderId: string): string {
  return `${accountPath(accountId)}/orders/${encodeURIComponent(orderId)}`;
}

/** Fills, newest first. */
export class Fills {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The account's fills, newest first (`listFills`); `realized: true` for the fills that reduced or closed a position only, a close at the entry price included. */
  list(
    accountId: string,
    params: Omit<ListFillsParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<Fill, FillPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<FillPage>({
            method: 'GET',
            path: `${accountPath(accountId)}/fills`,
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }
}

/**
 * Paper trading: accounts with play money at live prices; nothing reaches a real broker.
 * Reads need `trading:read`, changes `trading:write`. Every `POST` carries an `Idempotency-Key`,
 * reused on retries, so a retried order is placed once.
 */
export class Trading {
  readonly accounts: TradingAccounts;
  readonly positions: Positions;
  readonly orders: Orders;
  readonly fills: Fills;

  constructor(client: TesseractPro) {
    this.accounts = new TradingAccounts(client);
    this.positions = new Positions(client);
    this.orders = new Orders(client);
    this.fills = new Fills(client);
  }
}

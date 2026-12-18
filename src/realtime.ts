import { Centrifuge, type Subscription, UnauthorizedError } from 'centrifuge';
import type { TesseractPro } from './client.js';
import {
  AuthenticationError,
  PERMISSION_DENIED,
  PermissionError,
  PlanRequiredError,
  RealtimeError,
  realtimeError,
  SUBSCRIPTION_LIMIT,
  SubscriptionPermissionError,
  type TesseractProError,
} from './errors.js';
import { parseTimeframe } from './timeframe.js';
import type { CandleEvent, DrawingEvent, LayoutEvent, MarketId, QuoteEvent, TradesEvent } from './types.js';

/** Event types each channel delivers. Other types are skipped: new ones may be added within v1. */
export const EVENT_TYPES = {
  quotes: ['quote'],
  candles: ['candle'],
  trades: ['trades'],
  layouts: ['layout.created', 'layout.updated', 'layout.deleted'],
  drawings: ['drawing.created', 'drawing.updated', 'drawing.deleted', 'drawings.cleared'],
} as const satisfies Record<string, readonly RealtimeEventType[]>;

type RealtimeEventType = (QuoteEvent | CandleEvent | TradesEvent | LayoutEvent | DrawingEvent)['type'];

export interface RealtimeOptions {
  /**
   * The WebSocket class. Defaults to the global `WebSocket` (Node 22+, Bun, Deno),
   * and on Node 20 to the `ws` package.
   */
  websocket?: unknown;
  /** Milliseconds before the first reconnect attempt. */
  minReconnectDelay?: number;
  /** Upper bound of the reconnect backoff, in milliseconds. */
  maxReconnectDelay?: number;
  /** Milliseconds to wait for replies of the server. */
  timeout?: number;
}

type EventMap = Record<string, unknown[]>;
type Listener<A extends unknown[]> = (...args: A) => void;

/** A minimal typed event emitter. Events without listeners are dropped. */
class Emitter<E extends EventMap> {
  readonly #listeners: { [K in keyof E]?: Set<Listener<E[K]>> } = {};

  on<K extends keyof E>(event: K, listener: Listener<E[K]>): this {
    let set = this.#listeners[event];
    if (!set) {
      set = new Set();
      this.#listeners[event] = set;
    }
    set.add(listener);
    return this;
  }

  /** Resolves with the arguments of the next `event`. */
  once<K extends keyof E>(event: K): Promise<E[K]> {
    return new Promise((resolve) => {
      const listener: Listener<E[K]> = (...args) => {
        this.off(event, listener);
        resolve(args);
      };
      this.on(event, listener);
    });
  }

  off<K extends keyof E>(event: K, listener: Listener<E[K]>): this {
    this.#listeners[event]?.delete(listener);
    return this;
  }

  protected emit<K extends keyof E>(event: K, ...args: E[K]): void {
    for (const listener of this.#listeners[event] ?? []) listener(...args);
  }
}

export interface UnsubscribedInfo {
  code: number;
  reason: string;
}

export interface SubscriptionEvents<E> extends EventMap {
  /** A typed event of the channel. */
  event: [E];
  /**
   * The subscription came back after a gap and missed publications could not be
   * recovered: re-read the state over REST.
   */
  resync: [];
  subscribed: [];
  unsubscribed: [UnsubscribedInfo];
  /** `SubscriptionPermissionError` (103), `SubscriptionLimitError` (1429) or another `RealtimeError`. */
  error: [RealtimeError];
}

/** A subscription to one channel, delivering the channel's typed events. */
export class RealtimeSubscription<E extends { type: string }> extends Emitter<SubscriptionEvents<E>> {
  readonly channel: string;
  readonly #sub: Subscription;

  constructor(sub: Subscription, types: readonly string[]) {
    super();
    this.channel = sub.channel;
    this.#sub = sub;
    const known = new Set(types);
    const isEvent = (data: unknown): data is E =>
      typeof data === 'object' &&
      data !== null &&
      'type' in data &&
      typeof data.type === 'string' &&
      known.has(data.type);
    let subscribedBefore = false;

    sub.on('publication', (ctx) => {
      if (isEvent(ctx.data)) this.emit('event', ctx.data);
    });
    sub.on('subscribed', (ctx) => {
      // Market channels keep no history, so every resubscribe is a gap; account
      // channels recover up to 10 minutes and report `recovered: false` past that.
      if (subscribedBefore && !(ctx.wasRecovering && ctx.recovered)) this.emit('resync');
      subscribedBefore = true;
      this.emit('subscribed');
    });
    sub.on('error', (ctx) => {
      this.emit('error', realtimeError(ctx.error.code, ctx.error.message, this.channel));
    });
    sub.on('unsubscribed', (ctx) => {
      if (ctx.code === PERMISSION_DENIED || ctx.code === SUBSCRIPTION_LIMIT) {
        this.emit('error', realtimeError(ctx.code, ctx.reason, this.channel));
      }
      this.emit('unsubscribed', { code: ctx.code, reason: ctx.reason });
    });
  }

  /** `unsubscribed`, `subscribing` or `subscribed`. */
  get state(): string {
    return this.#sub.state;
  }

  /** Subscribes again after {@link unsubscribe} or a refusal. */
  subscribe(): this {
    this.#sub.subscribe();
    return this;
  }

  unsubscribe(): this {
    this.#sub.unsubscribe();
    return this;
  }

  /** Resolves once subscribed; rejects when the subscription ends instead. */
  ready(timeout?: number): Promise<void> {
    return this.#sub.ready(timeout);
  }
}

export interface RealtimeEvents extends EventMap {
  connected: [];
  disconnected: [UnsubscribedInfo];
  /** Transport errors (`RealtimeError`) and refused token refreshes (`APIError`). */
  error: [TesseractProError];
}

/**
 * A realtime connection. Create it with `client.realtime()`; tokens are fetched
 * from `POST /realtime/token` and refreshed before they expire.
 */
export class Realtime extends Emitter<RealtimeEvents> {
  readonly #centrifuge: Centrifuge;
  readonly #channels: readonly string[];
  readonly #subscriptions = new Map<string, RealtimeSubscription<{ type: string }>>();

  private constructor(centrifuge: Centrifuge, channels: readonly string[]) {
    super();
    this.#centrifuge = centrifuge;
    this.#channels = channels;
    centrifuge.on('connected', () => this.emit('connected'));
    centrifuge.on('disconnected', (ctx) => this.emit('disconnected', { code: ctx.code, reason: ctx.reason }));
    centrifuge.on('error', (ctx) => this.emit('error', new RealtimeError(ctx.error.code, ctx.error.message)));
  }

  /** @internal Use `client.realtime()`. */
  static async connect(client: TesseractPro, options: RealtimeOptions): Promise<Realtime> {
    const first = await client.createRealtimeToken();
    // Node 20 has no global WebSocket; `ws` is loaded only there, so other runtimes never import it.
    const websocket =
      options.websocket ??
      (typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : (await import('ws')).default);
    let realtime: Realtime | undefined;
    const centrifuge = new Centrifuge(first.websocket_url, {
      token: first.token,
      websocket,
      name: 'tesseractpro-js',
      ...(options.minReconnectDelay !== undefined && { minReconnectDelay: options.minReconnectDelay }),
      ...(options.maxReconnectDelay !== undefined && { maxReconnectDelay: options.maxReconnectDelay }),
      ...(options.timeout !== undefined && { timeout: options.timeout }),
      getToken: async () => {
        try {
          return (await client.createRealtimeToken()).token;
        } catch (error) {
          // A key that no longer gets tokens (revoked, blocked, plan lapsed) ends the
          // connection; other failures are retried by the Centrifugo client.
          if (
            error instanceof AuthenticationError ||
            error instanceof PermissionError ||
            error instanceof PlanRequiredError
          ) {
            realtime?.emit('error', error);
            throw new UnauthorizedError(error.message);
          }
          throw error;
        }
      },
    });
    realtime = new Realtime(centrifuge, first.channels);
    centrifuge.connect();
    return realtime;
  }

  /** `disconnected`, `connecting` or `connected`. */
  get state(): string {
    return this.#centrifuge.state;
  }

  /** Resolves once connected. */
  ready(timeout?: number): Promise<void> {
    return this.#centrifuge.ready(timeout);
  }

  /** Quotes of one market (`api_quotes`), at most 4 a second while the price moves. */
  quotes(market: MarketId): RealtimeSubscription<QuoteEvent> {
    return this.#subscribe(`api_quotes:${market}`, EVENT_TYPES.quotes);
  }

  /** The forming candle of a market and timeframe (`api_candles`); a closing bar arrives with `closed: true`. */
  candles(market: MarketId, timeframe: string): RealtimeSubscription<CandleEvent> {
    parseTimeframe(timeframe);
    return this.#subscribe(`api_candles:${market}:${timeframe}`, EVENT_TYPES.candles);
  }

  /** Trade batches of a market that records trades (`api_trades`). */
  trades(market: MarketId): RealtimeSubscription<TradesEvent> {
    return this.#subscribe(`api_trades:${market}`, EVENT_TYPES.trades);
  }

  /** Layout events of the key's owner (`api_layouts`). Scope `layouts:read`. */
  layouts(): RealtimeSubscription<LayoutEvent> {
    return this.#subscribe(this.#ownChannel('api_layouts', 'layouts:read'), EVENT_TYPES.layouts);
  }

  /** Drawing events of the key's owner (`api_drawings`). Scope `drawings:read`. */
  drawings(): RealtimeSubscription<DrawingEvent> {
    return this.#subscribe(this.#ownChannel('api_drawings', 'drawings:read'), EVENT_TYPES.drawings);
  }

  /** Closes the connection and ends every subscription. */
  close(): void {
    this.#centrifuge.disconnect();
  }

  // The token lists the account channels the key may read, with the owner's user id.
  #ownChannel(namespace: string, scope: string): string {
    const channel = this.#channels.find((c) => c.startsWith(`${namespace}:`) && !c.includes('{'));
    if (!channel) {
      throw new SubscriptionPermissionError(PERMISSION_DENIED, `the key lacks the ${scope} scope`, namespace);
    }
    return channel;
  }

  #subscribe<E extends { type: string }>(channel: string, types: readonly string[]): RealtimeSubscription<E> {
    const existing = this.#subscriptions.get(channel);
    if (existing) return existing as RealtimeSubscription<E>;
    const subscription = new RealtimeSubscription<E>(this.#centrifuge.newSubscription(channel), types);
    this.#subscriptions.set(channel, subscription as RealtimeSubscription<{ type: string }>);
    subscription.subscribe();
    return subscription;
  }
}

import { ConnectionError, errorFromResponse, TesseractProError, TimeoutError } from './errors.js';
import { Realtime, type RealtimeOptions } from './realtime.js';
import { Docs } from './resources/docs.js';
import { DrawingTools } from './resources/drawing-tools.js';
import { Drawings } from './resources/drawings.js';
import { IndicatorCatalog } from './resources/indicators.js';
import { Layouts } from './resources/layouts.js';
import { Markets } from './resources/markets.js';
import { Scripts } from './resources/scripts.js';
import { Trading } from './resources/trading.js';
import { Views } from './resources/views.js';
import { isRetryable, type RetryMethod, retryDelay, sleep } from './retry.js';
import type { Me, RealtimeToken } from './types.js';
import { VERSION } from './version.js';

export const DEFAULT_BASE_URL = 'https://api.tesseractpro.io/v1';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 2;

export interface ClientOptions {
  /** Defaults to `https://api.tesseractpro.io/v1`. */
  baseUrl?: string | undefined;
  /** Milliseconds to wait for each attempt of a request. Default 60 000. */
  timeout?: number | undefined;
  /** Retries after a 429, a 503 or a network error. Default 2. */
  maxRetries?: number | undefined;
  /** A `fetch` implementation; defaults to the global one. */
  fetch?: typeof fetch | undefined;
}

/** Options every method accepts as its last argument. */
export interface RequestOptions {
  signal?: AbortSignal;
  timeout?: number;
  maxRetries?: number;
  /** Extra request headers. */
  headers?: Record<string, string>;
}

/** Options of `create` methods (`POST`). */
export interface CreateOptions extends RequestOptions {
  /** Sent as `Idempotency-Key`; a UUIDv4 is generated when left out. Retries reuse it. */
  idempotencyKey?: string;
}

/** Options of `update` and `delete` methods. */
export interface WriteOptions extends RequestOptions {
  /** `If-Match`: an `ETag`, or a resource read earlier (its `etag` is used). A stale version fails with `PreconditionFailedError`. */
  ifMatch?: string | { readonly etag: string | null };
}

/** The `RateLimit-*` headers of the latest response that had them. */
export interface RateLimitInfo {
  limit: number;
  remaining: number;
  /** Seconds until the bucket is full again. */
  reset: number;
}

type Query = Record<string, string | number | boolean | readonly string[] | undefined>;

export interface APIRequest {
  method: RetryMethod;
  path: string;
  query?: Query | undefined;
  body?: unknown;
  options?: RequestOptions | CreateOptions | WriteOptions | undefined;
}

export interface APIResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

/** The globals the client looks at; each is absent on some runtime. */
interface RuntimeGlobals {
  window?: { document?: unknown };
  process?: { env?: Record<string, string | undefined> };
}

/**
 * Client of the Tesseract Pro API.
 *
 * ```ts
 * const tp = new TesseractPro(); // key from TESSERACTPRO_API_KEY
 * const me = await tp.me();
 * ```
 */
export class TesseractPro {
  readonly baseUrl: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly markets: Markets;
  readonly layouts: Layouts;
  readonly views: Views;
  readonly indicators: IndicatorCatalog;
  readonly drawingTools: DrawingTools;
  readonly drawings: Drawings;
  readonly trading: Trading;
  readonly docs: Docs;
  readonly scripts: Scripts;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;
  #rateLimit: RateLimitInfo | undefined;

  /**
   * @param apiKey A key from Settings → API keys (`tpro_…`). Defaults to the `TESSERACTPRO_API_KEY` environment variable.
   */
  constructor(apiKey?: string, options: ClientOptions = {}) {
    const runtime: RuntimeGlobals = globalThis;
    if (runtime.window?.document !== undefined) {
      throw new TesseractProError(
        'TesseractPro runs on servers only: an API key in a web page is visible to everyone who opens it.',
      );
    }
    const key = apiKey ?? runtime.process?.env?.TESSERACTPRO_API_KEY;
    if (!key) {
      throw new TesseractProError('No API key: pass one to new TesseractPro(apiKey) or set TESSERACTPRO_API_KEY.');
    }
    this.#apiKey = key;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.markets = new Markets(this);
    this.layouts = new Layouts(this);
    this.views = new Views(this);
    this.indicators = new IndicatorCatalog(this);
    this.drawingTools = new DrawingTools(this);
    this.drawings = new Drawings(this);
    this.trading = new Trading(this);
    this.docs = new Docs(this);
    this.scripts = new Scripts(this);
  }

  /** The `RateLimit-*` values of the latest response, if any response carried them. */
  get rateLimit(): RateLimitInfo | undefined {
    return this.#rateLimit;
  }

  /** The key in use, its owner and its limits (`getMe`). */
  async me(options?: RequestOptions): Promise<Me> {
    return (await this.request<Me>({ method: 'GET', path: '/me', options })).data;
  }

  /** A realtime connection token (`createRealtimeToken`). {@link realtime} fetches and refreshes these itself. */
  async createRealtimeToken(options?: CreateOptions): Promise<RealtimeToken> {
    return (await this.request<RealtimeToken>({ method: 'POST', path: '/realtime/token', options })).data;
  }

  /**
   * Connects to the realtime WebSocket. Resolves once the first token is fetched
   * and the connection is started; subscriptions can be made right away.
   */
  realtime(options: RealtimeOptions = {}): Promise<Realtime> {
    return Realtime.connect(this, options);
  }

  /** Sends one API request with retries. Used by the resource classes. */
  async request<T>({ method, path, query, body, options = {} }: APIRequest): Promise<APIResponse<T>> {
    const url = this.#url(path, query);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.#apiKey}`,
      'User-Agent': `tesseractpro-js/${VERSION}`,
      ...options.headers,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method === 'POST') {
      headers['Idempotency-Key'] = ('idempotencyKey' in options && options.idempotencyKey) || crypto.randomUUID();
    }
    if ('ifMatch' in options && options.ifMatch !== undefined) {
      const etag = typeof options.ifMatch === 'string' ? options.ifMatch : options.ifMatch.etag;
      if (etag === null) throw new TesseractProError('ifMatch: the resource has no etag');
      headers['If-Match'] = etag;
    }
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const timeout = options.timeout ?? this.timeout;

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout);
      const onAbort = () => controller.abort(options.signal?.reason);
      options.signal?.addEventListener('abort', onAbort, { once: true });

      let response: Response;
      let responseBody: unknown;
      try {
        if (options.signal?.aborted) throw options.signal.reason;
        response = await this.#fetch(url, { method, headers, body: payload ?? null, signal: controller.signal });
        responseBody = await readBody(response);
      } catch (cause) {
        if (options.signal?.aborted) throw options.signal.reason;
        const error = timedOut
          ? new TimeoutError(`${method} ${path}: no response within ${timeout} ms`, { cause })
          : new ConnectionError(`${method} ${path}: ${cause instanceof Error ? cause.message : String(cause)}`, {
              cause,
            });
        if (attempt < maxRetries && isRetryable(method, 'network')) {
          await sleep(retryDelay(attempt, null) ?? 0, options.signal);
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
      }

      this.#recordRateLimit(response.headers);
      if (response.ok) return { data: responseBody as T, status: response.status, headers: response.headers };

      const error = errorFromResponse(response.status, responseBody, response.headers);
      if (attempt < maxRetries && isRetryable(method, response.status)) {
        const delay = retryDelay(attempt, response.headers.get('retry-after'));
        if (delay !== undefined) {
          await sleep(delay, options.signal);
          continue;
        }
      }
      throw error;
    }
  }

  #url(path: string, query: Query | undefined): string {
    const url = new URL(this.baseUrl + path);
    for (const [name, value] of Object.entries(query ?? {})) {
      if (value === undefined) continue;
      url.searchParams.set(name, Array.isArray(value) ? value.join(',') : String(value));
    }
    return url.toString();
  }

  #recordRateLimit(headers: Headers): void {
    const limit = headers.get('ratelimit-limit');
    const remaining = headers.get('ratelimit-remaining');
    const reset = headers.get('ratelimit-reset');
    if (limit === null || remaining === null || reset === null) return;
    this.#rateLimit = { limit: Number(limit), remaining: Number(remaining), reset: Number(reset) };
  }
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (text === '') return undefined;
  const type = response.headers.get('content-type') ?? '';
  if (!/[/+]json\b/.test(type)) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

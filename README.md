# tesseractpro-js

Official TypeScript client for the [Tesseract Pro](https://tesseractpro.io) API: market data,
layouts, charts and drawings over REST, and live quotes, candles, trades, layout and drawing
events over the realtime WebSocket.

- Node 20+, Bun and Deno; ESM and CommonJS; types for every request, response and event
- Typed errors, retries with backoff, automatic idempotency keys, auto-paging lists
- Realtime client with token refresh, recovery and typed events

> **API keys are secrets.** A key acts as your account. Use this library on a server, never in
> a web page; it refuses to start in a browser. Keep keys out of source code, logs and issues,
> and revoke a leaked key in Settings → API keys.

The API is available on the Pro plan. Create a key in Settings → API keys and give it the
scopes you need (`market:read`, `layouts:read`, `layouts:write`, `drawings:read`,
`drawings:write`).

## Install

The package is installed from GitHub; npm builds it on install:

```sh
npm install github:tesseractpro-io/tesseractpro-js
```

Bun and Deno use the same `node_modules` install: run the command above in the project, then
import `@tesseractpro/api` as usual.

## First request

```ts
import { TesseractPro } from '@tesseractpro/api';

const tp = new TesseractPro(); // reads TESSERACTPRO_API_KEY; or new TesseractPro('tpro_…')

const me = await tp.me();
console.log(me.key.name, me.key.scopes);
// Research server [ 'market:read', 'drawings:read', 'drawings:write' ]

const page = await tp.markets.candles('btcusdt', { timeframe: '1h', limit: 100 });
for (const candle of page.data) console.log(candle.time, candle.close, candle.closed);
// …
// 1766052000000 101498.2 true
// 1766055600000 101873.5 false   (the bar still forming)
```

Options: `new TesseractPro(apiKey, { baseUrl, timeout, maxRetries, fetch })`. The base URL
defaults to `https://api.tesseractpro.io/v1`, the timeout to 60 seconds per attempt, retries
to 2. Every method also takes `{ signal, timeout, maxRetries, headers }` as its last argument.

## First subscription

```ts
const realtime = await tp.realtime();

realtime.quotes('btcusdt').on('event', ({ data }) => console.log(data.market, data.price));
// btcusdt 101873.5

const drawings = realtime.drawings();
drawings.on('event', (event) => {
  switch (event.type) {
    case 'drawing.created':
    case 'drawing.updated':
      console.log(event.type, event.data.drawing.id, event.data.origin.source);
      break;
    case 'drawing.deleted':
      console.log('deleted', event.data.drawing_id);
      break;
  }
});
drawings.on('resync', () => {
  // Publications were missed and could not be recovered: re-read the drawings over REST.
});
```

## Resources

Methods follow the operations of the [OpenAPI document](spec/openapi.yaml):

| Method | Operation | Scope |
|---|---|---|
| `tp.me()` | `GET /me` | any |
| `tp.markets.list({ asset_type, q, limit })` | `GET /markets` | `market:read` |
| `tp.markets.get(market)` | `GET /markets/{market}` | `market:read` |
| `tp.markets.quotes(markets)` | `GET /quotes` | `market:read` |
| `tp.markets.candles(market, { timeframe, start, end, limit })` | `GET /markets/{market}/candles` | `market:read` |
| `tp.markets.trades(market, { start, end, limit })` | `GET /markets/{market}/trades` | `market:read` |
| `tp.layouts.list({ limit })` | `GET /layouts` | `layouts:read` |
| `tp.layouts.get(layoutId)` | `GET /layouts/{layout_id}` | `layouts:read` |
| `tp.layouts.charts.get(layoutId, chartId)` | `GET /layouts/{layout_id}/charts/{chart_id}` | `layouts:read` |
| `tp.layouts.charts.update(layoutId, chartId, { market, timeframe }, { ifMatch })` | `PATCH /layouts/{layout_id}/charts/{chart_id}` | `layouts:write` |
| `tp.drawingTools.list()` | `GET /drawing-tools` | `drawings:read` |
| `tp.drawings.list(layoutId, { market, timeframe, limit })` | `GET /layouts/{layout_id}/drawings` | `drawings:read` |
| `tp.drawings.create(layoutId, drawing, { idempotencyKey })` | `POST /layouts/{layout_id}/drawings` | `drawings:write` |
| `tp.drawings.get(drawingId)` | `GET /drawings/{drawing_id}` | `drawings:read` |
| `tp.drawings.update(drawingId, changes, { ifMatch })` | `PATCH /drawings/{drawing_id}` | `drawings:write` |
| `tp.drawings.delete(drawingId, { ifMatch })` | `DELETE /drawings/{drawing_id}` | `drawings:write` |
| `tp.createRealtimeToken()` | `POST /realtime/token` | any |

Request and response types are exported by name (`Market`, `Candle`, `Drawing`,
`DrawingCreate`, …), generated from the spec.

### Pagination

List methods return a `PagePromise`: `await` it for the first page, or iterate it to get every
item, fetching the next page as needed.

```ts
for await (const market of tp.markets.list({ asset_type: 'crypto' })) {
  console.log(market.id);
}

const first = await tp.markets.list({ limit: 50 });
const second = await first.getNextPage(); // null on the last page
```

`.pages()` iterates whole pages; `page.body` is the full response, for example the `market` and
`timeframe` of a candle page. Candle pages walk back in time: the first page holds the newest
bars before `end`, each next page the bars before those, oldest first within a page.

### Errors

Every error extends `TesseractProError`. A response outside 2xx throws an `APIError` subclass
with `status`, `code` (the problem code), `requestId` and the RFC 9457 `problem`:

| Class | Status | Extra |
|---|---|---|
| `BadRequestError` | 400 | |
| `AuthenticationError` | 401 | |
| `PlanRequiredError` | 402 | |
| `PermissionError` | 403 | `scope` with `insufficient-scope` |
| `NotFoundError` | 404 | |
| `ConflictError` | 409 | |
| `PreconditionFailedError` | 412 | `etag`, the current version |
| `ValidationError` | 422 | `errors`, one entry per invalid field |
| `RateLimitError` | 429 | `retryAfter` in seconds |
| `ServerError` | 5xx | |

`ConnectionError` and `TimeoutError` mean no response arrived.

```ts
import { NotFoundError, ValidationError } from '@tesseractpro/api';

try {
  await tp.drawings.create(layoutId, drawing);
} catch (error) {
  if (error instanceof ValidationError) console.error(error.errors);
  else if (error instanceof NotFoundError) console.error('no such layout');
  else throw error;
}
```

### Retries and rate limits

A request that gets a 429 or a 503 is retried up to `maxRetries` times (default 2), waiting as
long as `Retry-After` says (up to a minute) or with exponential backoff and jitter. `GET`,
`DELETE` and `POST` are also retried after a network error; a `PATCH` is not, as its outcome is
unknown. After the last retry the error is thrown.

`tp.rateLimit` holds the `RateLimit-Limit`, `-Remaining` and `-Reset` values of the latest
response.

### Idempotency

Every `POST` carries an `Idempotency-Key` (a UUIDv4 unless you pass `idempotencyKey`), and its
retries reuse it, so a retried create never creates twice.

### Concurrent changes

Layouts, charts and drawings read by `get`, `create` and `update` have an `etag`. Pass it, or the
resource itself, as `ifMatch` to change only the version you read:

```ts
const drawing = await tp.drawings.get(drawingId);
await tp.drawings.update(drawing.id, { hidden: true }, { ifMatch: drawing });
// PreconditionFailedError when it changed in between
```

`etag` is not enumerable, so it stays out of `JSON.stringify`.

## Realtime

`await tp.realtime()` gets a connection token from `POST /realtime/token`, connects, and gets
a new token before the current one expires. When the key no longer gets a token (revoked,
blocked, plan ended), the connection closes and `realtime` emits the `APIError`.

| Method | Channel | Events |
|---|---|---|
| `realtime.quotes(market)` | `api_quotes:{market}` | `quote` |
| `realtime.candles(market, timeframe)` | `api_candles:{market}:{timeframe}` | `candle` |
| `realtime.trades(market)` | `api_trades:{market}` | `trades` |
| `realtime.layouts()` | `api_layouts:{user_id}` | `layout.created`, `layout.updated`, `layout.deleted` |
| `realtime.drawings()` | `api_drawings:{user_id}` | `drawing.created`, `drawing.updated`, `drawing.deleted`, `drawings.cleared` |

Each returns a subscription with these events:

- `event`: a typed event; `event.type` tells them apart. Event types the library does not know
  are skipped.
- `resync`: the subscription came back after a gap that could not be recovered. Market channels
  keep no history; account channels recover up to 10 minutes. Re-read over REST.
- `error`: `SubscriptionPermissionError` (code 103: the key may not read the channel),
  `SubscriptionLimitError` (code 1429: too many market subscriptions, see `me().rate_limits`),
  or another `RealtimeError`.
- `subscribed`, `unsubscribed`.

`on(event, listener)` adds a listener, `off` removes it, and `once(event)` returns a promise.
`realtime.close()` ends the connection.

## Timeframes

Timeframes are a count and a case-sensitive unit: `s`, `m`, `h`, `D`, `W`, `M` (`1m`, `4h`,
`1D`). The helpers validate them against the API's bounds:

```ts
import { isTimeframe, parseTimeframe, timeframe } from '@tesseractpro/api';

timeframe(4, 'h'); // '4h'
parseTimeframe('15m'); // { count: 15, unit: 'm' }
isTimeframe('1H'); // false: H is not a unit
```

## Examples

[`examples/`](examples) holds runnable scripts: the last 100 one-hour candles of a market
(`candles.ts`), a trend line drawn on a layout's chart (`draw.ts`), drawing changes made in the
app (`watch-drawings.ts`) and the quotes of three markets (`quotes.ts`). With Node 22.18+ or
Bun, run them from a clone after `pnpm install && pnpm build`. The output below is what they
print for the examples in the API contract; the tests run them against those examples.

```sh
$ TESSERACTPRO_API_KEY=tpro_… node examples/candles.ts
2025-12-18T09:00:00.000Z O 101102.1 H 101640 L 100980.4 C 101500 V 1204.7
2025-12-18T10:00:00.000Z O 101500 H 101720.3 L 101310 C 101498.2 V 966.1
2025-12-18T11:00:00.000Z O 101498.2 H 101950 L 101420.5 C 101873.5 V 812.4 (forming)
```

```sh
$ TESSERACTPRO_API_KEY=tpro_… node examples/draw.ts
drew 0c4d2a1b-6e8f-4a0b-9c1d-2e3f4a5b6c7d on Swing, btcusdt 1h
```

## Spec

The library is built from the API contract pinned in [`spec/`](spec): `openapi.yaml` (REST)
and `asyncapi.yaml` (realtime). [`spec/VERSION`](spec/VERSION) names the contract version.
Within v1 the API only adds; the library ignores fields and event types it does not know.

## Development

```sh
pnpm install
pnpm test           # unit and contract tests against a mock server built from the spec
pnpm typecheck      # library, tests and examples
pnpm lint           # Biome
pnpm generate       # regenerate src/generated/ from spec/
pnpm test:runtimes  # build, then run the package on Node, Bun and Deno
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)

import type { FieldError, OrderRejectReason, Problem, ProblemCode, Scope } from './types.js';

/** Base class of every error the library throws. */
export class TesseractProError extends Error {
  override name = 'TesseractProError';
}

/** The API answered with a status outside 2xx. `problem` is the RFC 9457 body when the server sent one. */
export class APIError extends TesseractProError {
  override name = 'APIError';
  readonly status: number;
  /** The problem's stable `code`; codes added within v1 arrive as plain strings. */
  readonly code: ProblemCode | (string & {}) | undefined;
  readonly requestId: string | undefined;
  readonly problem: Problem | undefined;
  readonly headers: Headers;

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    const summary = problem?.detail ?? problem?.title ?? `HTTP ${status}`;
    super(problem?.code ? `${status} ${problem.code}: ${summary}` : `${status}: ${summary}`);
    this.status = status;
    this.problem = problem;
    this.code = problem?.code;
    this.requestId = problem?.request_id ?? headers.get('request-id') ?? undefined;
    this.headers = headers;
  }
}

/** 400 `invalid-request`: malformed request, bad query parameter, unknown or expired cursor. */
export class BadRequestError extends APIError {
  override name = 'BadRequestError';
}

/** 401: no key, an unknown or revoked key (`invalid-api-key`) or an expired one (`api-key-expired`). */
export class AuthenticationError extends APIError {
  override name = 'AuthenticationError';
}

/** 402 `plan-required`: the account is not on the Pro plan. */
export class PlanRequiredError extends APIError {
  override name = 'PlanRequiredError';
}

/** 403: missing scope (`insufficient-scope`, see `scope`), blocked key, suspended API access or blocked account. */
export class PermissionError extends APIError {
  override name = 'PermissionError';
  /** With `insufficient-scope`, the scope the operation needs. */
  readonly scope: Scope | undefined;

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    super(status, problem, headers);
    this.scope = problem?.scope;
  }
}

/** 403 `trading-suspended`: trading is suspended for this key. Its reads keep working. */
export class TradingSuspendedError extends PermissionError {
  override name = 'TradingSuspendedError';
}

/** 403 `trading-account-disabled`: orders on this paper account cannot be placed, moved or closed; they can be cancelled. */
export class TradingAccountDisabledError extends PermissionError {
  override name = 'TradingAccountDisabledError';
}

/** 404: `not-found`, or `trades-not-recorded` for a market without trade recording. */
export class NotFoundError extends APIError {
  override name = 'NotFoundError';
}

/** 409 `idempotency-in-progress`: the first request with this `Idempotency-Key` is still running. */
export class ConflictError extends APIError {
  override name = 'ConflictError';
}

/** 412 `precondition-failed`: `If-Match` names a version that is no longer current. */
export class PreconditionFailedError extends APIError {
  override name = 'PreconditionFailedError';
  /** The current `ETag` of the resource, when the server sent it. */
  readonly etag: string | null;

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    super(status, problem, headers);
    this.etag = headers.get('etag');
  }
}

/** 422: `validation-failed` (see `errors`), `unsupported-timeframe` or `idempotency-key-reused`. */
export class ValidationError extends APIError {
  override name = 'ValidationError';
  /** One entry per invalid field, with `validation-failed`. */
  readonly errors: FieldError[];

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    super(status, problem, headers);
    this.errors = problem?.errors ?? [];
  }
}

/** 422 `order-rejected`: the order, or the change to it, is refused; `reason` says why. */
export class OrderRejectedError extends ValidationError {
  override name = 'OrderRejectedError';
  /** Why the order was refused; reasons added within v1 arrive as plain strings. */
  readonly reason: OrderRejectReason | (string & {}) | undefined;

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    super(status, problem, headers);
    this.reason = problem?.reason;
  }
}

/** 429 `rate-limited`. Thrown once the client's retries are used up. */
export class RateLimitError extends APIError {
  override name = 'RateLimitError';
  /** Seconds the server asked to wait (`Retry-After`), when it said. */
  readonly retryAfter: number | undefined;

  constructor(status: number, problem: Problem | undefined, headers: Headers) {
    super(status, problem, headers);
    const ms = parseRetryAfter(headers.get('retry-after'), Date.now());
    this.retryAfter = ms === undefined ? undefined : Math.ceil(ms / 1000);
  }
}

/** 5xx: `internal` or `unavailable`, or a failure in front of the API. */
export class ServerError extends APIError {
  override name = 'ServerError';
}

/** 503 `trading-disabled`: trading is switched off for maintenance. Thrown once the client's retries are used up. */
export class TradingDisabledError extends ServerError {
  override name = 'TradingDisabledError';
}

/** The request did not get a response: DNS, connection or TLS failure. `cause` holds the underlying error. */
export class ConnectionError extends TesseractProError {
  override name = 'ConnectionError';
}

/** No response within the client's `timeout`. */
export class TimeoutError extends ConnectionError {
  override name = 'TimeoutError';
}

/** A realtime failure. `code` is the Centrifugo error or unsubscribe code. */
export class RealtimeError extends TesseractProError {
  override name = 'RealtimeError';
  readonly code: number;
  readonly channel: string | undefined;

  constructor(code: number, message: string, channel?: string) {
    super(channel ? `${channel}: ${message} (${code})` : `${message} (${code})`);
    this.code = code;
    this.channel = channel;
  }
}

/** Code 103: the key may not read this channel (missing scope, another user's channel, a market without trades). */
export class SubscriptionPermissionError extends RealtimeError {
  override name = 'SubscriptionPermissionError';
}

/** Code 1429: the account's or the connection's market subscription limit is reached (`GET /me`, `rate_limits`). */
export class SubscriptionLimitError extends RealtimeError {
  override name = 'SubscriptionLimitError';
}

export const PERMISSION_DENIED = 103;
export const SUBSCRIPTION_LIMIT = 1429;

export function realtimeError(code: number, message: string, channel?: string): RealtimeError {
  if (code === PERMISSION_DENIED) return new SubscriptionPermissionError(code, message, channel);
  if (code === SUBSCRIPTION_LIMIT) return new SubscriptionLimitError(code, message, channel);
  return new RealtimeError(code, message, channel);
}

function isProblem(body: unknown): body is Problem {
  return typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string';
}

export function errorFromResponse(status: number, body: unknown, headers: Headers): APIError {
  const problem = isProblem(body) ? body : undefined;
  switch (status) {
    case 400:
      return new BadRequestError(status, problem, headers);
    case 401:
      return new AuthenticationError(status, problem, headers);
    case 402:
      return new PlanRequiredError(status, problem, headers);
    case 403:
      if (problem?.code === 'trading-suspended') return new TradingSuspendedError(status, problem, headers);
      if (problem?.code === 'trading-account-disabled')
        return new TradingAccountDisabledError(status, problem, headers);
      return new PermissionError(status, problem, headers);
    case 404:
      return new NotFoundError(status, problem, headers);
    case 409:
      return new ConflictError(status, problem, headers);
    case 412:
      return new PreconditionFailedError(status, problem, headers);
    case 422:
      if (problem?.code === 'order-rejected') return new OrderRejectedError(status, problem, headers);
      return new ValidationError(status, problem, headers);
    case 429:
      return new RateLimitError(status, problem, headers);
  }
  if (status === 503 && problem?.code === 'trading-disabled') return new TradingDisabledError(status, problem, headers);
  if (status >= 500) return new ServerError(status, problem, headers);
  return new APIError(status, problem, headers);
}

/** `Retry-After` in milliseconds: delay-seconds or an HTTP date. */
export function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

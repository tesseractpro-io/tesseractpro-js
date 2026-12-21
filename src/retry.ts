import { parseRetryAfter } from './errors.js';

const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 8_000;
/** A `Retry-After` longer than this is not waited for; the error is thrown instead. */
export const MAX_RETRY_AFTER_MS = 60_000;

export type RetryMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Whether a request may be sent again after `cause`.
 * GET, PUT and DELETE are idempotent; every POST carries an `Idempotency-Key`, so the
 * server replays it instead of repeating it. A PATCH is retried only when the
 * server refused it (429, 503), never after a lost response.
 */
export function isRetryable(method: RetryMethod, cause: 'network' | number): boolean {
  if (cause === 'network') return method !== 'PATCH';
  return cause === 429 || cause === 503;
}

/** Exponential backoff with jitter: half the step fixed, half random. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const step = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return step / 2 + random() * (step / 2);
}

/**
 * Delay before retry number `attempt + 1`: the server's `Retry-After` when it sent
 * one, else the backoff. `undefined` when the server asks for longer than
 * {@link MAX_RETRY_AFTER_MS}.
 */
export function retryDelay(attempt: number, retryAfter: string | null, now = Date.now()): number | undefined {
  const asked = parseRetryAfter(retryAfter, now);
  if (asked === undefined) return backoffDelay(attempt);
  return asked > MAX_RETRY_AFTER_MS ? undefined : asked;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

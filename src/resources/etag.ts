import type { APIResponse } from '../client.js';
import type { WithETag } from '../types.js';

/** The response body with the response's `ETag` as a non-enumerable `etag` property. */
export function withETag<T extends object>(response: APIResponse<T>): WithETag<T> {
  return Object.defineProperty(response.data, 'etag', {
    value: response.headers.get('etag'),
    enumerable: false,
  }) as WithETag<T>;
}

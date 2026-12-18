import type { CreateOptions, RequestOptions, TesseractPro, WriteOptions } from '../client.js';
import { PagePromise } from '../pagination.js';
import type { Drawing, DrawingCreate, DrawingPage, DrawingUpdate, ListDrawingsParams, WithETag } from '../types.js';
import { withETag } from './etag.js';

/** Drawings on the charts of a layout. Scopes `drawings:read` and `drawings:write`. */
export class Drawings {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /**
   * Drawings of a layout on one market, oldest first (`listDrawings`). With
   * `timeframe`, the drawings made on it plus the market's global drawings.
   */
  list(
    layoutId: string,
    params: Omit<ListDrawingsParams, 'cursor'>,
    options?: RequestOptions,
  ): PagePromise<Drawing, DrawingPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<DrawingPage>({
            method: 'GET',
            path: `/layouts/${encodeURIComponent(layoutId)}/drawings`,
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /** Draws on a chart (`createDrawing`); validated against the tool's definition. */
  async create(layoutId: string, body: DrawingCreate, options?: CreateOptions): Promise<WithETag<Drawing>> {
    return withETag(
      await this.#client.request<Drawing>({
        method: 'POST',
        path: `/layouts/${encodeURIComponent(layoutId)}/drawings`,
        body,
        options,
      }),
    );
  }

  /** One drawing (`getDrawing`). */
  async get(drawingId: string, options?: RequestOptions): Promise<WithETag<Drawing>> {
    return withETag(
      await this.#client.request<Drawing>({
        method: 'GET',
        path: `/drawings/${encodeURIComponent(drawingId)}`,
        options,
      }),
    );
  }

  /** Changes a drawing (`updateDrawing`): `points` replaces all points, `constants` merges. */
  async update(drawingId: string, body: DrawingUpdate, options?: WriteOptions): Promise<WithETag<Drawing>> {
    return withETag(
      await this.#client.request<Drawing>({
        method: 'PATCH',
        path: `/drawings/${encodeURIComponent(drawingId)}`,
        body,
        options,
      }),
    );
  }

  /** Deletes a drawing (`deleteDrawing`). */
  async delete(drawingId: string, options?: WriteOptions): Promise<void> {
    await this.#client.request<undefined>({
      method: 'DELETE',
      path: `/drawings/${encodeURIComponent(drawingId)}`,
      options,
    });
  }
}

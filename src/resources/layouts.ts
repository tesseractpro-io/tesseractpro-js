import type { RequestOptions, TesseractPro, WriteOptions } from '../client.js';
import { PagePromise } from '../pagination.js';
import type {
  Chart,
  ChartId,
  ChartUpdate,
  Layout,
  LayoutPage,
  LayoutSummary,
  ListLayoutsParams,
  WithETag,
} from '../types.js';
import { withETag } from './etag.js';

/** The charts of a layout. */
export class Charts {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** One chart of a layout (`getChart`). Its `etag` is the layout's. Scope `layouts:read`. */
  async get(layoutId: string, chartId: ChartId, options?: RequestOptions): Promise<WithETag<Chart>> {
    return withETag(await this.#client.request<Chart>({ method: 'GET', path: chartPath(layoutId, chartId), options }));
  }

  /**
   * Sets a chart's market or timeframe (`updateChart`), and nothing else in the
   * layout. With `ifMatch`, only while the layout is unchanged. Scope `layouts:write`.
   */
  async update(
    layoutId: string,
    chartId: ChartId,
    body: ChartUpdate,
    options?: WriteOptions,
  ): Promise<WithETag<Chart>> {
    return withETag(
      await this.#client.request<Chart>({ method: 'PATCH', path: chartPath(layoutId, chartId), body, options }),
    );
  }
}

function chartPath(layoutId: string, chartId: ChartId): string {
  return `/layouts/${encodeURIComponent(layoutId)}/charts/${encodeURIComponent(chartId)}`;
}

/** Layouts and their charts. Scope `layouts:read`. */
export class Layouts {
  readonly charts: Charts;
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
    this.charts = new Charts(client);
  }

  /** The caller's layouts, newest `updated_at` first (`listLayouts`). */
  list(
    params: Omit<ListLayoutsParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<LayoutSummary, LayoutPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<LayoutPage>({
            method: 'GET',
            path: '/layouts',
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /** One layout with its charts (`getLayout`). */
  async get(layoutId: string, options?: RequestOptions): Promise<WithETag<Layout>> {
    return withETag(
      await this.#client.request<Layout>({ method: 'GET', path: `/layouts/${encodeURIComponent(layoutId)}`, options }),
    );
  }
}

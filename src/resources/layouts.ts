import type { CreateOptions, RequestOptions, TesseractPro, WriteOptions } from '../client.js';
import { PagePromise } from '../pagination.js';
import type {
  Chart,
  ChartId,
  ChartIndicator,
  ChartIndicatorCreate,
  ChartIndicatorList,
  ChartUpdate,
  IndicatorOutput,
  IndicatorOutputParams,
  Layout,
  LayoutPage,
  LayoutSummary,
  ListLayoutsParams,
  WithETag,
} from '../types.js';
import { withETag } from './etag.js';

/** The indicators on a chart. Scopes `layouts:read` and `layouts:write`. */
export class Indicators {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The indicators on a chart (`listChartIndicators`). */
  async list(layoutId: string, chartId: ChartId, options?: RequestOptions): Promise<ChartIndicator[]> {
    return (
      await this.#client.request<ChartIndicatorList>({
        method: 'GET',
        path: `${chartPath(layoutId, chartId)}/indicators`,
        options,
      })
    ).data.data;
  }

  /**
   * Puts an indicator script on a chart (`addIndicator`); open apps show it at once.
   * With `ifMatch`, only while the layout is unchanged. Scope `layouts:write`.
   */
  async add(
    layoutId: string,
    chartId: ChartId,
    body: ChartIndicatorCreate,
    options?: CreateOptions & WriteOptions,
  ): Promise<ChartIndicator> {
    return (
      await this.#client.request<ChartIndicator>({
        method: 'POST',
        path: `${chartPath(layoutId, chartId)}/indicators`,
        body,
        options,
      })
    ).data;
  }

  /** Takes an indicator off a chart (`removeIndicator`). Scope `layouts:write`. */
  async remove(layoutId: string, chartId: ChartId, indicatorId: string, options?: WriteOptions): Promise<void> {
    await this.#client.request<void>({
      method: 'DELETE',
      path: `${chartPath(layoutId, chartId)}/indicators/${encodeURIComponent(indicatorId)}`,
      options,
    });
  }

  /**
   * Runs an indicator over the chart's newest bars and answers its plots, or
   * the error that stops it (`getIndicatorOutput`).
   */
  async output(
    layoutId: string,
    chartId: ChartId,
    indicatorId: string,
    params: IndicatorOutputParams = {},
    options?: RequestOptions,
  ): Promise<IndicatorOutput> {
    return (
      await this.#client.request<IndicatorOutput>({
        method: 'GET',
        path: `${chartPath(layoutId, chartId)}/indicators/${encodeURIComponent(indicatorId)}/output`,
        query: params,
        options,
      })
    ).data;
  }
}

/** The charts of a layout. */
export class Charts {
  readonly indicators: Indicators;
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
    this.indicators = new Indicators(client);
  }

  /** One chart of a layout (`getChart`). Its `etag` is the layout's. Scope `layouts:read`. */
  async get(layoutId: string, chartId: ChartId, options?: RequestOptions): Promise<WithETag<Chart>> {
    return withETag(await this.#client.request<Chart>({ method: 'GET', path: chartPath(layoutId, chartId), options }));
  }

  /**
   * Sets a chart's market, timeframe or scaling (`updateChart`), and nothing else in
   * the layout. With `ifMatch`, only while the layout is unchanged. Scope `layouts:write`.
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
